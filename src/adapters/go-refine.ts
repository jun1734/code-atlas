// scip-go가 낸 사실을 Go 관례에 맞게 다듬어요. 언어를 아는 일이라 어댑터 안에 둬요.
//
// 1) 생성된 코드와 vendor/를 빼요. `_test.go`에 test 역할을 붙여요.
// 2) 열을 UTF-16 단위로 바꿔요(scip-go는 바이트로 세요. 다른 색인기와 추정 층은 UTF-16이에요).
// 3) import: Go는 파일이 아니라 패키지(폴더)를 가져와요. import 문의 패키지 심볼을 그 폴더의 파일(_test.go 빼고)마다
//    파일→파일 import로 바꿔요. `shop.Name`의 `shop`처럼 패키지 이름을 다시 적은 자리는 사용처가 아니라서 빼요.
//    저장소 밖 패키지의 import는 심볼 관계로 남겨요(코드 지도의 "외부 SDK").
// 4) 사용처의 종류: scip-go 0.2.10은 모두 ReadAccess로 줘서 문법으로 가려요(kindConfidence: inferred). 타입에 품는 것은 extends예요.
// 5) 인터페이스 구현: Go에는 implements 문이 없어요. scip-go가 준 타입 관계(supertypes)를 타입 이름 자리의 implements로 적어요.
import { posix } from 'node:path';
import { appendAll, dropFiles, positionKey, TYPE_KINDS, type Facts, type Range, type RelationFact, type SymbolFact } from '../facts.ts';
import { parserFor } from '../inferred/tree-sitter.ts';
import { parseSymbol } from '../scip/symbol.ts';
import { HEAD_LENGTH } from './conventions.ts';
import { goRole, isExcludedGo } from './go-conventions.ts';
import { goSyntax, type GoSyntax } from './go-syntax.ts';

export interface GoRefineOptions {
  /** 저장소 기준 경로의 소스 글. 읽지 못하면 null. */
  readText: (path: string) => string | null;
  /** 저장소 안 모듈들: 모듈 경로와 go.mod 폴더(저장소 기준, '' = 뿌리). */
  modules: { path: string; dir: string }[];
}

/** 패키지를 가리키는 심볼(`` `example.com/shop`/ ``)인지. */
function isPackageSymbol(key: string): boolean {
  return parseSymbol(key).descriptors.at(-1)?.suffix === 'namespace';
}

/** 바이트로 센 열을 그 줄의 UTF-16 열로 바꾸는 함수. */
function utf16Columns(text: string): (range: Range) => Range {
  const lines = text.split('\n');
  const column = (line: number, byte: number) => Buffer.from(lines[line] ?? '', 'utf8').subarray(0, byte).toString('utf8').length;
  return (r) => ({ ...r, startColumn: column(r.startLine, r.startColumn), endColumn: column(r.endLine, r.endColumn) });
}

export async function refineGoFacts(raw: Facts, opts: GoRefineOptions): Promise<Facts> {
  const facts = dropFiles(raw, (path) => isExcludedGo(path, opts.readText(path)?.slice(0, HEAD_LENGTH) ?? ''));
  for (const f of facts.files) f.role = goRole(f.path);

  const parser = await parserFor('go');
  const syntax = new Map<string, GoSyntax>();
  const columns = new Map<string, (range: Range) => Range>();
  for (const f of facts.files) {
    const text = opts.readText(f.path);
    if (text === null) continue;
    columns.set(f.path, utf16Columns(text));
    const tree = parser.parse(text);
    if (!tree) continue;
    syntax.set(f.path, goSyntax(tree.rootNode));
    tree.delete();
  }
  parser.delete();
  const convert = (path: string, range: Range) => columns.get(path)?.(range) ?? range;

  const symbols: SymbolFact[] = facts.symbols.map((s) => ({
    ...s,
    range: convert(s.path, s.range),
    ...(s.enclosingRange ? { enclosingRange: convert(s.path, s.enclosingRange) } : {}),
  }));
  const byKey = new Map(symbols.map((s) => [s.key, s]));

  /** import 경로가 가리키는 저장소 안 폴더. 저장소 밖 패키지면 null. */
  const packageDir = (spec: string): string | null => {
    const module = opts.modules
      .filter((m) => spec === m.path || spec.startsWith(`${m.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0];
    return module ? posix.join(module.dir, spec.slice(module.path.length + 1)) : null;
  };
  const packageFiles = new Map<string, string[]>();
  for (const f of facts.files) {
    if (f.role === 'test') continue;
    const dir = posix.dirname(f.path);
    packageFiles.set(dir, [...(packageFiles.get(dir) ?? []), f.path]);
  }

  const relations: RelationFact[] = [];
  for (const r of facts.relations) {
    if (!('symbolKey' in r.to)) continue;
    const key = r.to.symbolKey;
    const range = convert(r.from.path, r.from.range);
    const here = positionKey(range.startLine, range.startColumn);
    const file = syntax.get(r.from.path);
    let from: RelationFact['from'] = { ...r.from, range };
    if (isPackageSymbol(key)) {
      const spec = file?.importAt.get(here);
      if (spec === undefined) continue;
      const dir = packageDir(spec);
      if (dir === null) relations.push({ ...r, kind: 'import', from });
      else for (const path of packageFiles.get(dir === '' ? '.' : dir) ?? []) relations.push({ ...r, kind: 'import', from, to: { path } });
      continue;
    }
    const target = byKey.get(key);
    let kind = file?.kindAt.get(here) ?? 'reference';
    if (file?.embeddedAt.has(here)) {
      kind = 'extends';
      // struct에 품은 타입의 이름은 필드 이름이기도 해서 가장 안쪽 정의가 그 필드예요. 쓰는 쪽은 바깥 타입이에요.
      const enclosing = from.symbolKey ? byKey.get(from.symbolKey) : undefined;
      if (enclosing?.kind === 'field' && enclosing.parentKey) from = { ...from, symbolKey: enclosing.parentKey };
    } else if ((kind === 'read' || kind === 'call') && target && TYPE_KINDS.has(target.kind)) {
      kind = 'reference'; // 타입 표기, 타입 변환
    }
    relations.push({ ...r, kind, from, kindConfidence: 'inferred' });
  }

  const implemented: RelationFact[] = [];
  for (const s of symbols) {
    if (s.kind === 'interface') continue;
    for (const key of s.supertypes ?? []) {
      if (byKey.get(key)?.kind !== 'interface') continue;
      implemented.push({
        kind: 'implements',
        from: { path: s.path, range: s.range, symbolKey: s.key },
        to: { symbolKey: key },
        confidence: 'precise',
        kindConfidence: 'precise',
        source: s.source,
      });
    }
  }
  appendAll(relations, implemented);
  return { files: facts.files, symbols, relations };
}
