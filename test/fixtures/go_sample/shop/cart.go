package shop

// Totaled는 합계를 내는 것이에요.
type Totaled interface {
	Total() int
}

// Labeled는 이름표를 붙이는 바탕 타입이에요(Go에는 mixin이 없어서 embedding이에요).
type Labeled struct{}

// Label은 이름표예요(getter 꼴의 메서드).
func (Labeled) Label() string {
	return "cart"
}

// Cart는 장바구니예요.
type Cart struct {
	Labeled
	prices []int
}

// NewCart는 빈 장바구니를 만들어요.
func NewCart() *Cart {
	return &Cart{}
}

// Add는 할인한 가격을 담아요.
func (c *Cart) Add(price int) {
	c.prices = append(c.prices, price-price*DiscountPercent/100)
}

// Total은 세금과 배송비를 더한 합계예요.
func (c *Cart) Total() int {
	sum := 0
	for _, p := range c.prices {
		sum += WithTax(p)
	}
	return sum + ShippingFee
}

// GiftCart는 Cart를 품어요.
type GiftCart struct {
	Cart
}

// Wishlist는 Cart와 이름이 같은 메서드를 가져요.
type Wishlist struct {
	prices []int
}

// Add는 가격을 그대로 담아요.
func (w *Wishlist) Add(price int) {
	w.prices = append(w.prices, price)
}
