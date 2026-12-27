// Go 정밀 색인(scip-go): 언어 적합성 묶음(conformance.test.ts) 밖의 약속.
// - 같은 이름의 메서드는 수신자 타입에 맞는 사용처만 나와요.
// - 색인은 go.mod, go.sum을 비롯한 저장소를 바꾸지 않아요.
// - 줄과 열의 열은 다른 언어처럼 UTF-16 단위예요(Go의 색인기는 바이트로 세요).
// - scip-go가 없으면 설치 명령을 알려 주고, Go 파일은 추정 층으로 색인해요.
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

  it('설치 명령을 알려 주고, Go 파일은 추정 층으로 색인해요', () => {
    const s = fx.firstSummary;
    assert.deepEqual(
      s.fallbacks.map((f: any) => [f.language, f.indexer, f.reason, f.inferredBy]),
      [['go', 'scip-go', 'missing', 'tree-sitter-go']],
    );
    assert.match(s.fallbacks[0].install, /go install .*scip-go@v0\.2\.10/);
    assert.match(fx.firstLog, /go install .*scip-go@v0\.2\.10/);
    assert.deepEqual(s.adapters, ['tree-sitter-go']);
    assert.deepEqual(s.skippedFiles, { total: 0, byExtension: {} });
    const uses = fx.ask('context', 'WithTax').uses.items;
    assert.deepEqual([...new Set(uses.map((u: any) => u.confidence))], ['inferred']);
  });
});

describe('scip-go가 덮지 못한 Go 파일(빌드 태그)', () => {
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('go_sample', {
      extraFiles: {
        // 어느 OS에서도 빌드되지 않는 태그라 scip-go는 읽지 않아요. 같은 패키지의 이름은 import 없이 써요.
        'shop/tagged.go': '//go:build atlas_never\n\npackage shop\n\nfunc Tagged() int {\n\tcart := NewCart()\n\tcart.Add(ShippingFee)\n\treturn WithTax(DiscountPercent)\n}\n',
        // 다른 패키지에서는 import의 별칭으로 써요.
        'tools/tagged/tagged.go': '//go:build atlas_never\n\npackage main\n\nimport s "example.com/go_sample/shop"\n\nfunc main() { s.WithTax(1) }\n',
      },
    });
  });
  after(() => fx?.dispose());

  it('추정 층이 메우고 정밀 사실은 덮어쓰지 않아요', () => {
    assert.deepEqual(fx.firstSummary.adapters, ['scip-go', 'tree-sitter-go']);
    assert.deepEqual(fx.firstSummary.fallbacks, []);
    assert.deepEqual(fx.firstSummary.skippedFiles, { total: 0, byExtension: {} });

    const answer = fx.ask('context', 'WithTax');
    assert.deepEqual([answer.symbol.confidence, answer.symbol.source], ['precise', 'scip-go']);
    const guessed = answer.uses.items.filter((u: any) => u.confidence === 'inferred');
    assert.deepEqual(places({ uses: { items: guessed } }), [
      ['shop/tagged.go', 8, 9, 'call', 'Tagged'],
      ['tools/tagged/tagged.go', 7, 17, 'call', 'main'],
    ]);
    assert.deepEqual([...new Set(guessed.map((u: any) => u.source))], ['tree-sitter-go']);
    // 정밀 색인이 덮은 파일의 사용처는 그대로예요(예제만 색인했을 때의 4곳).
    assert.equal(answer.uses.items.filter((u: any) => u.source === 'scip-go').length, 4);

    const tagged = fx.ask('context', 'Tagged').symbol;
    assert.deepEqual([tagged.confidence, tagged.source], ['inferred', 'tree-sitter-go']);
  });
});
