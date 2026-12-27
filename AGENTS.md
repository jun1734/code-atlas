# AGENTS.md

code-atlas: 여러 언어의 코드를 이름 단위로 색인하는 코드 인텔리전스 도구. 기존 스펙과 티켓은 `jun1734/hijo`의 이슈(#204와 하위 티켓)에 있고, 새 이슈는 `.scratch/`에 둬요.

- 사용자에게 하는 답변은 한국어 해요체(~요)로 써요. 코드 주석도 한국어로 써요. 식별자와 패키지 이름은 원문 그대로 둬요.
- 구조(그래프 스키마, 어댑터 인터페이스)는 `docs/architecture.md`. 바꾸면 그 문서도 같이 고쳐요.
- push 전에 `npm run check`(타입 검사 + 테스트). 테스트는 실제 색인기를 돌려요(README의 준비물).
- 테스트는 도구 호출 경계에서만 써요: 예제 저장소(`test/fixtures/`)를 색인하고 명령줄로 물어 정답(`test/expected/`)과 비교해요. 그래프 스키마, SQL, 어댑터 내부는 시험하지 않아요.
- 새 부품은 라이선스부터 확인해요(README의 라이선스 방침). GitNexus 코드는 복사하지 않아요.

## Agent skills

### Issue tracker

새 이슈와 스펙은 `.scratch/` 아래 로컬 마크다운으로 둬요. `docs/agents/issue-tracker.md`를 봐요.

### Triage labels

기본 다섯 라벨을 그대로 써요. `docs/agents/triage-labels.md`를 봐요.

### Domain docs

단일 컨텍스트(루트의 `GLOSSARY.md`와 `docs/adr/`). `docs/agents/domain.md`를 봐요.
