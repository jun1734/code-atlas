// Go 정밀 어댑터: 저장소의 go.mod가 있는 폴더마다 scip-go를 돌리고 SCIP 색인을 사실로 옮겨요.
//
// scip-go는 code-atlas에 묶지 않고 사용자가 설치해요. 저장소의 빌드를 읽지만 네트워크를 쓰지 않고 모듈 파일을 고치지
// 않게(ADR-0002) go 명령의 환경 변수를 정해요.
//
// scip-go는 모듈 캐시에 의존성이 없어도 성공으로 끝나고 그 이름을 잇지 못한 색인을 내요. 그래서 색인 전에 오프라인
// `go list`로 확인하고, 빠진 것이 있는 모듈(과 그 모듈을 가져다 쓰는 모듈)은 색인하지 않고 SetupNeeded로 알려
// 추정 층이 메우게 해요. 나머지 모듈은 정밀로 색인해요.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import { appendFacts, emptyFacts, IndexerMissing, type LanguageAdapter, type RepoInfo, SetupNeeded } from '../facts.ts';
import { listRepoFiles, repoView } from '../inferred/layer.ts';
import { run, runOrThrow } from '../run.ts';
import { scipToFacts } from '../scip/to-facts.ts';
import { goModules, isExcludedGo, moduleOfSpec, type NamedGoModule, namedGoModules, ownsGo, packageDirOf } from './go-conventions.ts';
import { refineGoFacts } from './go-refine.ts';

/** 시험한 scip-go 버전. README와 CI도 이 버전을 깔아요. */
const SCIP_GO_VERSION = '0.2.10';

export const SCIP_GO_INSTALL = `go install github.com/scip-code/scip-go/cmd/scip-go@v${SCIP_GO_VERSION}`;

/**
 * go 명령이 네트워크를 쓰지 않고(모듈 프록시, 직접 받기, 체크섬 서버, 도구체인 자동 받기를 모두 끔) go.mod·go.sum을
 * 고치지 않게 해요. 사용자의 GOFLAGS 뒤에 -mod를 붙여 이겨요. vendor 폴더가 있으면 그것을 읽어요(받을 것이 없어요).
 * goWork는 이 모듈을 쓰는 go.work예요. 없으면 꺼요: 모듈을 담지 않은 go.work가 켜져 있으면 go 명령이 그 모듈의 패키지를
 * 하나도 찾지 못해요. workspace의 vendor 폴더는 go.work 옆에 있어요.
 */
const offlineEnv = (moduleRoot: string, goWork: string | null): Record<string, string> => ({
  GOPROXY: 'off',
  GONOPROXY: 'none',
  GOVCS: '*:off',
  GOSUMDB: 'off',
  GOTOOLCHAIN: 'local',
  GOWORK: goWork ?? 'off',
  GOFLAGS: `${process.env.GOFLAGS ?? ''} -mod=${existsSync(join(goWork ? dirname(goWork) : moduleRoot, 'vendor', 'modules.txt')) ? 'vendor' : 'readonly'}`.trim(),
});

/** 모듈 폴더에서 저장소 뿌리까지 올라가며 처음 만나는 go.work가 이 모듈을 use하면 그 경로, 아니면 null. */
function goWorkOf(repoRoot: string, moduleRoot: string): string | null {
  for (let dir = moduleRoot; !relative(repoRoot, dir).startsWith('..'); dir = dirname(dir)) {
    const path = join(dir, 'go.work');
    if (existsSync(path)) {
      const work = JSON.parse(runOrThrow('go', ['work', 'edit', '-json', path], dir, { GOTOOLCHAIN: 'local' }));
      return (work.Use ?? []).some((u: { DiskPath: string }) => resolve(dir, u.DiskPath) === moduleRoot) ? path : null;
    }
    if (dir === dirname(dir)) break;
  }
  return null;
}

/**
 * go 명령은 -mod=readonly여도 workspace의 go.work.sum에 체크섬을 적어 넣어요. 색인이 저장소를 바꾸지 않게
 * 돌리기 전 내용을 기억해 두고 되돌리는 함수를 돌려줘요.
 */
function keepWorkSum(goWork: string): () => void {
  const path = `${goWork}.sum`;
  const before = existsSync(path) ? readFileSync(path) : null;
  return () => {
    if (before === null) rmSync(path, { force: true });
    else if (!existsSync(path) || !readFileSync(path).equals(before)) writeFileSync(path, before);
  };
}

/** 의존성이 없어서 패키지를 읽지 못할 때 go list가 내는 말. */
const MISSING_DEPENDENCY = /module lookup disabled|missing go\.sum entry|import lookup disabled|replaced but not required|replacement directory .* does not exist/;

/**
 * 모듈 하나를 오프라인 `go list`로 확인해요.
 * missing: 받아 두지 않은 의존성 때문에 읽지 못한 패키지의 오류(go list의 말, 여러 줄이면 한 줄로 이어요).
 * uses: 이 모듈이 (거쳐서라도) 가져다 쓰는 저장소 안 모듈의 폴더.
 */
function checkModule(moduleRoot: string, env: Record<string, string>, modules: NamedGoModule[]): { missing: string[]; uses: Set<string> } {
  // 패키지마다 `@pkg <import 경로>`로 시작하고, 오류가 있으면 `@err` 뒤에 go의 말(여러 줄일 수 있어요)이 와요.
  // Windows의 셸을 거치므로 틀에 줄바꿈과 큰따옴표를 넣지 않아요.
  const format = '@pkg {{.ImportPath}}{{if .Error}} @err {{.Error.Err}}{{end}}';
  let out: string;
  try {
    out = runOrThrow('go', ['list', '-e', '-deps', '-test', '-f', format, './...'], moduleRoot, env);
  } catch (e) {
    // -e여도 모듈 그래프를 읽지 못하면 go list가 통째로 실패해요.
    const message = e instanceof Error ? e.message : String(e);
    if (!MISSING_DEPENDENCY.test(message)) throw e;
    return { missing: [message.replace(/\n\t/g, ' ').split('\n').find((line) => MISSING_DEPENDENCY.test(line))!], uses: new Set() };
  }
  const uses = new Set<string>();
  const errors: string[] = [];
  for (const entry of out.split(/^@pkg /m).slice(1)) {
    const [head, error] = entry.split(' @err ');
    const module = moduleOfSpec(head!.trim().split(' ')[0]!, modules);
    if (module) uses.add(module.dir);
    if (error !== undefined) errors.push(error.trim().replace(/\s*\n\s*/g, ' '));
  }
  const missing = errors.filter((error) => {
    if (!MISSING_DEPENDENCY.test(error)) return false;
    // 저장소 안 모듈에 없는 패키지(아직 만들지 않은 생성 코드 등)는 받아 올 의존성이 아니에요.
    const spec = /cannot find module providing package (\S+?):/.exec(error)?.[1];
    return spec === undefined || packageDirOf(spec, modules) === null;
  });
  return { missing, uses };
}

/**
 * 정밀로 색인할 수 없는 모듈의 폴더와 그 까닭. 의존성이 없는 모듈을 가져다 쓰는 모듈도 넣어요:
 * 그 모듈의 심볼을 정밀로 색인하지 않으면, 정밀 층의 사용처가 가리킬 정의가 없어 사라져요.
 */
function unreadyModules(checked: { dir: string; missing: string[]; uses: Set<string> }[]): Map<string, string> {
  const unready = new Map(checked.filter((m) => m.missing.length > 0).map((m) => [m.dir, m.missing[0]!]));
  for (let size = -1; size !== unready.size; ) {
    size = unready.size;
    for (const m of checked) {
      const broken = [...m.uses].find((dir) => unready.has(dir));
      if (broken !== undefined && !unready.has(m.dir)) unready.set(m.dir, `의존성이 없는 모듈 ${broken || '.'}을(를) 가져다 써요`);
    }
  }
  return unready;
}

/**
 * 저장소 안 모듈의 심볼은 버전을 0으로 맞춰요. 다른 모듈에서 가져다 쓰면 go.mod의 버전(go.work면 '.')이 적혀,
 * 정의의 열쇠(--module-version 0)와 어긋나요.
 */
function pinRepoModules(symbol: string, modules: ReadonlySet<string>): string {
  return symbol.replace(/^(scip-go gomod (\S+) )\S+ /, (whole, _head, module) => (modules.has(module) ? `scip-go gomod ${module} 0 ` : whole));
}

/** 색인기가 저장소 밖(빌드 캐시 등)의 문서를 낼 수 있어서 모듈 폴더 안의 것만 넣어요. */
const insideModule = (path: string) => !isAbsolute(path) && !/^[A-Za-z]:/.test(path) && !posix.normalize(path).startsWith('..');

/** Go 모듈과 Go 파일이 다 있는 저장소의 모듈들. */
function modulesOf(repo: RepoInfo) {
  const files = [...listRepoFiles(repo)];
  if (!files.some((f) => ownsGo(f) && !isExcludedGo(f, ''))) return [];
  return goModules(files);
}

export const goAdapter: LanguageAdapter = {
  name: 'scip-go',
  language: 'go',
  install: SCIP_GO_INSTALL,

  applies: (repo) => modulesOf(repo).length > 0,

  // scip-go는 표준 라이브러리의 패키지를 모두 Go 저장소 이름으로 적어요.
  isStandardLibrary: (pkg) => pkg === 'github.com/golang/go/src',

  // 모듈 캐시는 저장소 밖에 있어서 작업 트리에서 빌려 올 것이 없어요.
  toolState: () => [],

  async index(repo, workDir) {
    if (!run('scip-go', ['--version']).ok) throw new IndexerMissing(`scip-go를 찾지 못했어요.`, SCIP_GO_INSTALL);
    const files = listRepoFiles(repo);
    const readText = repoView(repo, files).read;
    const named = namedGoModules(files, readText);
    const names = new Set(named.map((m) => m.path));
    const modules = modulesOf(repo).map(({ dir }) => {
      const root = resolve(repo.root, dir);
      return { dir, root, goWork: goWorkOf(resolve(repo.root), root) };
    });
    const restore = [...new Set(modules.flatMap((m) => m.goWork ?? []))].map(keepWorkSum);
    const raw = emptyFacts();
    let unready: Map<string, string>;
    let indexed = 0;
    try {
      unready = unreadyModules(modules.map(({ dir, root, goWork }) => ({ dir, ...checkModule(root, offlineEnv(root, goWork), named) })));
      for (const [i, { dir, root, goWork }] of modules.entries()) {
        if (unready.has(dir)) continue;
        indexed++;
        const out = join(workDir, `go-${i}.scip`);
        // 모듈 버전은 고정해요. 주지 않으면 git 커밋이 들어가 커밋마다 심볼 열쇠가 바뀌어요.
        runOrThrow('scip-go', ['index', '--module-version', '0', '--quiet', '--output', out], root, offlineEnv(root, goWork));
        appendFacts(
          raw,
          scipToFacts(out, {
            source: this.name,
            language: this.language,
            pathPrefix: dir,
            // Windows에서 문서 경로가 '\'로 나와요. Go의 심볼 문자열에는 '\'가 없어요.
            normalize: (s) => pinRepoModules(s.replaceAll('\\', '/'), names),
            namespacesAreFiles: false,
            includeDocument: insideModule,
          }),
        );
      }
    } finally {
      for (const r of restore) r();
    }
    const facts = await refineGoFacts(raw, { readText, modules: named });
    if (unready.size > 0) {
      throw new SetupNeeded(
        '받아 두지 않은 Go 의존성이 있어요. 아래 폴더에서 `go mod download`를 돌린 뒤 다시 색인해요(go.mod에 없는 의존성이면 `go mod tidy`). 도구가 대신 받지 않아요.\n' +
          [...unready].map(([dir, why]) => `${dir || '.'}: ${why}`).join('\n'),
        indexed > 0 ? facts : null,
      );
    }
    return facts;
  },
};
