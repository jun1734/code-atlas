// context 밖의 질의를 Go로 물어요(go_sample).
// - 예제만 색인한 답은 정답(test/expected/go_sample/queries/)과 같아요.
// - check와 rename은 Go의 관례(대소문자 공개, 암묵 구현, embedding, 진입점)를 따라요.
import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import { expected, indexFixture, type IndexedFixture } from './harness.ts';

/** 봉투(index)는 임시 폴더와 시각이 들어가 비교에서 빼요. */
const body = ({ index: _, ...rest }: any) => rest;

const QUERIES: Record<string, string[]> = {
  impact: ['impact', 'WithTax'],
  check: ['check'],
  search: ['search', 'Total'],
  trace: ['trace', 'cmd/shop/main.go', '--to', 'WithTax'],
  clusters: ['clusters'],
  flows: ['flows'],
  rename: ['rename', 'Cart.Total', '--to', 'Sum'],
  'rename-interface': ['rename', 'Totaled', '--to', 'Summed'],
};

describe('go_sample의 질의 답', () => {
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('go_sample');
  });
  afterEach(() => fx.restore());
  after(() => fx?.dispose());

  for (const [name, args] of Object.entries(QUERIES)) {
    it(`${args.join(' ')}`, () => {
      assert.deepEqual(body(fx.ask(...args)), expected('go_sample', `queries/${name}.json`));
    });
  }

  it('detect_changes: 고친 함수와 그 영향', () => {
    fx.write('shop/pricing.go', fx.read('shop/pricing.go').replace('price/10', 'price/5'));
    const answer = fx.ask('detect_changes');
    const want = expected('go_sample', 'queries/detect_changes.json');
    assert.deepEqual(
      { changes: answer.changes, affected: answer.affected, modules: answer.modules, tests: answer.tests, structure: answer.structure, summary: answer.summary },
      want,
    );
  });
});

/** Go의 관례를 드러내는 파일들. */
const EXTRA = {
  'other/other.go': `package other

import "example.com/go_sample/shop"

// Totaled는 shop.Totaled와 이름이 같고 그것을 암묵으로 구현해요.
type Totaled struct{}

func (Totaled) Total() int { return 0 }

type Orphan struct{}

func (Orphan) Ping() {}

type Printer interface{ Print() }

type page struct{}

func (page) Print() {}

func main() {
	g := shop.GiftCart{Cart: *shop.NewCart()}
	g.Cart.Add(1)
}
`,
  'shop/bench_test.go': `package shop

import "testing"

func BenchmarkX(b *testing.B) {}
func ExampleWithTax()         {}
func Example_total()          {}
func FuzzX(f *testing.F)      {}
func TestMain(m *testing.M)   {}
func Testify()                {}
`,
  'other/init.go': `package other

func init() { helper() }

func helper() {}
`,
};

const unused = (answer: any) => answer.unusedPublicNames.items.map((u: any) => `${u.definition.path}#${u.name}`);
const warnings = (answer: any) => answer.warnings.items.map((w: any) => [w.kind, w.name ?? null]);

// Wishlist는 자기 메서드가 자기 필드를 써요. 멤버를 쓰면 타입도 쓰인 것이라 정밀 층에서는 목록에 없고,
// 필드 사용처를 잇지 못하는 추정 층(prices가 둘)에서는 나와요.
for (const [layer, env, more] of [
  ['정밀', {}, []],
  ['추정', { CODE_ATLAS_DISABLE_INDEXERS: 'scip-go' }, ['shop/cart.go#Wishlist']],
] as const) {
  describe(`Go 관례: check(${layer} 층)`, () => {
    let fx: IndexedFixture;
    before(() => {
      fx = indexFixture('go_sample', { extraFiles: EXTRA, env });
    });
    after(() => fx?.dispose());

    it('쓰이지 않는 공개 이름: 비공개(소문자) 이름과 테스트 진입점은 빼고, 수신자·암묵 구현만 있는 타입은 넣어요', () => {
      assert.deepEqual(unused(fx.ask('check')), [
        'other/other.go#Totaled',
        'other/other.go#Orphan',
        'other/other.go#Printer',
        'shop/bench_test.go#Testify',
        'shop/cart.go#Totaled',
        ...more,
      ]);
    });
  });
}

describe('Go 관례: rename', () => {
  let fx: IndexedFixture;
  before(() => {
    fx = indexFixture('go_sample', { extraFiles: EXTRA });
  });
  after(() => fx?.dispose());

  const places = (answer: any) => answer.edits.items.map((s: any) => `${s.path}:${s.line}:${s.column}`);

  it('인터페이스 이름을 바꿔도 암묵 구현한 타입의 이름은 건드리지 않고 경고도 없어요', () => {
    const byKey = fx.ask('rename', fx.ask('search', 'Totaled', '--folder', 'shop').results.items[0].key, '--to', 'Summed');
    assert.deepEqual(places(byKey), ['shop/cart.go:4:6']);
    assert.deepEqual(warnings(byKey), []);
  });

  it('품은 타입의 이름을 바꾸면 품은 필드를 쓰는 곳도 고쳐요', () => {
    const found = places(fx.ask('rename', 'Cart', '--to', 'Basket')).filter((p: string) => p.startsWith('other/'));
    // shop.GiftCart{Cart: *shop.NewCart()}의 열쇠 Cart와 g.Cart
    assert.deepEqual(found, ['other/other.go:21:21', 'other/other.go:22:4']);
  });

  it('공개 이름을 소문자로 바꾸면 다른 패키지에서 못 쓰게 된다고 알려요', () => {
    const answer = fx.ask('rename', 'WithTax', '--to', 'withTax');
    assert.deepEqual(warnings(answer), [['visibility', 'WithTax']]);
    assert.match(answer.warnings.items[0].message, /cmd\/shop\/main\.go.*shop\/pricing_test\.go/);
  });

  it('겹침은 같은 패키지에서 찾아요: 다른 파일의 이름은 겹치고, 다른 패키지의 같은 이름은 겹치지 않아요', () => {
    assert.deepEqual(warnings(fx.ask('rename', 'Container', '--to', 'Labeled')), [['conflict', 'Labeled']]);
    // main은 cmd/shop, shop_test, other에만 있고 NewCart의 패키지(shop)에는 없어요.
    assert.deepEqual(warnings(fx.ask('rename', 'NewCart', '--to', 'main')), [['visibility', 'NewCart']]);
  });
});
