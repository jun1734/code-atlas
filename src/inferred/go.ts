// Go 추정 규칙: tree-sitter-go 구문 나무에서 정의, 사용처, import를 뽑아요.
// 이름 잇기는 추정 층(layer.ts)이 해요. 파일 고르기와 import 풀기는 정밀 어댑터와 같은 Go 관례를,
// 사용처의 종류는 정밀 어댑터가 쓰는 것과 같은 문법 읽기(go-syntax.ts)를 써요.
import { posix } from 'node:path';
import { goRole, isExcludedGo, isExportedGo, isGoTestEntry, namedGoModules, ownsGo, packageDirOf } from '../adapters/go-conventions.ts';
import { goSyntax, type GoSyntax } from '../adapters/go-syntax.ts';
import { positionKey, type SymbolKind } from '../facts.ts';
import { perRepo, type FileSyntax, type InferredLanguage, type SyntaxReference } from './layer.ts';
import { isCodeIdentifierIn, namedChildren, rangeOf, same, type CodeIdentifierNodes, type SyntaxNode } from './tree-sitter.ts';

/** 지역 타입(타입 매개변수, 함수 안의 type)은 값 이름과 따로 봐요(`func f(config config)`의 타입은 지역이 아니에요). */
const typeLocal = (name: string) => `type ${name}`;

/** 한 파일을 읽는 동안의 상태. */
class Extractor {
  readonly out: FileSyntax = { definitions: [], references: [], imports: [] };
  /** 정의와 지역 선언의 이름 노드(사용처로 세지 않아요). 시작 위치로 가려요. */
  private readonly declared = new Set<number>();
  private readonly syntax: GoSyntax;

  constructor(root: SyntaxNode) {
    this.syntax = goSyntax(root);
    for (const c of namedChildren(root)) this.top(c);
  }

  private define(name: SyntaxNode, kind: SymbolKind, whole: SyntaxNode, outer: { parent?: number; owner?: string } = {}): number {
    this.declared.add(name.startIndex);
    this.out.definitions.push({ name: name.text, kind, range: rangeOf(name), enclosingRange: rangeOf(whole), ...outer });
    return this.out.definitions.length - 1;
  }

  private top(n: SyntaxNode): void {
    switch (n.type) {
      case 'package_clause': {
        const name = namedChildren(n)[0];
        if (name) this.out.namespace = name.text;
        break;
      }
      case 'import_declaration':
        for (const spec of n.descendantsOfType('import_spec')) if (spec) this.importSpec(spec);
        break;
      case 'function_declaration': {
        const name = n.childForFieldName('name');
        if (!name) break;
        const self = this.define(name, 'function', n);
        this.walk(n, self, this.locals(n));
        break;
      }
      case 'method_declaration': {
        const name = n.childForFieldName('name');
        if (!name) break;
        const receiver = n.childForFieldName('receiver')?.descendantsOfType('type_identifier')[0];
        const self = this.define(name, 'method', n, receiver ? { owner: receiver.text } : {});
        this.walk(n, self, this.locals(n));
        break;
      }
      case 'type_declaration':
        for (const spec of namedChildren(n)) if (spec.type === 'type_spec' || spec.type === 'type_alias') this.type(spec);
        break;
      case 'const_declaration':
      case 'var_declaration':
        for (const spec of [...n.descendantsOfType('const_spec'), ...n.descendantsOfType('var_spec')]) {
          if (!spec) continue;
          const names = spec.childrenForFieldName('name').filter((c): c is SyntaxNode => c?.type === 'identifier');
          const made = names.map((name) => this.define(name, spec.type === 'const_spec' ? 'constant' : 'variable', spec));
          this.walk(spec, made[0], this.locals(spec, false));
        }
        break;
    }
  }

  private importSpec(n: SyntaxNode): void {
    const path = n.childForFieldName('path');
    if (!path) return;
    const name = n.childForFieldName('name');
    this.out.imports.push({
      spec: path.text.slice(1, -1),
      range: rangeOf(path),
      reexport: false,
      emit: true,
      // `. "경로"`는 이름을 맨 이름으로 가져와요.
      ...(name?.type === 'dot' ? {} : { qualified: name ? { name: name.text } : {} }),
    });
  }

  /** 타입 선언 하나. struct는 class, 나머지는 interface나 type이에요. */
  private type(spec: SyntaxNode): void {
    const name = spec.childForFieldName('name');
    const body = spec.childForFieldName('type');
    if (!name) return;
    const kind = body?.type === 'struct_type' ? 'class' : body?.type === 'interface_type' ? 'interface' : 'type';
    const self = this.define(name, kind, spec);
    const locals = this.locals(spec, false);
    if (body?.type === 'struct_type') {
      for (const field of body.descendantsOfType('field_declaration')) {
        // 안쪽 struct의 필드는 그 이름으로 잇지 않아요.
        if (!field || !same(field.parent?.parent, body)) continue;
        for (const f of field.childrenForFieldName('name')) if (f?.type === 'field_identifier') this.define(f, 'field', field, { parent: self });
      }
    } else if (body?.type === 'interface_type') {
      for (const method of namedChildren(body)) {
        const m = method.type === 'method_elem' ? method.childForFieldName('name') : null;
        if (!m) continue;
        const made = this.define(m, 'method', method, { parent: self });
        this.walk(method, made, locals);
      }
    }
    this.walk(spec, self, locals);
  }

  /**
   * 노드 안에서 선언되는 지역 이름(수신자, 매개변수, `:=`, var·const·type, range, type switch, 타입 매개변수).
   * 선언한 자리는 사용처로 세지 않아요. 함수 하나를 한 범위로 봐요.
   * specs가 false면(최상위 선언) var·const·type의 이름은 지역이 아니에요.
   */
  private locals(root: SyntaxNode, specs = true): Set<string> {
    const out = new Set<string>();
    const add = (id: SyntaxNode | null | undefined, asType = false) => {
      if (!id || (id.type !== 'identifier' && id.type !== 'type_identifier')) return;
      out.add(asType ? typeLocal(id.text) : id.text);
      this.declared.add(id.startIndex);
    };
    const addAll = (list: SyntaxNode | null | undefined) => {
      for (const c of list ? namedChildren(list) : []) add(c);
    };
    const visit = (n: SyntaxNode) => {
      switch (n.type) {
        case 'parameter_declaration':
        case 'variadic_parameter_declaration':
          for (const name of n.childrenForFieldName('name')) add(name);
          break;
        case 'type_parameter_declaration':
          for (const name of n.childrenForFieldName('name')) add(name, true);
          break;
        case 'short_var_declaration':
          addAll(n.childForFieldName('left'));
          break;
        case 'range_clause':
        case 'receive_statement':
          if (n.children.some((c) => c?.type === ':=')) addAll(n.childForFieldName('left'));
          break;
        case 'type_switch_statement':
          addAll(n.childForFieldName('alias'));
          break;
        case 'var_spec':
        case 'const_spec':
          if (specs) for (const name of n.childrenForFieldName('name')) add(name);
          break;
        case 'type_spec':
        case 'type_alias':
          if (specs) add(n.childForFieldName('name'), true);
          break;
      }
      for (const c of namedChildren(n)) visit(c);
    };
    visit(root);
    return out;
  }

  /** 노드 안의 사용처를 모두 모아요. at은 감싸는 정의, locals는 지역 이름. */
  private walk(n: SyntaxNode, at: number | undefined, locals: Set<string>): void {
    // 인터페이스의 메서드는 type()이 그 메서드를 감싸는 정의로 두고 읽어요.
    if (n.type === 'method_elem' && this.out.definitions[at!]?.kind === 'interface') return;
    if (n.type === 'selector_expression') {
      const operand = n.childForFieldName('operand')!;
      const field = n.childForFieldName('field')!;
      const qualifier = operand.type === 'identifier' && !locals.has(operand.text) ? operand.text : undefined;
      this.walk(operand, at, locals);
      this.ref(field, at, qualifier !== undefined ? { qualifier } : {});
      return;
    }
    if (n.type === 'qualified_type') {
      const name = n.childForFieldName('name')!;
      this.ref(name, at, { qualifier: n.childForFieldName('package')!.text });
      return;
    }
    if (n.type === 'keyed_element' && this.fieldKey(n, at, locals)) return;
    // field_identifier는 `.이름`(위)이 아니면 필드·메서드의 선언이에요.
    if (n.type === 'identifier' || n.type === 'type_identifier') {
      const local = locals.has(n.type === 'identifier' ? n.text : typeLocal(n.text));
      if (!this.declared.has(n.startIndex) && n.text !== '_' && !local) this.ref(n, at);
      return;
    }
    for (const c of namedChildren(n)) this.walk(c, at, locals);
  }

  /** `Cart{prices: x}`의 prices는 그 타입의 필드예요. map·배열 글의 열쇠는 보통의 식이라 false예요. */
  private fieldKey(n: SyntaxNode, at: number | undefined, locals: Set<string>): boolean {
    const [key, value] = namedChildren(n);
    const name = key?.type === 'literal_element' ? namedChildren(key)[0] : key;
    if (!value || name?.type !== 'identifier') return false;
    const literal = n.parent?.parent;
    const type = literal?.type === 'composite_literal' ? literal.childForFieldName('type') : null;
    if (type && ['map_type', 'slice_type', 'array_type', 'implicit_length_array_type'].includes(type.type)) return false;
    this.ref(name, at, type?.type === 'type_identifier' ? { qualifier: type.text } : {});
    this.walk(value, at, locals);
    return true;
  }

  private ref(n: SyntaxNode, at: number | undefined, member?: SyntaxReference['member']): void {
    const here = positionKey(n.startPosition.row, n.startPosition.column);
    const kind = this.syntax.embeddedAt.has(here) ? 'extends' : (this.syntax.kindAt.get(here) ?? 'reference');
    const declaring = this.syntax.receiverAt.has(here) ? { declaring: true } : {};
    this.out.references.push({ name: n.text, range: rangeOf(n), kind, ...(at !== undefined ? { in: at } : {}), ...(member ? { member } : {}), ...declaring });
  }
}

const modules = perRepo((repo) => namedGoModules(repo.files, (path) => repo.read(path)));

/** 폴더마다의 Go 파일(_test.go 빼고). 패키지를 가져오면 이 파일들을 가져와요. */
const packageFiles = perRepo((repo) => {
  const out = new Map<string, string[]>();
  for (const f of [...repo.files].sort()) {
    if (!ownsGo(f) || goRole(f) === 'test') continue;
    const list = out.get(posix.dirname(f));
    if (list) list.push(f);
    else out.set(posix.dirname(f), [f]);
  }
  return out;
});

/** tree-sitter-go의 식별자와 글·주석 노드. Go의 글에는 식을 끼우지 않아요. */
const GO_NODES: CodeIdentifierNodes = {
  identifier: (type) => type.includes('identifier'),
  text: new Set(['interpreted_string_literal', 'raw_string_literal', 'rune_literal', 'comment']),
  embedded: new Set(),
};

export const goInferred: InferredLanguage = {
  language: 'go',
  grammar: 'go',
  membersNeedReceiver: true,
  typeCallIsConversion: true,
  isCodeIdentifier: (node) => isCodeIdentifierIn(node, GO_NODES),
  owns: ownsGo,
  publicity: {
    isPublic: isExportedGo,
    packageOf: (path, text) => `${posix.dirname(path)} ${/^package\s+([\p{L}\p{N}_]+)/mu.exec(text)?.[1] ?? ''}`,
  },
  isEntryPoint: isGoTestEntry,
  excluded: (path, text) => isExcludedGo(path, text),
  role: (path) => goRole(path),
  scopeKey: (path, syntax) => `${posix.dirname(path)} ${syntax.namespace ?? ''}`,
  extract: (root) => new Extractor(root).out,
  resolveImport(_fromPath, spec, repo) {
    const dir = packageDirOf(spec, modules(repo));
    return dir === null ? null : (packageFiles(repo).get(dir === '' ? '.' : dir) ?? null);
  },
};
