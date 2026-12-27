// 빠진 파일 알림: 지원하지 않는 언어의 코드 파일이 색인 요약과 모든 답의 index.skippedFiles에 나와요.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { expected, indexFixture, runCliRaw, startMcp, type IndexedFixture } from './harness.ts';

const NONE = { total: 0, byExtension: {} };

describe('빠진 파일 알림', () => {
  const skipped = expected('skipped_sample', 'skipped-files.json');
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('skipped_sample', {
      // 예제 폴더에 둘 수 없는 것(이 저장소의 git이 무시해요)은 사본에 더해요.
      extraFiles: { 'out/Built.java': 'class Built {}\n', 'web/node_modules/dep/Dep.java': 'class Dep {}\n' },
    });
  });
  after(() => fx?.dispose());

  it('색인 요약에 빠진 파일의 전체 개수와 확장자별 개수가 나온다(문서·설정·데이터·마크업, 생성된 코드, git이 무시하는 파일, 남의 코드 폴더는 빼고)', () => {
    assert.deepEqual(fx.firstSummary.skippedFiles, skipped);
  });

  it('명령줄의 모든 답에 index.skippedFiles가 같은 모양으로 나온다', () => {
    const questions = [
      ['context', 'total'],
      ['context', 'noSuchName'],
      ['impact', 'total'],
      ['check'],
      ['search', 'total'],
      ['trace', 'main.py', '--to', 'shop/cart.py', '--follow', 'all'],
      ['clusters'],
      ['flows'],
      ['rename', 'total', '--to', 'sum_all'],
      ['detect_changes'],
      ['detect_changes', '--base', 'HEAD', '--head', 'HEAD'],
    ];
    for (const q of questions) assert.deepEqual(fx.ask(...q).index.skippedFiles, skipped, q.join(' '));
  });

  it('map의 출력과 HTML 자료에도 같은 모양으로 나온다', () => {
    const work = mkdtempSync(join(tmpdir(), 'code-atlas-map-'));
    try {
      const out = join(work, 'map.html');
      const r = runCliRaw(['map', '--repo', fx.repo, '--db', join(work, 'atlas.db'), '--out', out]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).skippedFiles, skipped);
      const data = /id="code-map-data">([\s\S]*?)<\/script>/.exec(readFileSync(out, 'utf8'))![1]!;
      assert.deepEqual(JSON.parse(data).skippedFiles, skipped);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('MCP의 답도 명령줄과 같다', async () => {
    const home = mkdtempSync(join(tmpdir(), 'code-atlas-home-'));
    const mcp = await startMcp({ cwd: fx.repo, env: { CODE_ATLAS_HOME: home } });
    try {
      assert.equal(runCliRaw(['index', fx.repo], { CODE_ATLAS_HOME: home }).status, 0);
      const answer = await mcp.call('context', { query: 'total' });
      assert.deepEqual(answer.index.skippedFiles, skipped);
    } finally {
      await mcp.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('빠진 파일이 없으면 전체 0으로 나온다', () => {
    const clean = indexFixture('python_sample');
    try {
      assert.deepEqual(clean.firstSummary.skippedFiles, NONE);
      assert.deepEqual(clean.ask('context', 'noSuchName').index.skippedFiles, NONE);
    } finally {
      clean.dispose();
    }
  });

  it('지원 언어 파일이 하나도 없으면 확장자별 개수를 함께 알리는 오류를 낸다', () => {
    const repo = mkdtempSync(join(tmpdir(), 'code-atlas-unsupported-'));
    try {
      mkdirSync(join(repo, 'src'));
      writeFileSync(join(repo, 'src', 'A.java'), 'class A {}\n');
      writeFileSync(join(repo, 'src', 'B.java'), 'class B {}\n');
      writeFileSync(join(repo, 'build.kts'), 'val a = 1\n');
      writeFileSync(join(repo, 'README.md'), '# a\n');
      const r = runCliRaw(['index', repo, '--db', join(repo, 'atlas.db')]);
      assert.equal(r.status, 1);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /색인할 언어를 찾지 못했어요/);
      assert.match(r.stderr, /빠진 파일 3개.*\.java 2.*\.kts 1/);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
