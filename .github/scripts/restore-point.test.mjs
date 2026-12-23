// Unit tests for the restore-point scripts. Run: node --test .github/scripts/restore-point.test.mjs .github/scripts/back-to.test.mjs
// The PR texts below are short invented fixtures, not real pull requests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  START_COMMIT,
  cleanSection,
  cleanTitle,
  creatorCommits,
  demoteHeadings,
  extractSection,
  formatKst,
  numberPoints,
  otherMemberChanges,
  otherMemberSection,
  parseNumstat,
  planPoints,
  quietMentions,
  releaseBody,
  releaseTitle,
  removeAddresses,
  stripHtmlComments,
} from './restore-point-lib.mjs';
import { parseArgs, run } from './restore-point.mjs';

const sha = (c) => c.repeat(40);

test('numbering starts at the start commit and counts oldest first', () => {
  const pts = numberPoints([sha('a'), START_COMMIT, sha('b'), sha('c')]);
  assert.deepEqual(pts, [
    { n: 1, sha: START_COMMIT },
    { n: 2, sha: sha('b') },
    { n: 3, sha: sha('c') },
  ]);
  assert.throws(() => numberPoints([sha('a'), sha('b')]), /not on the first-parent history/);
});

test('plan creates only what is missing, and repairs a gap in the middle', () => {
  const points = [1, 2, 3, 4].map((n) => ({ n, sha: sha(String(n)) }));
  const tags = new Map([
    ['restore-1', sha('1')],
    ['restore-3', sha('3')],
    ['restore-4', sha('4')],
    ['unrelated', sha('f')],
  ]);
  const releases = new Set(['restore-1', 'restore-4']);
  const { items, errors } = planPoints(points, tags, releases);
  assert.equal(errors, undefined);
  assert.deepEqual(
    items.map((i) => [i.n, i.createTag, i.createRelease, i.latest]),
    [
      [2, true, true, false],
      [3, false, true, false],
    ],
  );
  const all = planPoints(points, new Map(), new Set()).items;
  assert.deepEqual(all.map((i) => i.latest), [false, false, false, true]);
});

test('a tag on the wrong commit stops everything', () => {
  const points = [1, 2].map((n) => ({ n, sha: sha(String(n)) }));
  const wrong = planPoints(points, new Map([['restore-2', sha('9')]]), new Set());
  assert.equal(wrong.items, undefined);
  assert.match(wrong.errors[0], /restore-2 points to 9999999, but point 2 is 2222222/);
  const extra = planPoints(points, new Map([['restore-7', sha('7')]]), new Set());
  assert.match(extra.errors[0], /main has no point 7/);
});

const PR_BODY = [
  '## What and why',
  '<!-- What does this PR change, and why?',
  'Korean is fine. -->',
  '',
  '화면에 버튼을 하나 더했어요.',
  '',
  '### 검증',
  '- 테스트 통과',
  '```md',
  '## not a heading inside a fence',
  '```',
  '',
  'Closes #42',
  '',
  '## Checklist',
  '- [x] Data guard passed',
  '',
  '## Screenshots',
  '<!-- Before / after -->',
  '',
].join('\n');

test('sections are cut at the next level-2 heading, not inside code fences', () => {
  const what = extractSection(PR_BODY, 'What and why');
  assert.match(what, /## not a heading inside a fence/);
  assert.doesNotMatch(what, /Checklist/);
  assert.equal(extractSection(PR_BODY, 'Missing'), null);
  assert.equal(extractSection('## Screenshots\r\nimg\r\n', 'screenshots').trim(), 'img');
});

test('cleaning removes HTML comments, Closes lines and the tool trailer; headings go one level down', () => {
  const what = demoteHeadings(cleanSection(extractSection(PR_BODY, 'What and why')));
  assert.equal(
    what,
    ['화면에 버튼을 하나 더했어요.', '', '#### 검증', '- 테스트 통과', '```md', '## not a heading inside a fence', '```'].join('\n'),
  );
  assert.equal(stripHtmlComments('a<!-- x -->b<!-- open'), 'ab');
  assert.equal(cleanSection('Fixes #3, #4\ncloses #\nkeep\n🤖 Generated with [Claude Code](https://claude.com/claude-code)'), 'keep');
  assert.equal(cleanSection(extractSection(PR_BODY, 'Screenshots')), '');
});

test('vercel addresses are removed in every form', () => {
  const note = '(주소는 적지 않아요)';
  assert.equal(removeAddresses('see https://my-app-git-x.vercel.app/prep?x=1 now'), `see ${note} now`);
  assert.equal(removeAddresses('open demo.vercel.app.'), `open ${note}.`);
  assert.equal(removeAddresses('[the demo](https://demo.vercel.app/a)'), `the demo ${note}`);
  assert.equal(removeAddresses('<https://Demo.Vercel.App>'), note);
  assert.equal(removeAddresses('github.com/vercel/app stays'), 'github.com/vercel/app stays');
  assert.equal(cleanTitle('Ship to demo.vercel.app (#9)'), `Ship to ${note}`);
});

test('copied text does not notify anyone: @names become code', () => {
  assert.equal(quietMentions('@some-one please look (#3)'), '`some-one` please look (#3)');
  assert.equal(quietMentions('- (@a, @b-c.)'), '- (`a`, `b-c`.)');
  assert.equal(cleanSection('Thanks @some-one!\nCloses #1'), 'Thanks `some-one`!');
  for (const same of ['`@some-one`', '`npm i @x`', '@types/node', 'me@example.com', '```css\n@media print {}\n```']) assert.equal(quietMentions(same), same);
});

test('dates are shown in Korea time', () => {
  assert.equal(formatKst('2026-12-23T12:15:51Z'), '2026년 12월 23일 21:15 (KST)');
  assert.equal(formatKst('2026-12-31T15:05:00Z'), '2027년 1월 1일 00:05 (KST)');
  assert.equal(formatKst('2026-12-23T21:15:51+09:00'), '2026년 12월 23일 21:15 (KST)');
});

test('titles drop the trailing PR number', () => {
  assert.equal(releaseTitle(4, 'Add a thing (#19)'), 'Restore point 4 · Add a thing');
  assert.equal(releaseTitle(1, 'Add (#2) inside'), 'Restore point 1 · Add (#2) inside');
});

test('creators follow renames and only count the first add', () => {
  const raw = [
    '\x01' + sha('1'), '\nA', 'a.txt', 'A', 'web/x.ts',
    '\x01' + sha('2'), '\nR100', 'web/x.ts', 'web/y.ts', 'M', 'a.txt',
    '\x01' + sha('3'), '\nD', 'a.txt',
    '\x01' + sha('4'), '\nA', 'a.txt', 'A', 'b.txt',
    '',
  ].join('\0');
  const c = creatorCommits(raw);
  assert.equal(c.get('web/y.ts'), sha('1'));
  assert.equal(c.get('a.txt'), sha('1'));
  assert.equal(c.get('b.txt'), sha('4'));
});

test('numstat parsing handles renames and binary files', () => {
  const raw = ['3\t1\tweb/a.ts', '-\t-\tdocs/p.png', '2\t0\t', 'old.ts', 'new.ts', ''].join('\0');
  assert.deepEqual(parseNumstat(raw), [
    { path: 'web/a.ts', added: 3, removed: 1 },
    { path: 'docs/p.png', added: null, removed: null },
    { path: 'new.ts', added: 2, removed: 0 },
  ]);
});

test('only files made by the other member are listed, data files grouped', () => {
  const made = { 'web/a.ts': 'jun', 'web/b.ts': 'sung', 'web/public/data/t1.json': 'jun', 'web/public/data/t2.json': 'jun', 'p.png': 'jun' };
  const changes = [
    { path: 'web/b.ts', added: 1, removed: 1 },
    { path: 'web/a.ts', added: 5, removed: 2 },
    { path: 'web/public/data/t1.json', added: 1, removed: 1 },
    { path: 'web/public/data/t2.json', added: 2, removed: 0 },
    { path: 'p.png', added: null, removed: null },
    { path: 'new.ts', added: 9, removed: 0 },
  ];
  const r = otherMemberChanges(changes, (p) => made[p] ?? null, 'sung');
  assert.deepEqual(r.files.map((f) => f.path), ['p.png', 'web/a.ts']);
  assert.deepEqual(r.data, { count: 2, added: 3, removed: 1, binary: 0 });
  const text = otherMemberSection(r);
  assert.match(text, /^`jun` 님이 처음 만든 파일/);
  assert.match(text, /- `web\/a.ts` \+5 −2/);
  assert.match(text, /- `p.png` \(바이너리 파일\)/);
  assert.match(text, /- `web\/public\/data\/` 안의 파일 2개 \+3 −1/);
  assert.equal(otherMemberSection(otherMemberChanges(changes, () => 'sung', 'sung')), '상대가 만든 파일은 이번에 바뀌지 않았어요.');
});

test('release body has the sections in order and keeps private text out', () => {
  const body = releaseBody({
    n: 4,
    repo: 'o/r',
    sha: sha('4'),
    date: '2026-12-23T12:15:51Z',
    maker: 'sung',
    pr: { number: 19, url: 'https://github.com/o/r/pull/19', body: PR_BODY.replace('버튼을', 'https://x.vercel.app 버튼을') },
    changes: { files: [], data: { count: 0 }, creators: [] },
  });
  const heads = body.split('\n').filter((l) => /^## [^n]/.test(l));
  assert.deepEqual(heads, ['## 바뀐 내용', '## 상대가 만든 파일에서 바뀐 것', '## 이 지점으로 돌아가는 방법']);
  assert.match(body.split('\n')[0], /^복원 지점 4번이에요\. 2026년 12월 23일 21:15 \(KST\), `sung` 님이 만들었어요\. PR \[#19\]/);
  assert.doesNotMatch(body, /vercel|<!--|Closes #42|@sung/);
  assert.match(body, /back-to\.mjs 4/);
  assert.match(body, /CONTRIBUTING\.md#9-되돌리기-복원-지점/);
  const withShots = releaseBody({
    n: 1, repo: 'o/r', sha: sha('1'), date: '2026-12-23T00:00:00Z', maker: 'jun',
    pr: { number: 2, url: 'u', body: '## What and why\nx\n## Screenshots\n![a](b.png)\n' },
    changes: { files: [], data: { count: 0 }, creators: [] },
  });
  assert.match(withShots, /## 화면\n\n!\[a\]\(b\.png\)/);
});

test('options', () => {
  assert.deepEqual(parseArgs(['--dry-run', '--only', '3']), { dryRun: true, only: 3 });
  assert.deepEqual(parseArgs(['--only=2']), { dryRun: false, only: 2 });
  assert.throws(() => parseArgs(['--only', 'x']), /point number/);
  assert.throws(() => parseArgs(['--force']), /Unknown option/);
});

// A fake git + gh: three points. `drafts` are releases only the repository members can see.
function fakes({ tags = { 'restore-1': sha('1') }, releases = ['restore-1'], drafts = [], failCreate = null, subject = null, prs = {} } = {}) {
  const calls = [];
  const remoteTags = { ...tags };
  const git = (args) => {
    const [cmd] = args;
    if (cmd === 'rev-parse') return 'ok';
    if (cmd === 'rev-list') return [sha('0'), START_COMMIT, sha('2'), sha('3')].join('\n');
    if (cmd === 'log') return '';
    if (cmd === 'show') return [args.at(-1), '2026-12-23T12:00:00Z', subject ?? `Change ${args.at(-1)[0]}`, ''].join('\0');
    if (cmd === 'diff-tree') return '';
    throw new Error(`unexpected git ${args.join(' ')}`);
  };
  const gh = (args) => {
    calls.push(args);
    if (args[0] === 'api') {
      const path = args.find((a) => a.startsWith('repos/'));
      if (path.includes('matching-refs')) {
        return Object.entries(remoteTags).map(([t, s]) => `refs/tags/${t}\tcommit\t${s}`).join('\n');
      }
      if (path.includes('/releases')) return [...releases, ...(args.at(-1).includes('select(.draft | not)') ? [] : drafts)].join('\n');
      if (path.endsWith('/git/refs')) {
        const [ref, to] = args.filter((a) => /^(ref|sha)=/.test(a)).map((a) => a.slice(4));
        remoteTags[ref.replace('refs/tags/', '')] = to;
        return '';
      }
      if (path.endsWith('/pulls')) return '[]';
      if (path.includes('/pulls/')) return JSON.stringify(prs[path.split('/').at(-1)]);
      if (path.includes('/git/ref/tags/')) return `commit\t${remoteTags[path.split('/').at(-1)]}`;
      if (path.includes('/commits/')) return 'sung';
    }
    if (args[0] === 'release') {
      const tag = args[2];
      if (tag === failCreate) throw new Error('HTTP 500');
      if (args.includes('--target')) remoteTags[tag] = args[args.indexOf('--target') + 1];
      return '';
    }
    throw new Error(`unexpected gh ${args.join(' ')}`);
  };
  return { git, gh, calls, env: { GITHUB_REPOSITORY: 'o/r' } };
}

const quiet = { log: () => {}, err: () => {} };

test('run creates the missing points in order, newest marked latest', () => {
  const f = fakes({ tags: { 'restore-1': START_COMMIT } });
  assert.equal(run([], { ...f, ...quiet }), 0);
  const creates = f.calls.filter((c) => c[0] === 'release');
  assert.deepEqual(creates.map((c) => [c[2], c.includes('--latest'), c.includes('--latest=false')]), [
    ['restore-2', false, true],
    ['restore-3', true, false],
  ]);
  assert.ok(creates.every((c) => c.includes('--notes-file') && c.includes('--target')));
});

test('run with a tag but no release only adds the release', () => {
  const f = fakes({ tags: { 'restore-1': START_COMMIT, 'restore-2': sha('2') }, releases: ['restore-1'] });
  assert.equal(run(['--only', '2'], { ...f, ...quiet }), 0);
  const [create] = f.calls.filter((c) => c[0] === 'release');
  assert.equal(create[2], 'restore-2');
  assert.ok(create.includes('--verify-tag') && !create.includes('--target'));
});

test('a draft does not count as a saved point: it is published', () => {
  const f = fakes({ tags: { 'restore-1': START_COMMIT, 'restore-2': sha('2') }, releases: ['restore-1'], drafts: ['restore-2'] });
  assert.equal(run(['--only', '2'], { ...f, ...quiet }), 0);
  assert.deepEqual(f.calls.filter((c) => c[0] === 'release').map((c) => c[2]), ['restore-2']);
});

test('a published release without its tag only gets the tag back', () => {
  const f = fakes({ tags: { 'restore-1': START_COMMIT }, releases: ['restore-1', 'restore-2'] });
  assert.equal(run(['--only', '2'], { ...f, ...quiet }), 0);
  assert.equal(f.calls.filter((c) => c[0] === 'release').length, 0);
  assert.ok(f.calls.some((c) => c.includes('repos/o/r/git/refs') && c.includes('ref=refs/tags/restore-2') && c.includes(`sha=${sha('2')}`)));
});

test('a number in the commit subject counts only when that PR was merged as this commit', () => {
  const pr = (extra) => ({ number: 99, title: 'From the PR', html_url: 'https://github.com/o/r/pull/99', body: '## What and why\nCopied text', ...extra });
  const textOf = (p) => {
    const f = fakes({ tags: { 'restore-1': START_COMMIT }, subject: 'Fix typo (#99)', prs: { 99: p } });
    const out = [];
    assert.equal(run(['--dry-run', '--only', '2'], { ...f, log: (m) => out.push(m), err: () => {} }), 0);
    return out.join('\n');
  };
  assert.match(textOf(pr({ merged_at: '2026-12-23T12:00:00Z', merge_commit_sha: sha('2') })), /From the PR[\s\S]*Copied text/);
  for (const other of [pr({ merged_at: null, merge_commit_sha: sha('2') }), pr({ merged_at: '2026-12-23T12:00:00Z', merge_commit_sha: sha('8') })]) {
    const text = textOf(other);
    assert.match(text, /Title: Restore point 2 · Fix typo/);
    assert.doesNotMatch(text, /From the PR|Copied text|pull\/99/);
  }
});

test('run stops before creating anything when a tag does not match', () => {
  const f = fakes({ tags: { 'restore-1': sha('9') } });
  const errs = [];
  assert.equal(run([], { ...f, log: () => {}, err: (m) => errs.push(m) }), 1);
  assert.equal(f.calls.filter((c) => c[0] === 'release').length, 0);
  assert.match(errs.join('\n'), /Nothing was created/);
});

test('run goes on after a failed point and exits 1', () => {
  const f = fakes({ tags: { 'restore-1': START_COMMIT }, failCreate: 'restore-2' });
  const errs = [];
  assert.equal(run([], { ...f, log: () => {}, err: (m) => errs.push(m) }), 1);
  assert.deepEqual(f.calls.filter((c) => c[0] === 'release').map((c) => c[2]), ['restore-2', 'restore-3']);
  assert.match(errs.join('\n'), /point 2 \(restore-2\) failed: HTTP 500/);
});

test('dry run writes nothing', () => {
  const f = fakes({ tags: {}, releases: [] });
  const out = [];
  assert.equal(run(['--dry-run'], { ...f, log: (m) => out.push(m), err: () => {} }), 0);
  assert.equal(f.calls.filter((c) => c[0] === 'release').length, 0);
  assert.match(out.join('\n'), /Title: Restore point 3 · Change 3/);
});
