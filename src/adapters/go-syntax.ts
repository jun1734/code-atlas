// scip-go가 주지 않는 것을 tree-sitter-go의 문법으로 읽어요: 사용처의 종류, 타입에 품은 자리(embedding), import 문.
// 자리는 `줄:열`(0부터, 열은 UTF-16 단위)이에요.
import { positionKey, type RelationKind } from '../facts.ts';
import { namedChildren, type SyntaxNode } from '../inferred/tree-sitter.ts';

export interface GoSyntax {
  /** 식별자 자리 → 문법으로 가린 사용처 종류. 없는 자리는 reference예요. */
  kindAt: Map<string, RelationKind>;
  /** struct·interface가 타입을 품는 자리의 타입 이름. */
  embeddedAt: Set<string>;
  /** 메서드 수신자에 적힌 타입 이름. */
  receiverAt: Set<string>;
  /** import 경로의 첫 글자(여는 따옴표 다음) 자리 → 경로. scip-go가 패키지 심볼을 적는 자리예요. */
  importAt: Map<string, string>;
}

const at = (n: SyntaxNode) => positionKey(n.startPosition.row, n.startPosition.column);

/** 식 하나가 가리키는 이름의 노드: `x`, `a.x`의 x, `f[int]`의 f, `(f)`의 f. */
function nameOf(node: SyntaxNode | null): SyntaxNode | null {
  if (!node) return null;
  switch (node.type) {
    case 'identifier':
    case 'field_identifier':
    case 'type_identifier':
      return node;
    case 'selector_expression':
      return node.childForFieldName('field');
    case 'qualified_type':
      return node.childForFieldName('name');
    case 'index_expression':
      return nameOf(node.childForFieldName('operand'));
    case 'generic_type':
      return nameOf(node.childForFieldName('type'));
    case 'pointer_type':
    case 'parenthesized_expression':
    case 'negated_type':
      return nameOf(namedChildren(node)[0] ?? null);
    default:
      return null;
  }
}

export function goSyntax(root: SyntaxNode): GoSyntax {
  const out: GoSyntax = { kindAt: new Map(), embeddedAt: new Set(), receiverAt: new Set(), importAt: new Map() };
  const mark = (node: SyntaxNode | null, kind: RelationKind) => {
    const name = nameOf(node);
    if (name) out.kindAt.set(at(name), kind);
  };
  /** 값이 오는 식별자는 read, 타입 표기는 reference. 부름·쓰기는 바깥 노드에서 먼저 정해요. */
  const visit = (node: SyntaxNode) => {
    switch (node.type) {
      case 'import_spec': {
        const path = node.childForFieldName('path');
        if (path) out.importAt.set(positionKey(path.startPosition.row, path.startPosition.column + 1), path.text.slice(1, -1));
        return;
      }
      case 'method_declaration':
        for (const t of node.childForFieldName('receiver')?.descendantsOfType('type_identifier') ?? []) if (t) out.receiverAt.add(at(t));
        break;
      case 'call_expression':
        mark(node.childForFieldName('function'), 'call');
        break;
      case 'assignment_statement':
      case 'range_clause': {
        // `:=`는 새 이름을 만드는 것이라 다른 문(short_var_declaration)이에요. range는 `=`일 때만 있는 이름에 써요.
        if (node.type === 'range_clause' && !node.children.some((c) => c?.type === '=')) break;
        const left = node.childForFieldName('left');
        if (left) for (const target of namedChildren(left)) mark(target, 'write');
        break;
      }
      case 'inc_statement':
      case 'dec_statement':
        mark(namedChildren(node)[0] ?? null, 'write');
        break;
      case 'keyed_element': {
        // `Cart{prices: x}`의 prices: 필드에 써요. map의 열쇠로 쓴 이름은 읽는 것이지만 scip이 필드가 아니라 값으로 이어요.
        const key = namedChildren(node)[0];
        const literal = node.parent?.parent;
        if (key && literal?.childForFieldName('type')?.type !== 'map_type') {
          const name = key.type === 'literal_element' ? namedChildren(key)[0] : key;
          if (name?.type === 'identifier' || name?.type === 'field_identifier') out.kindAt.set(at(name), 'write');
        }
        break;
      }
      case 'field_declaration':
        // 이름 없는 필드가 embedding이에요: `Base`, `*Base`, `pkg.Base`.
        if (!node.childForFieldName('name')) {
          const name = nameOf(node.childForFieldName('type'));
          if (name) out.embeddedAt.add(at(name));
        }
        break;
      case 'type_elem': {
        // interface 안의 타입 하나가 품는 것이에요. `~int | string` 같은 타입 제약은 아니에요.
        const types = namedChildren(node);
        if (node.parent?.type === 'interface_type' && types.length === 1) {
          const name = nameOf(types[0]!);
          if (name) out.embeddedAt.add(at(name));
        }
        break;
      }
      case 'identifier':
      case 'field_identifier':
        if (!out.kindAt.has(at(node))) out.kindAt.set(at(node), 'read');
        break;
    }
    for (const child of namedChildren(node)) visit(child);
  };
  visit(root);
  return out;
}
