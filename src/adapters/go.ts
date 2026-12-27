// Go 정밀 어댑터: 저장소의 go.mod가 있는 폴더마다 scip-go를 돌리고 SCIP 색인을 사실로 옮겨요.
//
// scip-go는 code-atlas에 묶지 않고 사용자가 설치해요. 저장소의 빌드를 읽지만 네트워크를 쓰지 않고 모듈 파일을 고치지
// 않게(ADR-0002) go 명령의 환경 변수를 정해요.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, posix, resolve } from 'node:path';
import { appendFacts, emptyFacts, IndexerMissing, type LanguageAdapter, type RepoInfo } from '../facts.ts';
import { listRepoFiles } from '../inferred/layer.ts';
import { run, runOrThrow } from '../run.ts';
import { scipToFacts } from '../scip/to-facts.ts';
import { goModules, isExcludedGo, modulePathOf, ownsGo } from './go-conventions.ts';
import { refineGoFacts } from './go-refine.ts';

/** 시험한 scip-go 버전. README와 CI도 이 버전을 깔아요. */
const SCIP_GO_VERSION = '0.2.10';

export const SCIP_GO_INSTALL = `go install github.com/scip-code/scip-go/cmd/scip-go@v${SCIP_GO_VERSION}`;

/**
 * go 명령이 네트워크를 쓰지 않고(모듈 프록시, 직접 받기, 체크섬 서버, 도구체인 자동 받기를 모두 끔) go.mod·go.sum을
 * 고치지 않게 해요. 사용자의 GOFLAGS 뒤에 -mod를 붙여 이겨요. vendor 폴더가 있는 모듈은 그것을 읽어요(받을 것이 없어요).
 */
const offlineEnv = (moduleRoot: string): Record<string, string> => ({
  GOPROXY: 'off',
  GONOPROXY: 'none',
  GOVCS: '*:off',
  GOSUMDB: 'off',
  GOTOOLCHAIN: 'local',
  GOFLAGS: `${process.env.GOFLAGS ?? ''} -mod=${existsSync(join(moduleRoot, 'vendor', 'modules.txt')) ? 'vendor' : 'readonly'}`.trim(),
});

/** 색인기가 저장소 밖(빌드 캐시 등)의 문서를 낼 수 있어서 모듈 폴더 안의 것만 넣어요. */
const insideModule = (path: string) => !isAbsolute(path) && !/^[A-Za-z]:/.test(path) && !posix.normalize(path).startsWith('..');

function readSource(root: string, path: string): string | null {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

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
    const readText = (path: string) => readSource(repo.root, path);
    const modules = modulesOf(repo);
    const raw = emptyFacts();
    for (const [i, { dir }] of modules.entries()) {
      const root = resolve(repo.root, dir);
      const out = join(workDir, `go-${i}.scip`);
      // 모듈 버전은 고정해요. 주지 않으면 git 커밋이 들어가 커밋마다 심볼 열쇠가 바뀌어요.
      runOrThrow('scip-go', ['index', '--module-version', '0', '--quiet', '--output', out], root, offlineEnv(root));
      appendFacts(
        raw,
        scipToFacts(out, {
          source: this.name,
          language: this.language,
          pathPrefix: dir,
          // Windows에서 문서 경로가 '\'로 나와요. Go의 심볼 문자열에는 '\'가 없어요.
          normalize: (s) => s.replaceAll('\\', '/'),
          namespacesAreFiles: false,
          includeDocument: insideModule,
        }),
      );
    }
    const named = modules.flatMap(({ dir }) => {
      const path = modulePathOf(readText(dir ? `${dir}/go.mod` : 'go.mod') ?? '');
      return path ? [{ path, dir }] : [];
    });
    return refineGoFacts(raw, { readText, modules: named });
  },
};
