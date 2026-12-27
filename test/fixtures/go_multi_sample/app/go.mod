// go.work에 든 모듈이에요. lib를 replace로 가져와요.
module example.com/app

go 1.22

require example.com/lib v0.0.0

replace example.com/lib => ../lib
