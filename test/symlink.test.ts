// 링크를 거친 경로: macOS의 임시 폴더(/var → /private/var)처럼 같은 저장소를 두 경로로 부를 수 있어요.
// 어느 경로로 색인하고 물어도 같은 색인과 같은 답이어야 해요.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { indexFixture, runCliRaw, startMcp, type IndexedFixture } from './harness.ts';

describe('링크를 거친 저장소 경로', () => {
  let home: string;
  let fx: IndexedFixture;
  let real: string;
  let link: string;
  before(() => {
    home = mkdtempSync(join(tmpdir(), 'code-atlas-home-'));
    // 사본은 home 밖(--db)에 색인해요. home에는 아래의 링크 경로 색인만 있어요.
    fx = indexFixture('ts_sample');
    real = realpathSync(fx.repo);
    link = join(home, 'ts_sample');
    // Windows에서는 관리자 권한이 필요 없는 junction, 다른 OS에서는 보통의 심볼릭 링크가 돼요.
    symlinkSync(real, link, 'junction');
    const r = runCliRaw(['index', link], { CODE_ATLAS_HOME: home });
    assert.equal(r.status, 0, r.stderr);
  });
  after(() => {
    if (link) rmSync(link, { force: true, recursive: false });
    fx?.dispose();
    if (home) rmSync(home, { recursive: true, force: true });
  });

  function ask(repo: string): any {
    const r = runCliRaw(['context', 'withTax', '--repo', repo], { CODE_ATLAS_HOME: home });
    assert.equal(r.status, 0, r.stderr);
    const { index, ...body } = JSON.parse(r.stdout);
    return body;
  }

  it('링크 경로로 색인하면 실제 경로로 물어도 같은 답이 나온다', () => {
    const body = ask(real);
    assert.equal(body.status, 'found');
    assert.deepEqual(ask(link), body);
  });

  it('링크 경로로 색인해도 심볼 열쇠와 사용처는 실제 경로의 색인과 같다', () => {
    const { ask: askFresh } = fx.indexFresh();
    const { index, ...direct } = askFresh('context', 'withTax');
    assert.deepEqual(ask(link), direct);
  });

  it('링크 폴더에서 띄운 MCP 서버는 repo 없이 물어도 그 색인을 찾는다', async () => {
    const mcp = await startMcp({ cwd: link, env: { CODE_ATLAS_HOME: home } });
    try {
      assert.equal((await mcp.call('context', { query: 'withTax' })).status, 'found');
    } finally {
      await mcp.close();
    }
  });
});
