# 이슈 트래커: 로컬 마크다운

이 저장소의 새 이슈와 스펙은 `.scratch/` 아래 마크다운 파일로 둬요.

기존 스펙과 티켓(#204와 하위 티켓)은 `jun1734/hijo`의 GitHub 이슈에 그대로 있어요. 그 번호를 가리키면 `gh issue view <번호> --repo jun1734/hijo`로 읽어요.

## 규칙

- 기능 하나에 디렉터리 하나: `.scratch/<feature-slug>/`
- 스펙은 `.scratch/<feature-slug>/spec.md`
- 구현 이슈는 티켓마다 파일 하나: `.scratch/<feature-slug>/issues/<NN>-<slug>.md`. 번호는 `01`부터 매기고, 여러 티켓을 한 파일에 합치지 않아요.
- 트리아지 상태는 이슈 파일 위쪽의 `Status:` 줄에 적어요(값은 `triage-labels.md`).
- 댓글과 대화 기록은 파일 맨 아래 `## Comments` 제목 밑에 덧붙여요.

## 스킬이 "publish to the issue tracker"라고 하면

`.scratch/<feature-slug>/` 아래에 새 파일을 만들어요(디렉터리가 없으면 만들어요).

## 스킬이 "fetch the relevant ticket"이라고 하면

가리킨 경로의 파일을 읽어요. 보통 사용자가 경로나 이슈 번호를 바로 알려줘요.

## Wayfinding

`/wayfinder`가 써요. **지도** 파일 하나에 **자식** 티켓 파일이 여럿 딸려요.

- **지도**: `.scratch/<effort>/map.md` (Notes / Decisions-so-far / Fog 본문).
- **자식 티켓**: `.scratch/<effort>/issues/NN-<slug>.md`. `01`부터 매기고 본문에 질문을 적어요. `Type:` 줄에 티켓 종류(`research`/`prototype`/`grilling`/`task`), `Status:` 줄에 `claimed`/`resolved`를 적어요.
- **막힘**: 위쪽에 `Blocked by: NN, NN` 줄. 적힌 파일이 모두 `resolved`면 풀려요.
- **다음 차례**: `.scratch/<effort>/issues/`에서 열려 있고, 막히지 않았고, 아무도 잡지 않은 파일. 번호가 가장 작은 것부터요.
- **잡기**: 작업 전에 `Status: claimed`로 바꾸고 저장해요.
- **해결**: `## Answer` 제목 아래에 답을 덧붙이고 `Status: resolved`로 바꾼 뒤, `map.md`의 Decisions-so-far에 요지와 링크를 더해요.
