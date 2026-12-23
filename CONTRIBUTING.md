# CONTRIBUTING / 협업 방법

**English summary.** This guide is in Korean because the team is Korean; the rules are the same for everyone, including AI agents (see [AGENTS.md](AGENTS.md)).

- **Data rule:** the GRID hackathon data must never be committed or pushed (not even to a branch, not even privately). Keep it in a separate folder next to this repo and load it through the `STL_DATA_DIR` environment variable.
- **One-time setup:** clone the data repo and this repo side by side, then run `git config core.hooksPath .githooks` to turn on the data guard. Open the repo root in PyCharm (`pipeline/`) or WebStorm (`web/`).
- **Daily flow:** issue → branch from `main` named `type/<issue#>-slug` → commits → push → pull request with `Closes #<issue>` → review → squash merge.
- **If data was pushed:** deleting it in a new commit is not enough. Remove it from history with `git filter-repo`, force-push, and tell the organizers.
- **Log:** add one line to `docs/jetbrains-log.md` whenever you use a JetBrains tool.
- **Restore points:** every merge to `main` gets a numbered tag `restore-<n>` and a Release (GitHub → Releases). Undo one change with the PR's `Revert` button; go back to a whole earlier state with `node .github/scripts/back-to.mjs <n>` on a branch, then a normal PR (section 9).
- **Language:** Korean for `docs/research/README.md`, `docs/decisions.md` and `CONTRIBUTING.md`; English for everything else (README, `AGENTS.md`, other docs, code comments, commit messages, PR titles); issue and PR discussion may be in Korean.

---

## 목차

1. [가장 중요한 규칙: 데이터는 올리지 않는다](#1-가장-중요한-규칙-데이터는-올리지-않는다)
2. [처음 한 번만 하는 설정](#2-처음-한-번만-하는-설정)
3. [매일 작업하는 순서](#3-매일-작업하는-순서)
4. [커밋해도 되는 것, 안 되는 것](#4-커밋해도-되는-것-안-되는-것)
5. [데이터가 올라갔다면 (If data was pushed)](#5-데이터가-올라갔다면-if-data-was-pushed)
6. [JetBrains 사용 기록 남기기](#6-jetbrains-사용-기록-남기기)
7. [막혔을 때](#7-막혔을-때)
8. [문서 위치와 언어](#8-문서-위치와-언어)
9. [되돌리기 (복원 지점)](#9-되돌리기-복원-지점)

처음 보는 말이 나오면 이 표를 보세요.

| 말 | 뜻 |
|---|---|
| 저장소 (repository) | 프로젝트 파일과 변경 기록을 담은 폴더. GitHub에 있는 것이 원격 저장소, 내 PC에 받은 것이 로컬 저장소입니다 |
| clone | 원격 저장소를 내 PC로 통째로 받는 것 |
| 브랜치 (branch) | 작업을 따로 해 두는 갈래. `main`을 건드리지 않고 내 작업만 담습니다 |
| 커밋 (commit) | 변경 내용을 기록 한 칸으로 저장하는 것 |
| push | 내 PC의 커밋을 GitHub로 올리는 것 |
| PR (Pull Request) | "내 브랜치를 main에 합쳐 주세요"라는 요청. 합치기 전에 `data-guard` 검사를 거칩니다. 리뷰는 상대에게 알리는 용도라 승인을 기다리지 않습니다 |
| 머지 (merge) | PR을 main에 합치는 것. 이 프로젝트는 변경을 하나로 묶어 합치는 Squash merge만 씁니다 |

---

## 1. 가장 중요한 규칙: 데이터는 올리지 않는다

대회에서 받은 GRID 데이터는 **이 대회에서 우리 프로젝트를 만드는 용도로만** 쓸 수 있고, 다른 곳에 퍼뜨리면 안 됩니다. 우리 저장소는 **공개**라서 데이터를 커밋하고 push하면 그 순간 데이터를 공개한 것이 됩니다. 브랜치 하나만 push해도, 비공개 저장소여도 마찬가지입니다. git은 지운 파일도 기록에 남기기 때문에 나중에 지워도 소용없습니다.

그래서 이 저장소는 세 겹으로 막고 있습니다.

1. `.gitignore`: 데이터 파일이 `git add`에 아예 잡히지 않게 합니다.
2. 로컬 git hook (`.githooks/`): 커밋할 때(pre-commit)와 push할 때(pre-push) 데이터 파일과 1 MB 넘는 파일을 막습니다.
3. GitHub Actions `data-guard`: 모든 PR과 main에 같은 검사를 한 번 더 합니다.

그래도 가장 중요한 것은 **데이터를 저장소 폴더 안에 두지 않는 것**입니다. 데이터는 저장소 옆의 별도 폴더에 두고, 코드는 `STL_DATA_DIR` 환경 변수로 그 위치를 읽습니다.

---

## 2. 처음 한 번만 하는 설정

PC마다 처음 한 번만 하면 됩니다. 순서대로 따라 하세요.

### 2-1. 필요한 프로그램

| 프로그램 | 누가 | 메모 |
|---|---|---|
| Git ([Git for Windows](https://git-scm.com/download/win)) | 모두 | 설치할 때 기본 옵션 그대로 두면 됩니다. `Git Bash`도 같이 설치됩니다 |
| GitHub 계정 | 모두 | 협업자 초대 메일을 수락해야 이 저장소에 올릴 수 있습니다 |
| PyCharm | 주로 성현 님 | `pipeline/`을 열고 실행하는 데 씁니다. Python 3.14 이상이 필요합니다 |
| WebStorm (+ Junie) | 주로 준영 님 | `web/`을 만드는 데 씁니다. Node.js가 필요하면 이슈 #4에서 정합니다 |

Python은 `pipeline/`을 실행할 때, Node.js는 `web/`을 실행할 때만 필요합니다. 쓰지 않는 프로그램은 설치하지 않아도 데이터 검사와 PR 작업에는 아무 문제가 없습니다. 어느 폴더든 두 사람 모두 고칠 수 있습니다.

Git에 이름과 이메일을 알려 줍니다. 커밋에 이 정보가 찍힙니다.

```bash
git config --global user.name "내 이름이나 GitHub 아이디"
git config --global user.email "GitHub에 등록한 이메일"
```

### 2-2. 두 저장소를 나란히 clone하기

폴더 하나(예: `cloud9`)를 만들고, 그 안에 **데이터 저장소와 우리 저장소를 나란히** 받습니다. 데이터 저장소를 우리 저장소 **안에** 넣으면 안 됩니다.

```
cloud9/
├── stl-hackathon-2026-grid-starter/   ← 데이터 (절대 커밋하지 않음)
└── valorant-scouting/                 ← 우리 저장소
```

```bash
mkdir cloud9
cd cloud9
git clone https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
git clone https://github.com/edward321416-maker/valorant-scouting.git
```

- 데이터 저장소는 약 1.4 GB라 시간이 걸립니다. 데이터는 대회에 참가 등록(Devpost)한 팀원만 받을 수 있습니다.
- `web/`과 `design/`만 작업한다면 데이터 저장소는 받지 않아도 됩니다. 화면은 데이터가 아니라 `web/public/data/`의 작은 JSON 파일만 읽습니다.

### 2-3. 데이터 보호 장치 켜기 (꼭 하세요)

우리 저장소 폴더에서 다음 한 줄을 실행합니다. **새로 clone할 때마다 한 번씩** 필요합니다.

```bash
cd valorant-scouting
git config core.hooksPath .githooks
```

켜졌는지 확인합니다.

```bash
git config core.hooksPath
```

`.githooks`라고 나오면 성공입니다. 검사가 실제로 도는지도 확인해 봅니다.

```bash
git hook run pre-commit
```

`data-guard: ok, no files to check in the staged files`라고 나오면 됩니다. 이 설정은 이 PC의 이 저장소에만 적용되므로, PC를 바꾸거나 다시 clone하면 다시 해야 합니다.

### 2-4. 데이터 위치가 다르면 STL_DATA_DIR 지정하기

위 폴더 배치 그대로라면 **이 단계는 건너뛰세요.** 코드가 기본으로 `../stl-hackathon-2026-grid-starter`(저장소 바로 옆 폴더)를 찾습니다.

데이터를 다른 곳에 두었다면 환경 변수 `STL_DATA_DIR`에 그 폴더 경로를 적어 줍니다. 아래 경로는 예시이니 내 경로로 바꾸세요.

Windows (PowerShell):

```powershell
[Environment]::SetEnvironmentVariable("STL_DATA_DIR", "D:\data\stl-hackathon-2026-grid-starter", "User")
```

그다음 열려 있는 터미널과 IDE를 모두 껐다가 다시 켭니다. 새로 켠 프로그램부터 적용됩니다.

macOS, Linux, Git Bash:

```bash
export STL_DATA_DIR="$HOME/data/stl-hackathon-2026-grid-starter"   # ~/.bashrc 나 ~/.zshrc 에 적어 두면 계속 적용됩니다
```

제대로 잡혔는지 확인합니다 (Python을 설치한 경우에만).

```bash
python pipeline/config.py
```

데이터 폴더의 경로가 출력되면 성공이고, 못 찾으면 무엇을 고쳐야 하는지 알려 줍니다.

### 2-5. IDE에서 프로젝트 열기

두 사람 모두 **저장소 맨 위 폴더(`valorant-scouting`)를 통째로** 엽니다. `pipeline/`이나 `web/`만 따로 열지 않습니다. 맨 위 폴더를 열어야 Junie와 AI 에이전트가 `AGENTS.md`와 `.junie/guidelines.md`를 읽습니다.

- **PyCharm:** `File > Open`으로 `valorant-scouting`을 엽니다. Python 인터프리터는 3.14 이상을 고릅니다. `pipeline/`의 코드를 실행할 때 씁니다. 환경 변수가 필요하면 Run/Debug Configuration의 `Environment variables`에 `STL_DATA_DIR=...`를 적습니다.
- **WebStorm:** `File > Open`으로 `valorant-scouting`을 엽니다. `web/`의 앱을 만들 때 씁니다. 앱 만들기는 이슈 #4에서 합니다.
- 프로젝트를 처음 열면 `.idea/` 폴더가 생깁니다. 이 폴더의 **공유 설정**은 커밋합니다 (JetBrains를 썼다는 증거가 됩니다). 내 컴퓨터에만 해당하는 파일(`workspace.xml` 등)은 `.gitignore`가 알아서 빼 줍니다. `.idea/` 변경은 상대에게 알리고 PR로 올립니다.
- AI 도구(Junie, Claude, Codex 등)는 학습·보관에 내 데이터를 쓰지 않는 옵션이 있으면 **반드시 켭니다.** 데이터 라이선스가 요구하는 사항입니다.

---

## 3. 매일 작업하는 순서

작업 하나는 이슈 하나입니다. 아래 순서를 매번 같게 따라 하세요. 명령어 대신 IDE의 Git 메뉴를 써도 되지만, 이름 규칙과 순서는 같습니다.

### 1) 이슈 확인

GitHub의 Issues에서 내가 할 이슈를 고릅니다. 없으면 새로 만듭니다 (`New issue`에서 Task 템플릿 선택). 이슈 번호를 기억해 두세요. 예: `#12`

### 2) main을 최신으로 만들기

```bash
git switch main
git pull
```

### 3) 브랜치 만들기

main에서 새 브랜치를 만듭니다. 이름은 `종류/이슈번호-짧은설명` 입니다. 영어 소문자와 `-`만 씁니다.

```bash
git switch -c feat/12-heatmap-grid
```

| 종류 | 언제 | 예 |
|---|---|---|
| `feat` | 새 기능, 새 화면 | `feat/12-heatmap-grid` |
| `fix` | 버그 고치기 | `fix/15-round-timer` |
| `docs` | 문서 | `docs/20-methodology` |
| `chore` | 설정, 정리 | `chore/1-team-setup` |

**main에서 바로 작업하거나 main에 직접 push하지 않습니다.**

### 4) 작업하고 커밋하기

```bash
git status                       # 무엇이 바뀌었는지 확인
git add pipeline/aggregate.py    # 올릴 파일을 하나씩 지정 (git add . 는 피하세요)
git commit -m "Add heatmap grid aggregation"
```

- 커밋 메시지는 **영어**, 명령하듯 짧게 씁니다: `Add ...`, `Fix ...`, `Update ...`
- 커밋하는 순간 데이터 검사가 자동으로 돕니다. 막히면 메시지에 **어떤 파일이 왜 막혔는지** 나옵니다. 메시지대로 파일을 빼고 다시 커밋하세요 ([7. 막혔을 때](#7-막혔을-때)).

### 5) GitHub에 올리기 (push)

```bash
git push -u origin feat/12-heatmap-grid
```

push할 때도 검사가 한 번 더 돕니다. 처음 push하면 터미널에 PR을 만들 수 있는 링크가 나옵니다.

### 6) PR 열기

GitHub 저장소 페이지에 노란 줄 `Compare & pull request` 버튼이 뜹니다. 누르고 다음을 채웁니다.

- 제목: 영어로 한 줄 (예: `Add heatmap grid to the map screen`)
- 본문: 맨 위에 `Closes #12`를 적습니다. 그러면 PR이 합쳐질 때 이슈 #12가 자동으로 닫힙니다.
- 체크리스트: 템플릿의 항목을 확인하고 체크합니다. 화면을 바꿨다면 스크린샷을 붙입니다. JetBrains 도구를 썼다면 `docs/jetbrains-log.md`에 한 줄을 추가했는지 확인합니다.

### 7) 자동 검사 확인

PR 아래쪽에 검사 목록이 나옵니다. `data-guard`에 초록 체크가 떠야 합니다. 빨간 X라면 `Details`를 눌러 어떤 파일이 왜 막혔는지 읽고 고칩니다.

### 8) 리뷰 요청

- `CODEOWNERS` 설정에 따라 PR을 연 사람의 상대에게 리뷰 요청이 자동으로 갑니다. 상대가 봐 주면 좋지만, 승인(Approve)을 기다릴 필요는 없습니다. 오른쪽 `Reviewers`에서 상대를 직접 지정해도 됩니다.
- 두 사람 모두 어느 파일이든 고칠 수 있고, `data-guard` 검사가 초록이면 바로 합칠 수 있습니다. 작업을 시작할 때와 합치기 전에 열린 PR과 이슈 담당자(Assignee)를 보고, 상대가 같은 파일을 작업 중인지 확인하세요. 이슈 담당자는 지금 누가 하고 있는지 보여 줄 뿐이라, 다른 사람이 그 파일을 고쳐도 됩니다.
- 고칠 점을 받으면 같은 브랜치에서 수정해 다시 커밋하고 push합니다. PR은 자동으로 갱신됩니다.

### 9) Squash and merge

`data-guard` 검사가 초록이면 `Squash and merge` 버튼으로 합칩니다. 상대의 리뷰나 승인을 기다리지 않아도 됩니다. 다른 합치기 방식은 막아 두었습니다. 합치면 브랜치는 GitHub에서 자동으로 지워지고, `Closes #12` 덕분에 이슈도 자동으로 닫힙니다.

### 10) 내 PC 정리

```bash
git switch main
git pull
git branch -d feat/12-heatmap-grid   # 합친 브랜치는 내 PC에서도 지웁니다
```

이제 다음 이슈로 1번부터 다시 시작합니다.

> **충돌(conflict)이 났다면** 혼자 고민하지 말고 먼저 물어보세요. 두 사람이 같은 파일을 동시에 고쳤다는 뜻이니, 합치기 전에 상대와 어느 쪽을 남길지 정하세요. 작업을 시작하기 전에 열린 PR과 이슈 담당자를 확인하면 줄일 수 있습니다.

---

## 4. 커밋해도 되는 것, 안 되는 것

| 커밋해도 됨 | 커밋하면 안 됨 |
|---|---|
| 코드 (`pipeline/`, `web/`, `scripts/`) | GRID 원본 데이터 (`.zst`, 압축을 푼 `.jsonl`) |
| 문서 (`docs/`, README, 이 문서) | 데이터를 담은 파생 파일: CSV·Parquet 추출본, DB(`.sqlite`, `.duckdb`), 캐시, `meta/`나 `series.csv` 복사본 |
| 차트, 스크린샷, 디자인 시안 (1 MB 이하) | `stl-hackathon-2026-grid-starter` 폴더, 또는 그 이름이 들어간 경로의 모든 파일 |
| 작은 집계 결과: 횟수, 비율, 히트맵 격자 (`web/public/data/`의 JSON) | 원본에 가까운 이벤트 단위 데이터, 2D 리플레이용 상세 데이터 |
| IDE 공유 설정 (`.idea/`, `.junie/`) | 개인 설정 (`.idea/workspace.xml`, `usage.statistics.xml`, `shelf/`, `dataSources/`) |
| | 1 MB가 넘는 파일, `node_modules/`, `.venv/`, `dist/`, `.env` |

헷갈리면 **올리지 말고** 먼저 물어보세요. 집계 결과인지 데이터인지 애매할 때는 "이 파일로 원본 데이터를 다시 만들 수 있는가?"를 생각합니다. 만들 수 있다면 올리면 안 됩니다.

내 PC에서 만든 중간 결과는 `pipeline/out/`이나 `pipeline/cache/`에 두세요. 이 폴더들은 git이 무시합니다.

---

## 5. 데이터가 올라갔다면 (If data was pushed)

**새 커밋에서 파일을 지우는 것만으로는 부족합니다.** git은 예전 커밋에 파일을 그대로 보관하므로, 지운 뒤에도 누구나 기록에서 꺼내 볼 수 있습니다. 기록 자체에서 지워야 합니다.

먼저 침착하게 **더 이상 push하지 말고**, 같이 일하는 사람에게 바로 알립니다.

### A. 아직 push하지 않았다 (hook이 막아 준 경우)

GitHub에는 아직 아무것도 올라가지 않았습니다. 내 PC에서 되돌리면 됩니다.

```bash
git log --oneline                  # 데이터가 들어간 커밋 찾기
git reset --soft <그 커밋 바로 앞 커밋>   # 커밋만 풀고 파일은 그대로 둠
git restore --staged <데이터 파일>        # 스테이징에서 빼기
git commit -m "..."                # 데이터 없이 다시 커밋
```

어렵다면 하지 말고 성현 님을 부르세요. 실수로 변경 내용을 잃지 않도록 먼저 폴더를 통째로 복사해 두면 안전합니다.

### B. 이미 push했다 (GitHub에 올라갔다)

공개 저장소이므로 이미 재배포된 것으로 봅니다. 서둘러 처리합니다. 이 작업은 **성현 님이 합니다** (Python과 `git filter-repo`가 필요합니다).

1. **기록에서 지우기.** 안전을 위해 새로 clone한 폴더에서 [`git filter-repo`](https://github.com/newren/git-filter-repo)를 실행합니다.

   ```bash
   pip install git-filter-repo
   git clone https://github.com/edward321416-maker/valorant-scouting.git cleanup
   cd cleanup
   git filter-repo --invert-paths --path "지울/파일/경로"     # 파일마다 --path를 반복, 폴더면 폴더 경로
   ```

   `*.jsonl`처럼 패턴으로 지울 때는 `--path-glob '*.jsonl'`을 씁니다. 실행하면 `origin`이 지워지므로 다시 연결합니다.

   ```bash
   git remote add origin https://github.com/edward321416-maker/valorant-scouting.git
   ```

2. **강제 push.** 기록이 바뀌었으므로 일반 push는 거부됩니다. 저장소 주인(성현 님)이 main 보호 규칙을 잠깐 풀어야 할 수도 있습니다. 끝나면 다시 켭니다.

   ```bash
   git push --force --all origin
   git push --force --tags origin
   ```

3. **GitHub에 남은 흔적 지우기.** PR로 올라갔던 커밋은 force-push 뒤에도 커밋 주소로 한동안 열릴 수 있습니다. GitHub Support에 해당 커밋과 PR의 캐시 삭제를 요청합니다.
4. **모두 다시 clone.** 예전 clone에는 데이터가 남아 있고, 그 폴더에서 push하면 다시 올라갑니다. 두 사람 모두 기존 폴더를 지우고 새로 clone합니다. 다른 곳에 만든 fork나 복사본도 지웁니다.
5. **운영진에게 알리기.** 무엇이 언제 올라갔고 어떻게 지웠는지 적어, 대회 운영진에게 알립니다. 데이터 저장소 README가 "기록에서 지우고 강제 push한 뒤 운영진에게 알리라"고 안내합니다.

---

## 6. JetBrains 사용 기록 남기기

JetBrains 도구(PyCharm, WebStorm, Junie, Air 등)로 작업했다면 **같은 PR 안에서** [`docs/jetbrains-log.md`](docs/jetbrains-log.md)에 한 줄을 추가합니다. 제출할 때 "JetBrains 도구별 사용 설명"을 이 기록으로 씁니다. 영어로, 실제로 한 일만 적습니다.

표에 이런 줄을 하나 추가합니다 (예시이며, 열 순서는 `docs/jetbrains-log.md`의 표를 따릅니다).

```
| 2027-01-05 | 김준영 | WebStorm | Built the team report layout with the live preview and debugger | #12 |
```

---

## 7. 막혔을 때

| 증상 | 해결 |
|---|---|
| 커밋이 `data-guard: BLOCKED`로 막혔다 | 메시지에 막힌 파일과 이유가 나옵니다. `git restore --staged <파일 경로>`로 스테이징에서 빼고 다시 커밋하세요. 파일은 내 PC에 그대로 남습니다 |
| `--no-verify`로 건너뛰면 안 되나요? | 안 됩니다. GitHub에서 같은 검사를 한 번 더 해서 PR이 막힙니다 |
| 검사가 아예 안 돈다 | `git config core.hooksPath`가 `.githooks`인지 확인합니다. 아니면 [2-3](#2-3-데이터-보호-장치-켜기-꼭-하세요)을 다시 하세요. IDE의 커밋 창에서 커밋한다면 설정(톱니바퀴)에서 `Run Git hooks`가 켜져 있는지도 확인하세요 |
| 1 MB 넘는 이미지가 막혔다 | 이미지를 줄이거나 압축해서 다시 내보냅니다. 꼭 필요하다면 성현 님에게 말해 `.githooks/large-files.allow`에 그 파일 경로를 한 줄 추가해 달라고 하세요 |
| `git hook run`이 없다고 나온다 | Git 버전이 오래된 것입니다. Git을 업데이트하거나 Git Bash에서 `sh .githooks/data-guard.sh staged`를 실행하세요 |
| 데이터를 못 찾는다고 나온다 | [2-4](#2-4-데이터-위치가-다르면-stl_data_dir-지정하기)를 확인합니다. 환경 변수를 바꾼 뒤에는 IDE를 다시 켜야 합니다 |
| 무엇을 해야 할지 모르겠다 | 혼자 해결하려고 push하지 말고 먼저 물어보세요. 아직 push하지 않았다면 되돌릴 방법이 거의 항상 있습니다 |

---

## 8. 문서 위치와 언어

사람이 읽고 결정하는 문서는 한국어로, 개발과 심사에 쓰는 문서는 영어로 씁니다.

- **한국어:** [팀 리서치 요약 (`docs/research/README.md`)](docs/research/README.md), [결정 기록 (`docs/decisions.md`)](docs/decisions.md), [협업 방법 (`CONTRIBUTING.md`)](CONTRIBUTING.md). 이슈와 PR 대화도 한국어로 해도 됩니다.
- **영어 (그 외 모든 문서):** 리서치 본문([hackathon-rules.md](docs/research/hackathon-rules.md), [coach-needs.md](docs/research/coach-needs.md), [grid-data.md](docs/research/grid-data.md), [data-sources.md](docs/research/data-sources.md)), `README.md`, `AGENTS.md`, `docs/data-contract.md`, `docs/methodology.md`, `docs/jetbrains-log.md`, 코드 주석, 커밋 메시지, PR 제목.

---

## 9. 되돌리기 (복원 지점)

두 사람 모두 서로의 파일을 고칠 수 있어서, 언제든 그 전으로 돌아갈 수 있게 해 두었습니다.

### 복원 지점이란

PR이 `main`에 합쳐질 때마다 번호가 붙은 **복원 지점**이 자동으로 하나 생깁니다. 이름은 `restore-1`, `restore-2`처럼 붙고, 번호는 합쳐진 순서대로 하나씩 늘어납니다.

- 목록은 GitHub 저장소 페이지의 **Releases**에서 봅니다. 지점마다 무엇이 바뀌었는지, 누가 언제 합쳤는지, 상대가 만든 파일 중 무엇이 바뀌었는지 한국어로 적혀 있습니다.
- 만드는 일은 GitHub Actions의 `restore-point`가 합니다. 사람이 따로 할 일은 없습니다.

되돌리는 방법은 두 가지입니다. 어느 쪽이든 `main`을 직접 고치지 않고, 평소처럼 이슈 → 브랜치 → PR로 합니다.

### A. 변경 하나만 되돌리기

어떤 PR 하나만 없던 일로 하고, 그 뒤의 다른 변경은 남기고 싶을 때입니다.

1. 이슈를 만듭니다. 예: "#19 되돌리기: 지도 글자가 너무 작음"
2. 되돌릴 PR 페이지를 엽니다 (Releases의 그 지점에 PR 링크가 있습니다).
3. 맨 아래의 `Revert` 버튼을 누릅니다. 되돌리는 내용이 담긴 새 PR을 쓰는 화면이 열립니다. 브랜치 이름은 GitHub가 정한 그대로 둡니다.
4. 본문에 이슈 번호(`Closes #…`)를 적고 `Create pull request`를 누릅니다.
5. `data-guard`가 초록이면 합칩니다.

그 뒤에 다른 PR이 **같은 줄**을 또 고쳤다면 `Revert` 버튼이 충돌(conflict)이 났다고 알려 줄 수 있습니다. 이때는 억지로 풀지 말고, 상대에게 알린 뒤 아래 B로 전체 상태를 되돌리거나 둘이 함께 어느 쪽을 남길지 정합니다.

### B. 예전 상태 전체로 돌아가기

여러 변경을 한꺼번에 되돌려 어떤 지점의 상태로 돌아가고 싶을 때입니다. 예를 들어 2번 지점으로 돌아간다면:

1. 이슈를 만듭니다. 예: "복원 지점 2번으로 돌아가기"
2. 최신 `main`에서 브랜치를 만들고, 태그를 받습니다.

   ```bash
   git switch main
   git pull
   git fetch --tags
   git switch -c fix/<이슈번호>-back-to-2
   ```

3. 스크립트를 실행합니다.

   ```bash
   node .github/scripts/back-to.mjs 2
   ```

   모든 파일이 2번 지점의 상태로 바뀌고 스테이징됩니다. 그 뒤에 생긴 파일은 지워집니다. 다만 규칙과 기록(`.github/`, `.githooks/`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/decisions.md`, `docs/jetbrains-log.md`, `docs/research/` 등)은 지금 그대로 둡니다. 커밋은 하지 않습니다.
4. 화면을 확인합니다: `cd web`, `npm ci`, `npm run dev`. 다 봤으면 `Ctrl+C`로 멈추고 `cd ..`로 저장소 맨 위 폴더에 돌아옵니다.
5. 괜찮으면 커밋하고 push한 뒤 PR을 엽니다. 합치면 그 PR도 새 복원 지점이 되므로, 마음이 바뀌면 다시 돌아올 수 있습니다.

   그만두고 싶으면 커밋하지 말고 아래 명령을 실행합니다. 브랜치가 처음 상태로 돌아갑니다.

   ```bash
   git restore --source=HEAD --staged --worktree -- :/
   ```

### 그냥 예전 상태를 보기만 하고 싶을 때

```bash
git fetch --tags                # 복원 지점 번호 받기
git switch --detach restore-2   # 2번 지점의 상태를 내 PC에서 열어 봄
git switch -                    # 원래 브랜치로 돌아옴
```

보기만 하는 상태라 여기서 커밋하지 않습니다.

### 하면 안 되는 것

- `restore-`로 시작하는 태그를 지우거나 옮기기. 번호가 어긋나면 자동 저장이 멈춥니다.
- Releases의 복원 지점을 지우거나 고치기.
- 예전 지점에서 **파일 몇 개만** 골라 되살리기. 다른 파일과 서로 맞물려 있어서 타입과 import가 깨집니다. 일부만 되돌리려면 A, 전체를 되돌리려면 B를 씁니다.
