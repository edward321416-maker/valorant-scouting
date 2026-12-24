# 결정 기록

프로젝트를 진행하며 팀이 합의한 주요 결정입니다. 최신 결정이 위에 옵니다.

| 날짜 | 결정 | 이유 | 링크 |
|---|---|---|---|
| 2026-12-24 | Teams 첫 화면은 리그의 팀을 맵별로 비교하는 표 하나로, 팀 페이지는 결론 한 문장을 먼저 보여 준다 | 숫자가 많아 무엇을 봐야 할지 알기 어려웠음. 화면 하나가 질문 하나에 답하게 함. 성현 님이 정함 | [#27](https://github.com/edward321416-maker/valorant-scouting/issues/27) |
| 2026-12-24 | 경기 준비는 상대 팀, 맵, 정보 순서로 고른다. 상대 팀 아홉 곳을 모두 연다 | 한 화면에 너무 많은 것이 있었음. 단계별로 고르는 편이 따라가기 쉬움. 성현 님이 정함 | [#25](https://github.com/edward321416-maker/valorant-scouting/issues/25) |
| 2026-12-23 | 복원 지점: `main`에 합칠 때마다 번호가 붙은 태그 `restore-<n>`과 GitHub Release를 자동으로 남긴다. 변경 하나는 PR의 `Revert` 버튼으로, 예전 상태 전체는 `back-to.mjs`로 브랜치에서 되돌리고 PR로 합친다. 태그와 Release는 옮기거나 지우지 않는다 | 서로의 파일을 자유롭게 고치되 언제든 그 전으로 돌아갈 수 있게. 성현 님이 정함 | [CONTRIBUTING.md](../CONTRIBUTING.md#9-되돌리기-복원-지점) |
| 2026-12-21 | 공동 책임: 폴더별 담당을 나누지 않는다. 두 사람 모두 어떤 파일이든 고치고, `data-guard`가 통과하면 main에 합칠 수 있다. CODEOWNERS는 두 사람을 모든 경로에 적어 알림용으로만 쓴다. 승인은 필요 없고, 이슈 담당자는 지금 누가 하고 있는지만 보여 준다 | 업무를 나눠 서로의 코드를 못 건드리게 하기보다, 둘 다 어디든 고치고 main에 합칠 수 있는 편이 낫다고 봄. 성현 님이 정함 | [AGENTS.md](../AGENTS.md) |
| 2026-12-20 | 문서 언어: 사람이 읽고 정하는 문서(리서치 요약, 결정 기록, CONTRIBUTING)는 한국어, 개발·심사용 문서는 영어 | 두 사람은 한국어가 편하고, 코드·AI 도구·심사위원은 영어가 편함 | [AGENTS.md](../AGENTS.md) |
| 2026-12-20 | 팀 리서치는 공개 저장소 `docs/research/`에 요약본으로 둔다 | 팀원과 AI 도구가 코드 옆에서 같은 자료를 봄 | [docs/research/README.md](research/README.md) |
| 2026-12-20 | 외부 경기 통계(VLR.gg, Kaggle 등)는 쓰지 않고 GRID 데이터만 쓴다. 게임 정보는 valorant-api.com | 외부 통계는 약관상 허락 없이 자동 수집·재사용할 수 없음 | [docs/research/data-sources.md](research/data-sources.md) |
| 2026-12-19 | 역할: 봉성현은 데이터 분석과 인사이트(`pipeline/`, `scripts/`), 김준영은 화면 디자인과 구현(`web/`, `design/`). 발표 담당은 나중에 정함 | 각자 폴더를 맡아 충돌을 줄임 | [AGENTS.md](../AGENTS.md) |
| 2026-12-19 | 작업 방식: 이슈 → 브랜치 → PR, Squash merge만, main은 PR과 data-guard 검사를 거쳐야 합칠 수 있음 | 데이터 유출 방지와 기록 정리 | [CONTRIBUTING.md](../CONTRIBUTING.md) |
| 2026-12-06 | GRID 데이터와 그 파생 자료는 저장소에 올리지 않는다 | 데이터 라이선스 | [AGENTS.md](../AGENTS.md) |
