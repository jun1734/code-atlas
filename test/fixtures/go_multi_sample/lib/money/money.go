package money

// Cart는 담은 값의 합을 들고 있어요.
type Cart struct {
	total int
}

func (c *Cart) Add(price int) {
	c.total += price
}

func Tax(price int) int {
	return price + price/10
}
