package shop

// Container는 provider를 읽는 작은 통이에요.
type Container struct{}

// CartProvider는 provider(모듈 수준 함수)예요.
func CartProvider(c *Container) *Cart {
	return NewCart()
}

// TotalProvider는 CartProvider를 읽어요.
func TotalProvider(c *Container) int {
	return CartProvider(c).Total()
}
