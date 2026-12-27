// 색인에서 기본으로 빠져야 해요(vendor/는 남의 코드, local/은 git이 무시해요).
package receipt

import "example.com/go_sample/shop"

func Receipt(price int) int {
	return shop.WithTax(price)
}
