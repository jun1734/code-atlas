package report

import "example.com/lib/money"

func Report() int {
	return money.Tax(1)
}
