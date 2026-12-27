// 실제 저장소 모양의 Go: 모듈 여러 개(go.work에 든 것과 아닌 것), 다른 언어와 섞임, 받아 두지 않은 의존성.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';
import { expected, fixtureDir, indexFixture, type IndexedFixture } from './harness.ts';

const uses = (answer: any) => answer.uses.items.map((u: any) => [u.path, u.line, u.column, u.kind, u.in ?? null, u.confidence, u.source]);

describe('Go 모듈이 여러 개이고 다른 언어가 섞인 저장소(go_multi_sample)', () => {
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('go_multi_sample');
  });
  after(() => fx?.dispose());

  it('한 번에 모두 정밀 색인해요', () => {
    const s = fx.firstSummary;
    assert.deepEqual([...s.adapters].sort(), ['scip-go', 'scip-python', 'scip-typescript']);
    assert.deepEqual(s.fallbacks, []);
    assert.deepEqual(s.skippedFiles, { total: 0, byExtension: {} });
  });

  for (const [name, answer] of Object.entries(expected('go_multi_sample', 'uses.json'))) {
    it(`${name}의 사용처가 모듈을 넘어 나와요`, () => {
      assert.deepEqual(uses(fx.ask('context', name)), answer);
    });
  }

  it('색인은 go.work와 go.mod를 비롯한 저장소를 바꾸지 않아요', () => {
    assert.equal(fx.gitStatus(), '');
  });
});

/** 압축 없는 zip. Go 모듈 프록시가 주는 꼴이에요. */
function zip(entries: [string, string][]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const data = Buffer.from(text);
    const file = Buffer.from(name);
    const sizes = (header: Buffer, at: number) => {
      header.writeUInt32LE(crc32(data), at);
      header.writeUInt32LE(data.length, at + 4);
      header.writeUInt32LE(data.length, at + 8);
      header.writeUInt16LE(file.length, at + 12);
    };
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    sizes(local, 14);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 6);
    sizes(entry, 16);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, file, data);
    central.push(entry, file);
    offset += 30 + file.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const DEP = 'example.org/dep';
const DEP_MOD = `module ${DEP}\n\ngo 1.22\n`;
/** 저장소 밖 의존성을 쓰는 모듈 하나. */
const USES_DEP = {
  'go.mod': `module example.com/go_sample\n\ngo 1.22\n\nrequire ${DEP} v1.0.0\n`,
  'shop/dep.go': `package shop\n\nimport "${DEP}"\n\nfunc useDep() { dep.Do() }\n`,
};

/**
 * 빈 모듈 캐시를 만들고, 받아 두라면 파일 프록시에서 의존성을 받아요(개발자의 `go mod download`).
 * go.sum의 내용도 돌려줘요.
 */
function moduleCache(download: boolean) {
  const work = mkdtempSync(join(tmpdir(), 'code-atlas-gomod-'));
  const cache = join(work, 'cache');
  const env = { GOMODCACHE: cache, GOFLAGS: '-modcacherw' };
  let sum = '';
  if (download) {
    const at = join(work, 'proxy', DEP, '@v');
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, 'v1.0.0.info'), '{"Version":"v1.0.0"}');
    writeFileSync(join(at, 'v1.0.0.mod'), DEP_MOD);
    writeFileSync(join(at, 'v1.0.0.zip'), zip([[`${DEP}@v1.0.0/go.mod`, DEP_MOD], [`${DEP}@v1.0.0/dep.go`, 'package dep\n\nfunc Do() {}\n']]));
    const project = join(work, 'project');
    mkdirSync(project);
    writeFileSync(join(project, 'go.mod'), USES_DEP['go.mod']);
    execFileSync('go', ['mod', 'download', 'all'], {
      cwd: project,
      env: { ...process.env, ...env, GOPROXY: pathToFileURL(join(work, 'proxy')).href, GOSUMDB: 'off', GOWORK: 'off' },
    });
    sum = readFileSync(join(project, 'go.sum'), 'utf8');
  }
  return { env, sum, cache, dispose: () => rmSync(work, { recursive: true, force: true }) };
}

describe('Go 의존성을 받아 두지 않은 저장소', () => {
  let cache: ReturnType<typeof moduleCache>;
  let fx: IndexedFixture;
  before(() => {
    cache = moduleCache(false);
    fx = indexFixture('go_sample', {
      env: cache.env,
      extraFiles: {
        ...USES_DEP,
        'go.sum': `${DEP} v1.0.0 h1:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n${DEP} v1.0.0/go.mod h1:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n`,
      },
    });
  });
  after(() => {
    fx?.dispose();
    cache?.dispose();
  });

  it('go mod download를 안내하고 추정 층으로 색인해요', () => {
    const s = fx.firstSummary;
    assert.deepEqual(s.adapters, ['tree-sitter-go']);
    assert.deepEqual(s.fallbacks.map((f: any) => [f.language, f.indexer, f.reason, f.inferredBy]), [['go', 'scip-go', 'failed', 'tree-sitter-go']]);
    assert.match(s.fallbacks[0].error, /go mod download/);
    assert.match(fx.firstLog, /go mod download/);
  });

  it('go가 알려 주는 할 일까지 온전히 적고, scip-go 설치 명령은 덧붙이지 않아요', () => {
    assert.doesNotMatch(fx.firstSummary.fallbacks[0].error, /to add:\s*$/m);
    assert.doesNotMatch(fx.firstLog, /go install/);
  });

  it('도구가 대신 받지 않고 저장소도 바꾸지 않아요', () => {
    assert.equal(existsSync(join(cache.cache, DEP.split('/')[0]!)), false);
    assert.equal(fx.gitStatus(), '');
  });
});

/** 모듈 하나에 받아 두지 않은 의존성을 쓰는 패키지를 더해요. */
const missingIn = (module: string) => ({
  [`${module}/go.mod`]: `${readFileSync(join(fixtureDir, 'go_multi_sample', module, 'go.mod'), 'utf8')}\nrequire ${DEP} v1.0.0\n`,
  [`${module}/extra/dep.go`]: `package extra\n\nimport "${DEP}"\n\nfunc useDep() { dep.Do() }\n`,
});
const taxUses = (fx: IndexedFixture) => fx.ask('context', 'Tax').uses.items.map((u: any) => [u.path, u.confidence, u.source]).sort();
const TAX_CALLERS = ['app/main.go', 'lib/money/money_test.go', 'tools/report/report.go'];

// tools는 go.work 밖이고, app은 go.work 안이에요.
for (const [broken, caller] of [['tools', 'tools/report/report.go'], ['app', 'app/main.go']] as const) {
  describe(`Go 모듈 하나(${broken})만 의존성이 없는 저장소`, () => {
    let cache: ReturnType<typeof moduleCache>;
    let fx: IndexedFixture;
    before(() => {
      cache = moduleCache(false);
      fx = indexFixture('go_multi_sample', { env: cache.env, extraFiles: missingIn(broken) });
    });
    after(() => {
      fx?.dispose();
      cache?.dispose();
    });

    it('멀쩡한 모듈은 정밀로 두고 그 모듈만 추정 층으로 색인하며 go mod download를 안내해요', () => {
      const s = fx.firstSummary;
      assert.ok(s.adapters.includes('scip-go') && s.adapters.includes('tree-sitter-go'), s.adapters.join());
      assert.deepEqual(s.fallbacks.map((f: any) => [f.language, f.reason]), [['go', 'failed']]);
      assert.match(s.fallbacks[0].error, new RegExp(`go mod download[\\s\\S]*\\n${broken}: `));
      assert.match(fx.firstLog, /go mod download/);
      assert.deepEqual(
        taxUses(fx),
        TAX_CALLERS.map((path) => (path === caller ? [path, 'inferred', 'tree-sitter-go'] : [path, 'precise', 'scip-go'])),
      );
      assert.equal(fx.gitStatus(), '');
    });
  });
}

describe('의존성이 없는 모듈을 다른 모듈이 가져다 쓰는 저장소', () => {
  let cache: ReturnType<typeof moduleCache>;
  let fx: IndexedFixture;
  before(() => {
    cache = moduleCache(false);
    fx = indexFixture('go_multi_sample', { env: cache.env, extraFiles: missingIn('lib') });
  });
  after(() => {
    fx?.dispose();
    cache?.dispose();
  });

  it('가져다 쓰는 모듈도 추정 층으로 색인해서 모듈 사이의 사용처를 잃지 않아요', () => {
    assert.deepEqual(taxUses(fx), TAX_CALLERS.map((path) => [path, 'inferred', 'tree-sitter-go']));
  });
});

describe('Go 의존성을 받아 둔 저장소', () => {
  let cache: ReturnType<typeof moduleCache>;
  let fx: IndexedFixture;
  before(() => {
    cache = moduleCache(true);
    fx = indexFixture('go_sample', { env: cache.env, extraFiles: { ...USES_DEP, 'go.sum': cache.sum } });
  });
  after(() => {
    fx?.dispose();
    cache?.dispose();
  });

  it('정밀 색인해요', () => {
    assert.deepEqual(fx.firstSummary.adapters, ['scip-go']);
    assert.deepEqual(fx.firstSummary.fallbacks, []);
    assert.equal(fx.gitStatus(), '');
  });
});

describe('go 명령이 go.work.sum을 적는 workspace', () => {
  let cache: ReturnType<typeof moduleCache>;
  let fx: IndexedFixture;
  before(() => {
    cache = moduleCache(true);
    // go.sum이 없어도 모듈 캐시에 있으면, workspace의 go 명령은 go.work.sum에 체크섬을 적어 넣어요.
    fx = indexFixture('go_sample', { env: cache.env, extraFiles: { ...USES_DEP, 'go.work': 'go 1.22\n\nuse .\n' } });
  });
  after(() => {
    fx?.dispose();
    cache?.dispose();
  });

  it('색인은 go.work.sum을 남기지 않아요', () => {
    assert.deepEqual(fx.firstSummary.adapters, ['scip-go']);
    assert.equal(fx.gitStatus(), '');
  });
});
