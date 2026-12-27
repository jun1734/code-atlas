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

/** 대문자로 시작하는 이름이 패키지 밖에 공개돼요. */
export const isExportedGo = (name: string): boolean => /^\p{Lu}/u.test(name);

/**
 * `go test`가 이름을 보고 부르는 함수(`_test.go`의 TestX, BenchmarkX, FuzzX, ExampleX). 뒤가 소문자면 아니에요(Testify).
 * main과 init은 소문자라 공개 이름 검사에 애초에 들지 않아요.
 */
export const isGoTestEntry = (name: string, path: string): boolean =>
  goRole(path) === 'test' && /^(Test|Benchmark|Fuzz|Example)(?!\p{Ll})/u.test(name);

export interface GoModule {
  /** go.mod가 있는 폴더(저장소 기준, '' = 뿌리). */
  dir: string;
}

/** 모듈 경로(`module` 줄)를 아는 모듈. */
export interface NamedGoModule extends GoModule {
  path: string;
}

/** import 경로의 패키지가 든 저장소 안 모듈(모듈 경로가 가장 긴 것). 저장소 밖 패키지면 undefined. */
export function moduleOfSpec(spec: string, modules: readonly NamedGoModule[]): NamedGoModule | undefined {
  return modules.filter((m) => spec === m.path || spec.startsWith(`${m.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
}

/** 같은 패키지(이름을 import 없이 함께 쓰는 파일)의 열쇠: 폴더와 package 이름. */
export const goPackageKey = (path: string, packageName: string): string => `${posix.dirname(path)} ${packageName}`;

/**
 * 폴더마다의 Go 파일(_test.go 빼고, 경로순). 패키지를 가져오면 이 파일들을 가져와요.
 * 폴더는 packageDirOf의 답과 같은 꼴이에요('' = 뿌리).
 */
export function goPackageFiles(files: Iterable<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of [...files].sort()) {
    if (!ownsGo(f) || goRole(f) === 'test') continue;
    const dir = posix.dirname(f) === '.' ? '' : posix.dirname(f);
    const list = out.get(dir);
    if (list) list.push(f);
    else out.set(dir, [f]);
  }
  return out;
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

/** import 경로가 가리키는 저장소 안 폴더(저장소 기준, '' = 뿌리). 저장소 밖 패키지면 null. */
export function packageDirOf(spec: string, modules: readonly NamedGoModule[]): string | null {
  const module = moduleOfSpec(spec, modules);
  return module ? posix.join(module.dir, spec.slice(module.path.length + 1)) : null;
}

/** go.mod에서 읽은 모듈 경로와 그 폴더. 모듈 경로가 없는 go.mod는 빼요. */
export function namedGoModules(files: Iterable<string>, read: (path: string) => string | null): NamedGoModule[] {
  return goModules(files).flatMap(({ dir }) => {
    const path = modulePathOf(read(dir ? `${dir}/go.mod` : 'go.mod') ?? '');
    return path ? [{ path, dir }] : [];
  });
}
