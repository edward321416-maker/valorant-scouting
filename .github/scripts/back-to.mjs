#!/usr/bin/env node
// Prepares going back to the whole state of restore point <n>, on your current branch.
// Every tracked file is set to its state at tag restore-<n> (files added later are removed),
// except the rules and records below, which stay as they are now. The result is staged, not
// committed: look at it, commit, push and open a normal pull request. See CONTRIBUTING.md, section 9.
//
//   node .github/scripts/back-to.mjs <n>
//
// Uses only Node built-ins and the `git` program, called without a shell.
// Nothing in .github/ may depend on web/: going back to an old point can change web/.

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Rules and records that never go back.
export const KEEP = [
  '.github',
  '.githooks',
  '.gitattributes',
  '.gitignore',
  'AGENTS.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'docs/decisions.md',
  'docs/jetbrains-log.md',
  'docs/research',
];

export const pathspecs = () => ['.', ...KEEP.map((p) => `:(exclude,top)${p}`)];

class Refusal extends Error {}

export function backTo(argv, { cwd = process.cwd(), log = console.log } = {}) {
  const git = (args, opts = {}) =>
    execFileSync('git', args, { cwd: opts.cwd ?? cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  const tryGit = (args, opts) => {
    try {
      return git(args, opts).trim();
    } catch {
      return null;
    }
  };

  const arg = argv[0];
  if (!/^[1-9]\d*$/.test(arg ?? '') || argv.length > 1) {
    throw new Refusal('돌아갈 복원 지점 번호를 하나 적어 주세요. 예: node .github/scripts/back-to.mjs 2');
  }
  const tag = `restore-${arg}`;
  const top = tryGit(['rev-parse', '--show-toplevel']);
  if (!top) throw new Refusal('git 저장소 폴더 안에서 실행해 주세요.');

  const target = tryGit(['rev-parse', '--verify', '-q', `refs/tags/${tag}^{commit}`], { cwd: top });
  if (!target) {
    throw new Refusal(
      `복원 지점 ${arg}번(${tag} 태그)을 찾지 못했어요. 먼저 \`git fetch --tags\`로 태그를 받고, GitHub → Releases에서 번호를 확인해 주세요.`,
    );
  }
  const branch = tryGit(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: top });
  if (!branch) {
    throw new Refusal('지금은 브랜치가 아닌 곳(detached)에 있어요. `git switch -`로 돌아오거나 새 브랜치를 만든 뒤 다시 실행해 주세요.');
  }
  if (branch === 'main') {
    throw new Refusal('main에서는 실행할 수 없어요. 이슈를 만들고 새 브랜치(예: `git switch -c fix/<이슈번호>-back-to-' + arg + '`)에서 실행해 주세요.');
  }
  if (git(['status', '--porcelain'], { cwd: top }).trim()) {
    throw new Refusal('아직 커밋하지 않은 변경이 있어요. 커밋하거나 정리해서 `git status`가 깨끗해진 뒤 다시 실행해 주세요.');
  }

  git(['restore', `--source=${tag}`, '--staged', '--worktree', '--', ...pathspecs()], { cwd: top });

  const stat = git(['diff', '--cached', '--shortstat'], { cwd: top }).trim();
  const short = target.slice(0, 7);
  if (!stat) {
    log(`복원 지점 ${arg}번(${short})과 지금 상태가 이미 같아요. 바뀐 것이 없어요.`);
    return 0;
  }
  const names = git(['diff', '--cached', '--name-status'], { cwd: top }).trim().split('\n');
  const count = (s) => names.filter((l) => l.startsWith(s)).length;
  log(
    [
      `복원 지점 ${arg}번(${short})의 상태로 파일을 바꾸고 스테이징했어요. 아직 커밋하지 않았어요.`,
      `- 바뀐 파일 ${count('M')}개, 되살린 파일 ${count('A')}개, 지운 파일 ${count('D')}개 (${stat})`,
      `- 그대로 둔 것: ${KEEP.join(', ')}`,
      '',
      '다음 순서로 하세요.',
      '1. `git diff --cached --stat`으로 무엇이 바뀌는지 봐요.',
      '2. 화면을 확인해요: `cd web`, `npm ci`, `npm run dev`. 확인이 끝나면 저장소 맨 위 폴더로 돌아와요.',
      `3. 커밋해요: git commit -m "Go back to restore point ${arg}"`,
      `4. push하고 PR을 열어요. 본문에 이슈 번호(Closes #…)와 "복원 지점 ${arg}번으로 돌아감"을 적어요.`,
      '그만두려면: `git restore --source=HEAD --staged --worktree -- :/`',
    ].join('\n'),
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = backTo(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Refusal ? e.message : `오류가 났어요: ${e.stderr || e.message}`);
    process.exitCode = 1;
  }
}

export { Refusal };
