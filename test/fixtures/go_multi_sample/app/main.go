package main

import "example.com/lib/money"

func main() {
	var cart money.Cart
	cart.Add(money.Tax(100))
}
