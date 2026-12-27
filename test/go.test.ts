// Go 정밀 색인(scip-go): 언어 적합성 묶음(conformance.test.ts) 밖의 약속.
// - 같은 이름의 메서드는 수신자 타입에 맞는 사용처만 나와요.
// - 색인은 go.mod, go.sum을 비롯한 저장소를 바꾸지 않아요.
// - 줄과 열의 열은 다른 언어처럼 UTF-16 단위예요(Go의 색인기는 바이트로 세요).
// - scip-go가 없으면 설치 명령을 알려 주고, Go 파일은 빠진 파일로 세요.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { indexFixture, type IndexedFixture } from './harness.ts';

const places = (answer: any) => answer.uses.items.map((u: any) => [u.path, u.line, u.column, u.kind, u.in]);

describe('Go 정밀 색인(go_sample)', () => {
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('go_sample', {
      extraFiles: {
        // 같은 이름의 메서드(Cart.Add, Wishlist.Add) 가운데 Wishlist의 것만 부르는 곳.
        // 둘째 줄은 이름 앞에 한글 글자열이 있어요(한 글자가 UTF-8로 3바이트, UTF-16으로 1단위).
        'shop/wish.go': 'package shop\n\nfunc fill(w *Wishlist) {\n\t_ = "담기"; w.Add(1)\n}\n',
      },
    });
  });
  after(() => fx?.dispose());

  it('scip-go로 정밀 색인되고 파일의 언어는 go예요', () => {
    const s = fx.firstSummary;
    assert.deepEqual(s.adapters, ['scip-go']);
    assert.deepEqual(s.fallbacks, []);
    assert.deepEqual(Object.keys(s.languages), ['go']);
    assert.deepEqual(s.skippedFiles, { total: 0, byExtension: {} });
  });

  it('같은 이름의 메서드는 수신자 타입에 맞는 사용처만 나와요(열은 UTF-16 단위)', () => {
    assert.deepEqual(places(fx.ask('context', 'Wishlist.Add')), [['shop/wish.go', 4, 14, 'call', 'fill']]);
    const cart = places(fx.ask('context', 'Cart.Add')).map((p: any[]) => p[0]);
    assert.deepEqual(cart, ['cmd/shop/main.go', 'cmd/shop/main.go']);
  });

  it('색인은 go.mod를 비롯한 저장소를 바꾸지 않아요', () => {
    assert.equal(fx.gitStatus(), '');
    assert.equal(fx.git('ls-files', '--others').split('\n').filter((p) => /go\.(mod|sum|work)/.test(p)).join(), '');
  });
});

describe('Go 색인기가 모듈 파일을 고쳐야 하는 저장소', () => {
  let fx: IndexedFixture;
  before(() => {
    // go.mod에 require가 빠진 지역 모듈을 가져와요. -mod=mod면 go 명령이 go.mod에 require를 써 넣어요.
    fx = indexFixture('go_sample', {
      env: { GOFLAGS: '-mod=mod' },
      extraFiles: {
        'go.mod': 'module example.com/go_sample\n\ngo 1.22\n\nreplace example.com/dep => ./dep\n',
        'dep/go.mod': 'module example.com/dep\n\ngo 1.22\n',
        'dep/dep.go': 'package dep\n\nfunc Dep() {}\n',
        'shop/dep.go': 'package shop\n\nimport "example.com/dep"\n\nfunc useDep() { dep.Dep() }\n',
      },
    });
  });
  after(() => fx?.dispose());

  it('사용자의 GOFLAGS와 상관없이 go.mod를 고치지 않아요', () => {
    assert.equal(fx.gitStatus(), '');
  });
});

describe('scip-go가 없을 때', () => {
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('go_sample', { env: { CODE_ATLAS_DISABLE_INDEXERS: 'scip-go' } });
  });
  after(() => fx?.dispose());

  it('설치 명령을 알려 주고, 색인하지 못한 Go 파일은 빠진 파일로 세요', () => {
    const s = fx.firstSummary;
    assert.deepEqual(
      s.fallbacks.map((f: any) => [f.language, f.indexer, f.reason, f.inferredBy]),
      [['go', 'scip-go', 'missing', null]],
    );
    assert.match(s.fallbacks[0].install, /go install .*scip-go@v0\.2\.10/);
    assert.match(fx.firstLog, /go install .*scip-go@v0\.2\.10/);
    // 생성된 코드, vendor/, git이 무시하는 파일은 일부러 빼는 것이라 세지 않아요.
    assert.deepEqual(s.skippedFiles, { total: 6, byExtension: { '.go': 6 } });
  });
});
