// Tests for back-to.mjs in throw-away git repositories under the system temp folder.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { Refusal, backTo } from './back-to.mjs';

const root = mkdtempSync(join(tmpdir(), 'back-to-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
let k = 0;

function repo() {
  const dir = join(root, `r${(k += 1)}`);
  mkdirSync(dir);
  const git = (...args) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const put = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.hooksPath', join(dir, 'no-hooks'));
  put('web/app.ts', 'v1\n');
  put('web/old.ts', 'old\n');
  put('AGENTS.md', 'rules v1\n');
  put('.github/workflows/x.yml', 'v1\n');
  put('docs/research/a.md', 'r1\n');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  git('tag', 'restore-1');
  put('web/app.ts', 'v2\n');
  put('web/new.ts', 'new\n');
  rmSync(join(dir, 'web/old.ts'));
  put('AGENTS.md', 'rules v2\n');
  put('.github/workflows/x.yml', 'v2\n');
  put('docs/research/b.md', 'r2\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'two');
  git('tag', 'restore-2');
  git('switch', '-q', '-c', 'fix/9-back');
  return { dir, git, put, read: (p) => readFileSync(join(dir, p), 'utf8') };
}

const refuses = (fn, re) => assert.throws(fn, (e) => e instanceof Refusal && re.test(e.message));
const quiet = () => {};

test('goes back to a point, keeps rules and records, stages without committing', () => {
  const r = repo();
  const out = [];
  assert.equal(backTo(['1'], { cwd: r.dir, log: (m) => out.push(m) }), 0);
  assert.equal(r.read('web/app.ts'), 'v1\n');
  assert.equal(r.read('web/old.ts'), 'old\n');
  assert.equal(existsSync(join(r.dir, 'web/new.ts')), false);
  assert.equal(r.read('AGENTS.md'), 'rules v2\n');
  assert.equal(r.read('.github/workflows/x.yml'), 'v2\n');
  assert.equal(r.read('docs/research/b.md'), 'r2\n');
  assert.equal(r.git('rev-parse', 'HEAD'), r.git('rev-parse', 'restore-2'));
  assert.equal(r.git('status', '--porcelain', '--untracked-files=no').split('\n').filter((l) => l && l[0] !== ' ').length, 3);
  assert.equal(r.git('diff', '--cached', '--stat', 'restore-1', '--', '.', ':(exclude)AGENTS.md', ':(exclude).github', ':(exclude)docs/research'), '');
  assert.match(out.join('\n'), /복원 지점 1번/);
});

test('the printed way out undoes everything, also from a subfolder', () => {
  const r = repo();
  const out = [];
  backTo(['1'], { cwd: r.dir, log: (m) => out.push(m) });
  const [, args] = /그만두려면: `git ([^`]+)`/.exec(out.join('\n'));
  execFileSync('git', args.split(' '), { cwd: join(r.dir, 'web'), env: ENV });
  assert.equal(r.git('status', '--porcelain'), '');
  assert.equal(r.read('web/app.ts'), 'v2\n');
  assert.equal(existsSync(join(r.dir, 'web/old.ts')), false);
  assert.equal(existsSync(join(r.dir, 'web/new.ts')), true);
});

test('refuses: unknown point, main, detached, dirty tree, bad number', () => {
  const r = repo();
  refuses(() => backTo(['7'], { cwd: r.dir, log: quiet }), /7번\(restore-7 태그\)을 찾지 못했어요/);
  refuses(() => backTo(['x'], { cwd: r.dir, log: quiet }), /번호를 하나 적어 주세요/);
  refuses(() => backTo([], { cwd: r.dir, log: quiet }), /번호를 하나 적어 주세요/);
  r.put('web/app.ts', 'edited\n');
  refuses(() => backTo(['1'], { cwd: r.dir, log: quiet }), /커밋하지 않은 변경/);
  r.git('checkout', '--', 'web/app.ts');
  r.put('scratch.txt', 'untracked\n');
  refuses(() => backTo(['1'], { cwd: r.dir, log: quiet }), /커밋하지 않은 변경/);
  rmSync(join(r.dir, 'scratch.txt'));
  r.git('switch', '-q', 'main');
  refuses(() => backTo(['1'], { cwd: r.dir, log: quiet }), /main에서는 실행할 수 없어요/);
  r.git('switch', '-q', '--detach', 'restore-1');
  refuses(() => backTo(['1'], { cwd: r.dir, log: quiet }), /detached/);
  assert.equal(r.git('status', '--porcelain'), '');
});

test('says so when the point already matches', () => {
  const r = repo();
  const out = [];
  assert.equal(backTo(['2'], { cwd: r.dir, log: (m) => out.push(m) }), 0);
  assert.match(out.join('\n'), /이미 같아요/);
});
