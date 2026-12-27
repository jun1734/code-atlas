// 시험 경계(AGENTS.md): 시험은 명령줄과 MCP로만 도구를 불러요. 내부 모듈(src/)을 가져오거나
// 색인 DB를 직접 여는(node:sqlite) 시험 파일이 생기면 여기서 걸려요.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const testDir = fileURLToPath(new URL('.', import.meta.url));
const srcDir = resolve(testDir, '..', 'src');

/** 경계를 넘는 것을 허용한 파일과 그 까닭. 새로 더하려면 명령줄로는 시험할 수 없는 까닭이 있어야 해요. */
const ALLOWED: Record<string, string> = {
  'facts.test.ts': '사실이 아주 많을 때의 appendFacts(#3)는 그만큼 큰 예제 저장소 없이는 명령줄로 재현할 수 없어요',
  'map.test.ts': '옛 스키마의 색인은 명령줄로 만들 수 없어서 DB의 스키마 번호만 바꿔요',
};

// 줄 머리의 import/export 문과 import() 호출만 봐요. 시험이 예제에 써 넣는 소스 글은 줄 머리에 있지 않아요.
const SPECIFIERS = /^(?:import|export)\b(?:[^'";]*?\bfrom)?\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm;

function crossesBoundary(file: string): boolean {
  return [...readFileSync(file, 'utf8').matchAll(SPECIFIERS)].some((m) => {
    const spec = m[1] ?? m[2]!;
    if (spec === 'node:sqlite' || spec === 'sqlite') return true;
    return spec.startsWith('.') && resolve(dirname(file), spec).startsWith(srcDir + sep);
  });
}

test('시험 파일은 내부 모듈과 색인 DB를 직접 쓰지 않아요', () => {
  const crossing = readdirSync(testDir, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts') && !path.startsWith(`fixtures${sep}`))
    .filter((path) => crossesBoundary(join(testDir, path)))
    .map((path) => relative(testDir, join(testDir, path)).replaceAll(sep, '/'));
  // 예외 목록과 정확히 같아야 해요. 고쳐져서 필요 없어진 예외도 지워요.
  assert.deepEqual(crossing.sort(), Object.keys(ALLOWED).sort());
});
