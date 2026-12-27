# 06: Go에서 나머지 질의와 지원 언어 선언

**What to build:** Go 저장소에서 `context` 말고 나머지 질의도 맞게 답하고, README가 Go를 지원 언어로 알려요.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] `impact`, `check`, `detect_changes`, `search`, `trace`, `clusters`, `flows`, `rename`의 Go 예제 답이 정답과 같아요. 명령줄로만 시험해요.
- [ ] `check`와 `rename`이 Go의 관례(공개 이름의 대소문자, 인터페이스 구현, embedding)에서 틀린 답을 내면 고쳤고, 고치지 않은 한계는 구조 문서에 적었어요.
- [ ] Go의 진입점(`main`, `init`, 테스트 함수)이 쓰이지 않는 이름이나 흐름의 답을 어지럽히지 않아요.
- [ ] README의 지원 언어에 Go가 올라 있어요.
- [ ] `npm run check`가 세 OS에서 통과해요.
