// Go 관례: 모듈, 뺄 파일, 테스트 파일. 정밀 어댑터가 쓰고, 추정 규칙도 같은 것을 써요.
import { posix } from 'node:path';
import { hasGeneratedMark } from './conventions.ts';

/** 생성된 코드의 공식 표시(https://go.dev/s/generatedcode): 한 줄 전체가 `// Code generated … DO NOT EDIT.`예요. */
const GENERATED_MARK = /^\/\/ Code generated .* DO NOT EDIT\.\r?$/m;

export const ownsGo = (path: string): boolean => path.endsWith('.go');

/** 남의 코드(vendor/)와 생성된 코드는 색인에서 빼요. head는 파일 머리예요(모르면 빈 글). */
export function isExcludedGo(path: string, head: string): boolean {
  return path.split('/').slice(0, -1).includes('vendor') || hasGeneratedMark(head, GENERATED_MARK);
}

export const goRole = (path: string): 'app' | 'test' => (path.endsWith('_test.go') ? 'test' : 'app');

export interface GoModule {
  /** go.mod가 있는 폴더(저장소 기준, '' = 뿌리). */
  dir: string;
}

/**
 * go.mod가 있는 폴더들. go 명령이 패키지로 보지 않는 폴더(vendor, testdata, '.'이나 '_'로 시작) 안의 것은 빼요.
 */
export function goModules(files: Iterable<string>): GoModule[] {
  return [...files]
    .filter((f) => posix.basename(f) === 'go.mod')
    .map((f) => (posix.dirname(f) === '.' ? '' : posix.dirname(f)))
    .filter((dir) => !dir.split('/').some((p) => p === 'vendor' || p === 'testdata' || p.startsWith('.') || p.startsWith('_')))
    .sort()
    .map((dir) => ({ dir }));
}

/** go.mod의 모듈 경로(`module example.com/shop`). 없으면 null. */
export const modulePathOf = (goMod: string): string | null => /^module\s+"?([^\s"]+)/m.exec(goMod)?.[1] ?? null;
