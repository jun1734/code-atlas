package main

import (
	"fmt"

	"example.com/go_sample/shop"
)

func main() {
	shop.DiscountPercent = 10
	shop.DiscountPercent += 0
	var container shop.Container
	cart := shop.CartProvider(&container)
	cart.Add(1000)
	tax := shop.WithTax
	fmt.Println(tax(500) + shop.WithTax(500))
	fmt.Println(cart.Total() + shop.TotalProvider(&container))
	gift := shop.GiftCart{}
	fmt.Println(gift.Label())
	var spare *shop.Cart = shop.NewCart()
	spare.Add(1)
}
