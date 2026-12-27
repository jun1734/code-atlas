// 추정 층: Tree-sitter로 파일의 구문을 읽고(언어 규칙), 이름으로 정의와 사용처를 이어(이 파일) 사실을 내요.
// 여기서 나온 심볼과 관계는 모두 confidence: 'inferred', kindConfidence: 'inferred'예요.
//
// 언어 하나의 추정 어댑터 = 문법 하나 + 작은 규칙(InferredLanguage). 이름 잇기, 파일 고르기, 정밀 사실과 섞기는 여기서 해요.
// 설명은 docs/architecture.md의 "추정 층"에 있어요.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { placeKey, TYPE_KINDS, type Facts, type FileRole, type Range, type RelationFact, type RelationKind, type RepoInfo, type SymbolFact, type SymbolKind } from '../facts.ts';
import { gitRun } from '../git.ts';
import { parserFor, type SyntaxNode } from './tree-sitter.ts';

/** 파일 안의 정의 하나. */
export interface SyntaxDefinition {
  name: string;
  kind: SymbolKind;
  /** 이름이 적힌 자리. */
  range: Range;
  /** 정의 전체(본문 포함). */
  enclosingRange: Range;
  /** 바로 바깥 정의(같은 파일 definitions의 번호). 멤버라면 그 타입이에요. */
  parent?: number;
  /** 본문 밖에 적는 멤버(Go의 메서드)의 타입 이름. 그 타입은 같은 이름 공간(scopeKey)의 다른 파일에 있을 수 있어요. */
  owner?: string;
}

/** 파일 안의 이름 사용 하나. 무엇을 가리키는지는 아직 몰라요(이 층이 이름으로 이어요). */
export interface SyntaxReference {
  name: string;
  range: Range;
  /** 문법으로 가린 관계 종류. 이은 대상이 타입인데 read로 가렸으면 reference로 바꿔요. */
  kind: RelationKind;
  /** 사용처를 감싸는 정의(같은 파일 definitions의 번호). 없으면 파일 최상위예요. */
  in?: number;
  /**
   * `.` 뒤의 이름(수신자.이름)이면 붙여요. 수신자의 타입을 모르니 멤버 가운데서 찾아요.
   * qualifier: 수신자가 이름 하나일 때 그 이름(`Cart.empty`의 Cart). 타입 이름이면 그 타입의 멤버에서 찾아요.
   * `this.x`/`self.x`처럼 자기 자신이면 언어 규칙이 member 없이(감싸는 타입의 멤버부터 찾는 이름으로) 내요.
   */
  member?: { qualifier?: string };
  /** 문서 주석 안의 언급(Dart `/// [withTax]`)이면 true. 관계는 reference에 doc 표시로 나가요(RelationFact.doc). */
  doc?: boolean;
  /** 선언의 한 부분이라 이름을 쓰는 것이 아니면 true(RelationFact.declaring). */
  declaring?: boolean;
}

/** 파일 안의 import(또는 그와 비슷한 지시문) 하나. */
export interface SyntaxImport {
  /** 적힌 그대로의 대상(예: 'package:a/a.dart', '../b.dart'). 언어 규칙의 resolveImport가 파일로 풀어요. */
  spec: string;
  range: Range;
  /** 가져온 파일의 이름을 이 파일이 다시 내보내는지(Dart export·part). */
  reexport: boolean;
  /** import 관계(파일 → 파일)로 넣을지. 이름 공간만 나누고 기대는 방향이 아닌 지시문(Dart part of)은 false. */
  emit: boolean;
  /** 가져온 파일과 이름 공간을 함께 쓰는지(Dart part of: 그 라이브러리가 보는 이름을 모두 봐요). */
  sharesScope?: boolean;
  /**
   * 가져온 이름을 `패키지.이름`으로만 쓰는 import(Go). 맨 이름으로는 보이지 않아요.
   * name은 import 문에 적은 별칭이고, 없으면 가져온 파일의 namespace(저장소 밖이면 경로의 끝 칸)예요.
   */
  qualified?: { name?: string };
}

export interface FileSyntax {
  /** 파일이 적은 이름 공간(Go의 package 이름). */
  namespace?: string;
  definitions: SyntaxDefinition[];
  references: SyntaxReference[];
  imports: SyntaxImport[];
}

/** 언어 규칙이 저장소를 들여다보는 창. */
export interface RepoView {
  root: string;
  /** 저장소의 파일(무시된 파일 제외, '/' 구분). */
  files: ReadonlySet<string>;
  /** 저장소 기준 경로의 글. 없으면 null. */
  read(path: string): string | null;
}

/** 언어 하나의 추정 규칙. 새 언어는 이것 하나를 만들어 src/languages.ts에 올려요. */
export interface InferredLanguage {
  /** 예: 'dart'. 정밀 어댑터의 language와 같아야 그 언어의 정밀 사실과 섞여요. */
  readonly language: string;
  /** `@repomix/tree-sitter-wasms`의 문법 이름(예: 'dart'). 파일마다 다르면 grammarFor를 줘요. */
  readonly grammar: string;
  /** 파일마다 문법이 다를 때(예: .tsx). 없으면 grammar. */
  grammarFor?(path: string): string;
  /** 파일마다 언어 이름이 다를 때(JavaScript와 TypeScript를 한 규칙으로 읽는 등). 없으면 language. 파일 사실의 language가 돼요. */
  fileLanguage?(path: string): string;
  /** 이 언어의 파일인지(보통 확장자). */
  owns(path: string): boolean;
  /** 색인에서 뺄 파일인지(생성된 코드, 빌드 산출물). text는 파일 글. */
  excluded(path: string, text: string, repo: RepoView): boolean;
  /** 파일의 역할(테스트 파일인지). */
  role(path: string, repo: RepoView): FileRole;
  /** 구문 나무에서 정의, 사용처, import를 뽑아요. */
  extract(root: SyntaxNode, text: string): FileSyntax;
  /** import의 대상을 저장소 안 파일 경로로 풀어요(패키지를 가져오면 여럿). 저장소 밖(SDK, 패키지)이면 null. */
  resolveImport(fromPath: string, spec: string, repo: RepoView): string | string[] | null;
  /**
   * import 없이 최상위 이름을 함께 쓰는 파일의 묶음 열쇠(Go: 폴더와 package 이름). 없으면 파일마다 따로예요.
   * 앱 파일은 같은 묶음이어도 테스트 파일의 이름은 보지 못해요.
   */
  scopeKey?(path: string, syntax: FileSyntax): string;
  /** 맨 이름이 감싸는 타입의 멤버를 가리키지 않는 언어(Go: 늘 `수신자.이름`)면 true. */
  readonly membersNeedReceiver?: boolean;
  /** 타입을 부르는 꼴이 생성자 호출이 아니라 타입 변환인 언어(Go)면 true. 종류는 reference예요. */
  readonly typeCallIsConversion?: boolean;
  /**
   * 구문 노드가 코드에 적힌 이름(식별자)인지: 식별자 노드이고 주석이나 글(문자열) 안이 아니에요(글에 끼운 식 안은 코드예요).
   * 보통 tree-sitter.ts의 isCodeIdentifierIn에 그 문법의 노드 이름을 줘요. rename이 색인이 잇지 못한 같은 이름 자리를 가릴 때 써요.
   */
  isCodeIdentifier(node: SyntaxNode): boolean;
  /**
   * 이름의 모양이 공개 여부를 정하는 언어(Go: 대문자로 시작하면 공개)면 줘요. check는 비공개 이름을 쓰이지 않는 공개 이름에서 빼고,
   * rename은 공개를 잃는 것과 패키지 안의 겹침을 알려요.
   */
  readonly publicity?: {
    isPublic(name: string): boolean;
    /** 비공개 이름이 보이는 범위의 열쇠(Go: 폴더와 package 이름). */
    packageOf(path: string, text: string): string;
  };
  /** 도구(테스트 실행기 등)가 이름을 보고 부르는 진입점인지. check가 쓰이지 않는 이름에서 빼요. */
  isEntryPoint?(name: string, path: string): boolean;
}

/**
 * 파일 글에서 주어진 자리(1부터 세는 줄과 열) 가운데, 그 언어의 문법으로 읽어 name이라는 코드 식별자가 적힌 자리만 골라요.
 * 주석과 글(문자열) 안은 빠져요.
 */
export async function codeIdentifiersAt(
  lang: InferredLanguage,
  path: string,
  text: string,
  name: string,
  at: { line: number; column: number }[],
): Promise<{ line: number; column: number }[]> {
  if (at.length === 0) return [];
  const parser = await parserFor(lang.grammarFor?.(path) ?? lang.grammar);
  const tree = parser.parse(text);
  parser.delete();
  if (!tree) return [];
  try {
    return at.filter((p) => {
      const node = tree.rootNode.descendantForPosition({ row: p.line - 1, column: p.column - 1 });
      return !!node && node.text === name && lang.isCodeIdentifier(node);
    });
  } finally {
    tree.delete();
  }
}

/** 추정 층이 내는 사실의 출처 이름. 예: tree-sitter-dart */
export const inferredSource = (lang: InferredLanguage) => `tree-sitter-${lang.language}`;

export interface InferredRun {
  /** 사실을 낼 파일(정밀 색인이 덮지 못한 파일). 이 밖의 파일은 읽기만 하고(이름 잇기용) 사실을 내지 않아요. */
  emit: (path: string) => boolean;
  /** 같은 언어의 정밀 사실. 사실을 내지 않는 파일의 정의는 같은 자리의 정밀 심볼 열쇠로 이어요. */
  precise: Facts;
}

/** 저장소에서 이 언어의 파일을 모두 골라요(git이 무시하는 파일 빼고, 추적하지 않는 새 파일 포함). */
export function listRepoFiles(repo: RepoInfo): Set<string> {
  if (repo.trackedFiles !== null) {
    const r = gitRun(repo.root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
    if (r.ok) return new Set(r.stdout.split('\0').filter(Boolean));
  }
  const out = new Set<string>();
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const abs = join(dir, name);
      const path = rel ? `${rel}/${name}` : name;
      if (statSync(abs).isDirectory()) walk(abs, path);
      else out.add(path);
    }
  };
  walk(repo.root, '');
  return out;
}

/**
 * 저장소마다 한 번만 셈하는 값(패키지·프로젝트 뿌리 목록 등). 같은 RepoView로 다시 부르면 처음 셈한 값을 돌려줘요.
 * 언어 규칙이 파일마다 불리는 함수(excluded, role, resolveImport)에서 저장소 전체를 다시 훑지 않게 써요.
 */
export function perRepo<T>(compute: (repo: RepoView) => T): (repo: RepoView) => T {
  const cache = new WeakMap<RepoView, T>();
  return (repo) => {
    if (!cache.has(repo)) cache.set(repo, compute(repo));
    return cache.get(repo)!;
  };
}

export function repoView(repo: RepoInfo, files: Set<string>): RepoView {
  return {
    root: repo.root,
    files,
    read: (path) => {
      try {
        return readFileSync(join(repo.root, path), 'utf8');
      } catch {
        return null;
      }
    },
  };
}

interface ParsedFile {
  path: string;
  syntax: FileSyntax;
  /** definitions와 같은 순서의 열쇠. 이을 수 없는 정의(사실을 내지 않는 파일에서 정밀 심볼을 못 찾은 것)는 null. */
  keys: (string | null)[];
  /** definitions와 같은 순서의 바깥 타입을 붙인 이름. */
  qualified: string[];
  emit: boolean;
  role: FileRole;
  /** 풀린 import(대상 파일 가운데 이 언어로 읽힌 것만. 저장소 밖이면 빈 목록). */
  imports: { syntax: SyntaxImport; targets: string[] }[];
}

/** 이 언어의 파일을 모두 읽고 이름으로 이어, emit에 든 파일의 사실을 내요. */
export async function runInferred(lang: InferredLanguage, repo: RepoInfo, opts: InferredRun): Promise<Facts> {
  const source = inferredSource(lang);
  const files = listRepoFiles(repo);
  const view = repoView(repo, files);
  const preciseAt = new Map<string, string>();
  for (const s of opts.precise.symbols) preciseAt.set(placeKey(s.path, s.range.startLine, s.range.startColumn), s.key);

  // 1) 읽기: 이 언어의 파일마다 구문을 뽑아요.
  const parsed = new Map<string, ParsedFile>();
  for (const path of [...files].filter((p) => lang.owns(p)).sort()) {
    const text = view.read(path);
    if (text === null || lang.excluded(path, text, view)) continue;
    const parser = await parserFor(lang.grammarFor?.(path) ?? lang.grammar);
    const tree = parser.parse(text);
    parser.delete();
    if (!tree) continue;
    const syntax = lang.extract(tree.rootNode, text);
    tree.delete();
    const emit = opts.emit(path);
    const qualified = syntax.definitions.map((_, i) => qualifiedName(syntax.definitions, i));
    const keys = syntax.definitions.map((d, i) =>
      emit ? null : (preciseAt.get(placeKey(path, d.range.startLine, d.range.startColumn)) ?? null),
    );
    if (emit) assignKeys(source, path, syntax.definitions, keys);
    parsed.set(path, { path, syntax, keys, qualified, emit, role: lang.role(path, view), imports: [] });
  }
  for (const f of parsed.values()) {
    f.imports = f.syntax.imports.map((imp) => {
      const resolved = lang.resolveImport(f.path, imp.spec, view);
      const targets = resolved === null ? [] : typeof resolved === 'string' ? [resolved] : resolved;
      return { syntax: imp, targets: targets.filter((t) => parsed.has(t)) };
    });
  }

  // 2) 이름 찾기 표
  const scopes = scopeFiles(lang, parsed);
  const visible = visibleFiles(parsed, scopes);
  const owners = ownerTypes(parsed, scopes);
  const membersByName = new Map<string, { file: ParsedFile; index: number }[]>();
  for (const f of parsed.values()) {
    f.syntax.definitions.forEach((d, index) => {
      if ((d.parent === undefined && d.owner === undefined) || f.keys[index] === null) return;
      const list = membersByName.get(d.name) ?? [];
      list.push({ file: f, index });
      membersByName.set(d.name, list);
    });
  }

  // 3) 사실 내기
  const facts: Facts = { files: [], symbols: [], relations: [] };
  for (const f of parsed.values()) {
    if (!f.emit) continue;
    facts.files.push({ path: f.path, language: lang.fileLanguage?.(f.path) ?? lang.language, role: f.role });
    f.syntax.definitions.forEach((d, i) => {
      facts.symbols.push({
        key: f.keys[i]!,
        name: d.name,
        qualifiedName: f.qualified[i]!,
        kind: d.kind,
        path: f.path,
        range: d.range,
        enclosingRange: d.enclosingRange,
        ...(parentKey(f, i, owners) !== null ? { parentKey: parentKey(f, i, owners)! } : {}),
        confidence: 'inferred',
        source,
      } satisfies SymbolFact);
    });
    for (const imp of f.imports) {
      if (!imp.syntax.emit) continue;
      for (const path of imp.targets) facts.relations.push(relation('import', { path: f.path, range: imp.syntax.range }, { path }, source));
    }
    const seeing = visible.get(f.path)!;
    const packages = qualifiers(f, parsed);
    const scope = scopes.get(f.path)!;
    for (const ref of f.syntax.references) {
      const target = resolve(lang, f, ref, { seeing, packages, scope, parsed, membersByName });
      if (!target) continue;
      const def = target.file.syntax.definitions[target.index]!;
      const asType = TYPE_KINDS.has(def.kind) && (ref.kind === 'read' || (ref.kind === 'call' && lang.typeCallIsConversion === true));
      const kind = ref.doc || asType ? 'reference' : ref.kind;
      const from = { path: f.path, range: ref.range, ...(ref.in !== undefined ? { symbolKey: f.keys[ref.in]! } : {}) };
      facts.relations.push({ ...relation(kind, from, { symbolKey: target.file.keys[target.index]! }, source), ...(ref.doc ? { doc: true } : {}), ...(ref.declaring ? { declaring: true } : {}) });
    }
  }
  return facts;
}

function relation(kind: RelationKind, from: RelationFact['from'], to: RelationFact['to'], source: string): RelationFact {
  return { kind, from, to, confidence: 'inferred', kindConfidence: 'inferred', source };
}

/** 바깥 정의 이름을 점으로 이은 이름(예: Cart.add). */
function qualifiedName(defs: SyntaxDefinition[], i: number): string {
  const names: string[] = [];
  let outermost = i;
  for (let at: number | undefined = i; at !== undefined; at = defs[at]!.parent) {
    names.unshift(defs[at]!.name);
    outermost = at;
  }
  const owner = defs[outermost]!.owner;
  return (owner !== undefined ? [owner, ...names] : names).join('.');
}

/** 기술자 꼬리: 타입은 '#', 부르는 것은 '().', 값은 '.'(SCIP 심볼과 비슷한 꼴). */
function descriptor(d: SyntaxDefinition): string {
  if (TYPE_KINDS.has(d.kind)) return `${d.name}#`;
  if (d.kind === 'function' || d.kind === 'method' || d.kind === 'constructor') return `${d.name}().`;
  return `${d.name}.`;
}

/**
 * 추정 심볼 열쇠: `<출처> <경로> <바깥 정의부터의 기술자>`. 예: 'tree-sitter-dart lib/src/cart.dart Cart#add().'
 * 경로와 이름에서만 나와서 OS와 무관하고, 다시 색인해도 같아요. 같은 열쇠가 또 나오면(getter와 setter 등) 뒤에 '~2'를 붙여요.
 */
function assignKeys(source: string, path: string, defs: SyntaxDefinition[], keys: (string | null)[]): void {
  const used = new Map<string, number>();
  const chain = (i: number): string => {
    const d = defs[i]!;
    const outer = d.parent !== undefined ? chain(d.parent) : d.owner !== undefined ? `${d.owner}#` : '';
    return outer + descriptor(d);
  };
  defs.forEach((_, i) => {
    const base = `${source} ${path} ${chain(i)}`;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    keys[i] = n === 1 ? base : `${base}~${n}`;
  });
}

/** 파일마다 import 없이 이름을 함께 쓰는 파일(자기 자신 포함). scopeKey가 없는 언어는 자기 자신뿐이에요. */
function scopeFiles(lang: InferredLanguage, parsed: Map<string, ParsedFile>): Map<string, string[]> {
  const keyOf = (f: ParsedFile) => lang.scopeKey?.(f.path, f.syntax) ?? f.path;
  const byKey = new Map<string, ParsedFile[]>();
  for (const f of parsed.values()) {
    const list = byKey.get(keyOf(f));
    if (list) list.push(f);
    else byKey.set(keyOf(f), [f]);
  }
  return new Map(
    [...parsed.values()].map((f) => [f.path, byKey.get(keyOf(f))!.filter((x) => f.role === 'test' || x.role !== 'test').map((x) => x.path)]),
  );
}

/** 본문 밖 멤버(owner)의 타입 정의: 같은 파일, 그다음 같은 이름 공간의 파일에서 찾아요. 파일 경로 → 타입 이름 → 열쇠. */
function ownerTypes(parsed: Map<string, ParsedFile>, scopes: Map<string, string[]>): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const path of parsed.keys()) {
    const types = new Map<string, string>();
    for (const other of [path, ...scopes.get(path)!]) {
      const file = parsed.get(other)!;
      file.syntax.definitions.forEach((d, i) => {
        const key = file.keys[i];
        if (d.parent === undefined && TYPE_KINDS.has(d.kind) && key && !types.has(d.name)) types.set(d.name, key);
      });
    }
    out.set(path, types);
  }
  return out;
}

function parentKey(f: ParsedFile, i: number, owners: Map<string, Map<string, string>>): string | null {
  const d = f.syntax.definitions[i]!;
  if (d.parent !== undefined) return f.keys[d.parent]!;
  return d.owner !== undefined ? (owners.get(f.path)!.get(d.owner) ?? null) : null;
}

/** 파일의 `패키지.이름` 꼴 import: 패키지 이름 → 가져온 파일(저장소 밖이면 빈 목록). */
function qualifiers(f: ParsedFile, parsed: Map<string, ParsedFile>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { syntax, targets } of f.imports) {
    if (!syntax.qualified) continue;
    // 별칭이 없는 저장소 밖 패키지는 경로의 끝 칸(`/v2`, `.v3` 같은 판 번호는 빼요)을 이름으로 봐요.
    const written = syntax.spec.split('/').filter((p) => !/^v\d+$/.test(p)).at(-1)!.replace(/\.v\d+$/, '');
    const name = syntax.qualified.name ?? (targets[0] ? parsed.get(targets[0])!.syntax.namespace : undefined) ?? written;
    out.set(name, targets);
  }
  return out;
}

/**
 * 파일마다 최상위 이름이 보이는 파일들: 자기 자신과 같은 이름 공간의 파일(scopes), 가져온 파일과 그 파일이 다시
 * 내보내는 파일(이어서), 이름 공간을 함께 쓰는 파일(sharesScope)이 보는 파일. `패키지.이름` 꼴 import는 넣지 않아요.
 */
function visibleFiles(parsed: Map<string, ParsedFile>, scopes: Map<string, string[]>): Map<string, Set<string>> {
  const exported = new Map<string, Set<string>>();
  const exportsOf = (path: string): Set<string> => {
    let out = exported.get(path);
    if (out) return out;
    out = new Set([path]);
    exported.set(path, out);
    for (const imp of parsed.get(path)?.imports ?? []) {
      if (imp.syntax.reexport) for (const target of imp.targets) for (const p of exportsOf(target)) out.add(p);
    }
    return out;
  };
  const own = (path: string): Set<string> => {
    const out = new Set(exportsOf(path));
    for (const p of scopes.get(path)!) out.add(p);
    for (const imp of parsed.get(path)!.imports) {
      if (imp.syntax.sharesScope || imp.syntax.qualified) continue;
      for (const target of imp.targets) for (const p of exportsOf(target)) out.add(p);
    }
    return out;
  };
  const result = new Map<string, Set<string>>();
  for (const path of parsed.keys()) result.set(path, own(path));
  for (const f of parsed.values()) {
    for (const imp of f.imports) {
      if (imp.syntax.sharesScope) for (const target of imp.targets) for (const p of own(target)) result.get(f.path)!.add(p);
    }
  }
  return result;
}

type Found = { file: ParsedFile; index: number };

/** 하나뿐이면 그것, 아니면(없거나 여럿) null. 여럿 가운데 하나를 고르지 않아요: 다른 같은 이름일 수 있어서요. */
const only = (list: Found[]): Found | null => (list.length === 1 ? list[0]! : null);

/** 사용처를 잇는 데 쓰는 그 파일의 이름 찾기 표. */
interface Lookup {
  /** 맨 이름이 보이는 파일. */
  seeing: Set<string>;
  /** `패키지.이름`의 패키지 이름 → 그 파일들. */
  packages: Map<string, string[]>;
  /** 같은 이름 공간의 파일. */
  scope: string[];
  parsed: Map<string, ParsedFile>;
  membersByName: Map<string, Found[]>;
}

/**
 * 사용처 하나가 가리키는 정의를 이름으로 찾아요.
 * - 이름: 감싸는 타입들의 멤버(membersNeedReceiver가 아니면) → 보이는 파일의 최상위 정의.
 * - `패키지.이름`: 그 패키지 파일의 최상위 정의.
 * - 멤버(`.이름`): 수신자가 타입 이름이면 그 타입의 멤버. 아니면 같은 이름 멤버가 저장소에 하나뿐일 때, 그다음 보이는 파일에 하나뿐일 때.
 */
function resolve(lang: InferredLanguage, f: ParsedFile, ref: SyntaxReference, lookup: Lookup): Found | null {
  const { seeing, packages, scope, parsed, membersByName } = lookup;
  const linkable = (x: Found) => x.file.keys[x.index] !== null;
  const membersOf = (owner: Found, name: string): Found[] => {
    const out: Found[] = owner.file.syntax.definitions.flatMap((d, index) => (d.parent === owner.index && d.name === name ? [{ file: owner.file, index }] : []));
    const type = owner.file.syntax.definitions[owner.index]!.name;
    for (const path of new Set([owner.file.path, ...scope])) {
      const file = parsed.get(path)!;
      file.syntax.definitions.forEach((d, index) => {
        if (d.owner === type && d.name === name) out.push({ file, index });
      });
    }
    return out.filter(linkable);
  };
  const topLevel = (name: string, paths: Iterable<string> = seeing): Found[] => {
    const out: Found[] = [];
    for (const path of paths) {
      const file = parsed.get(path)!;
      file.syntax.definitions.forEach((d, index) => {
        if (d.parent === undefined && d.owner === undefined && d.name === name) out.push({ file, index });
      });
    }
    return out.filter(linkable);
  };
  const bare = (name: string, at: number | undefined): Found | null => {
    for (let i = lang.membersNeedReceiver ? undefined : at; i !== undefined; i = f.syntax.definitions[i]!.parent) {
      if (!TYPE_KINDS.has(f.syntax.definitions[i]!.kind)) continue;
      const hit = only(membersOf({ file: f, index: i }, name));
      if (hit) return hit;
    }
    return only(topLevel(name));
  };

  // 패키지 이름 자체는 사용처가 아니에요.
  if (!ref.member) return packages.has(ref.name) ? null : bare(ref.name, ref.in);
  if (ref.member.qualifier !== undefined) {
    const imported = packages.get(ref.member.qualifier);
    if (imported) return only(topLevel(ref.name, imported));
    const owner = bare(ref.member.qualifier, ref.in);
    if (owner && TYPE_KINDS.has(owner.file.syntax.definitions[owner.index]!.kind)) {
      const hit = only(membersOf(owner, ref.name));
      if (hit) return hit;
    }
  }
  const all = membersByName.get(ref.name) ?? [];
  const near = new Set([...seeing, ...[...packages.values()].flat()]);
  return only(all) ?? only(all.filter((x) => near.has(x.file.path)));
}
