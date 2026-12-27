package money

import "testing"

func TestTax(t *testing.T) {
	if Tax(10) != 11 {
		t.Fail()
	}
}
