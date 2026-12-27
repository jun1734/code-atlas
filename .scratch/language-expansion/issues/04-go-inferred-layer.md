# 04: Go 추정 층과 대신 색인

**What to build:** scip-go가 없거나 실패해도 Go 저장소가 추정 층으로 색인되고, 설치 명령을 안내받고 `inferred` 답을 얻어요.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] 색인기를 없는 것으로 치는 환경 변수로 색인하면 `fallbacks`와 stderr에 설치 명령이 나와요.
- [ ] Go 적합성 예제를 추정 층으로 돌린 통과·놓침 표가 구조 문서에 있고, 시험이 표와 실제가 맞는지 봐요.
- [ ] 정밀 색인이 덮지 못한 Go 파일은 추정 층이 메우고, 정밀 사실은 덮어쓰지 않아요.
- [ ] 이미 의존하는 WASM 묶음의 Go 문법을 쓰고, 그 라이선스를 README에 적었어요.
- [ ] `npm run check`가 세 OS에서 통과해요.
