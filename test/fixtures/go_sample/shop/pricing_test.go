package shop_test

import (
	"testing"

	"example.com/go_sample/shop"
)

func main() {
	if shop.WithTax(100) != 110 {
		panic("WithTax")
	}
	shop.DiscountPercent = 5
	var container shop.Container
	if shop.CartProvider(&container).Total() != shop.ShippingFee {
		panic("Total")
	}
	var cart *shop.Cart = shop.NewCart()
	if cart.Total() < 0 {
		panic("cart")
	}
}

func TestPricing(t *testing.T) {
	main()
}
