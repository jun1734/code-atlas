# 02: macOS에서 기존 세 언어 통과

**What to build:** Dart, Python, JavaScript/TypeScript의 색인과 질문이 macOS에서도 다른 OS와 같은 답을 내고, CI가 세 OS에서 지켜요.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] CI의 OS 목록에 macOS가 있고 `npm run check`가 Linux, Windows, macOS에서 통과해요.
- [ ] OS에 따라 답이나 심볼 열쇠가 달라지는 곳이 있으면 어댑터에서 맞췄어요(정답을 OS별로 나누지 않아요).
- [ ] README의 플랫폼 메모와 CI 설명이 세 OS 기준이에요.
