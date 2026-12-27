// go.work에 들지 않은 모듈이에요. 저장소의 lib를 적힌 버전과 replace로 가져와요.
module example.com/tools

go 1.22

require example.com/lib v1.2.3

replace example.com/lib => ../lib
