# 03: Go 정밀 층

**What to build:** Go 저장소를 색인하면 scip-go로 만든 정밀 층이 생기고, `context`가 이름의 정의와 사용처를 `precise`로 답해요.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] 다른 언어 예제와 같은 모양의 Go 예제가 적합성 묶음의 정밀 층에 올라 세 OS에서 통과해요(mixin은 struct embedding, provider는 모듈 수준 함수).
- [ ] 같은 이름의 메서드가 여러 타입에 있어도 수신자 타입에 맞는 사용처만 나와요.
- [ ] `_test.go`는 테스트로 나뉘고, `vendor/`와 `// Code generated … DO NOT EDIT.` 파일은 빠져요.
- [ ] scip-go를 네트워크 없이 돌리고, `go.mod`·`go.sum` 등 추적 파일이 바뀌지 않아요.
- [ ] 문서 경로는 `/`로 맞추고 저장소 밖 문서는 빼요. 심볼 열쇠가 세 OS에서 같아요.
- [ ] 세 OS에서 확인한 scip-go 버전을 고정하고 CI에서 설치해요.
- [ ] README의 준비물(Go 도구체인, scip-go), 라이선스 방침(확인한 라이선스), 빌드 코드가 실행될 수 있다는 안내, 구조 문서를 고쳤어요.
