package shop

// WithTax는 세금을 붙인 가격이에요.
func WithTax(price int) int {
	return price + price/10
}

// ShippingFee는 기본 배송비(패키지 수준 상수)예요.
const ShippingFee = 3000

// DiscountPercent는 할인율(%)이에요. 패키지 수준 변수라 읽는 곳과 쓰는 곳이 다 있어요.
var DiscountPercent = 0
