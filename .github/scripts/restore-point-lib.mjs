// Pure helpers for restore-point.mjs: numbering, planning and release text.
// No I/O here, so every rule can be unit tested (restore-point.test.mjs).
// Pull request text is treated as plain data: it is only sliced and copied, never run.

// The first restore point: the first merge that added the web app (#13).
// Points are the first-parent commits of main from this commit onward, oldest first,
// so this commit is point 1. Changing it would renumber every point: never change it.
export const START_COMMIT = '5bea252d6ddf1dab71d1e004ec7ea23be3da320d';

export const TAG_PREFIX = 'restore-';
export const DATA_DIR = 'web/public/data/';
export const ADDRESS_NOTE = '(주소는 적지 않아요)';
export const GUIDE_ANCHOR = '9-되돌리기-복원-지점';

export const tagName = (n) => `${TAG_PREFIX}${n}`;

// Numbers the points: `firstParent` is every first-parent commit of main, oldest first.
export function numberPoints(firstParent, start = START_COMMIT) {
  const i = firstParent.findIndex((sha) => sha === start || (start.length < 40 && sha.startsWith(start)));
  if (i < 0) throw new Error(`The start commit ${start.slice(0, 7)} is not on the first-parent history of main.`);
  return firstParent.slice(i).map((sha, k) => ({ n: k + 1, sha }));
}

// Decides what to create. `tags` maps tag name -> commit sha, `releases` is a set of tag names.
// Returns { errors } when any restore tag points somewhere its number does not say:
// then nothing may be created at all. Otherwise { items }, one per point that needs work.
export function planPoints(points, tags, releases) {
  const errors = [];
  const bySha = new Map(points.map((p) => [p.n, p.sha]));
  for (const [name, sha] of tags) {
    const m = /^restore-(\d+)$/.exec(name);
    if (!m) continue;
    const n = Number(m[1]);
    const want = bySha.get(n);
    if (!want) errors.push(`Tag ${name} exists (${sha.slice(0, 7)}), but main has no point ${n}.`);
    else if (want !== sha) {
      errors.push(`Tag ${name} points to ${sha.slice(0, 7)}, but point ${n} is ${want.slice(0, 7)}.`);
    }
  }
  if (errors.length) return { errors };
  const newest = points.length ? points[points.length - 1].n : 0;
  const items = [];
  for (const p of points) {
    const name = tagName(p.n);
    const hasTag = tags.has(name);
    const hasRelease = releases.has(name);
    if (hasTag && hasRelease) continue;
    items.push({ ...p, tag: name, createTag: !hasTag, createRelease: !hasRelease, latest: p.n === newest });
  }
  return { items };
}

// ---------- Markdown helpers ----------

export function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
}

const VERCEL = String.raw`(?:https?:\/\/)?(?:[a-z0-9-]+\.)*[a-z0-9-]+\.vercel\.app(?::\d+)?(?:\/[^\s)\]>"'<]*)?`;

// Replaces every *.vercel.app address (markdown links, autolinks and bare text).
export function removeAddresses(text) {
  return text
    .replace(new RegExp(String.raw`\[([^\]]*)\]\(\s*${VERCEL}\s*\)`, 'gi'), `$1 ${ADDRESS_NOTE}`)
    .replace(new RegExp(String.raw`<${VERCEL}>`, 'gi'), ADDRESS_NOTE)
    .replace(new RegExp(VERCEL, 'gi'), ADDRESS_NOTE);
}

// "@name" would notify that person again: shows the name as code instead. Code and scoped packages (@types/node) stay as they are.
export function quietMentions(text) {
  return text.replace(/```[\s\S]*?```|`[^`\n]*`|(^|[^\w`/@])@([A-Za-z\d](?:[A-Za-z\d-]*[A-Za-z\d])?)(?![\w/-])/gm, (all, before, name) =>
    name ? `${before}\`${name}\`` : all,
  );
}

const FENCE = /^\s*(```|~~~)/;

// Returns the body of a `## <heading>` section (up to the next level-1 or level-2 heading),
// or null when the heading is missing. Headings inside code fences are ignored.
export function extractSection(markdown, heading) {
  const lines = (markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const want = heading.trim().toLowerCase();
  let inFence = false;
  let start = -1;
  const out = [];
  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    const h = !inFence && /^(#{1,2})\s+(.*?)\s*#*\s*$/.exec(line);
    if (start < 0) {
      if (h && h[1] === '##' && h[2].trim().toLowerCase() === want) start = 1;
      continue;
    }
    if (h) break;
    out.push(line);
  }
  return start < 0 ? null : out.join('\n');
}

// Moves every heading one level lower (## -> ###), outside code fences.
export function demoteHeadings(text) {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (FENCE.test(line)) inFence = !inFence;
      if (!inFence && /^#{1,5}\s/.test(line)) return `#${line}`;
      return line;
    })
    .join('\n');
}

const CLOSES_LINE = /^\s*(?:[-*]\s+)?(?:closes|fixes|resolves)\s*#\d*(?:\s*,?\s*(?:and\s+)?(?:(?:closes|fixes|resolves)\s*)?#\d+)*\s*\.?\s*$/i;
const TRAILER_LINE = /^\s*🤖\s*Generated with \[Claude Code\]/;

// Cleans a PR section: comments, `Closes #…` lines, tool trailers, addresses, @mentions, extra blank lines.
export function cleanSection(text) {
  const kept = stripHtmlComments(text ?? '')
    .split('\n')
    .filter((line) => !CLOSES_LINE.test(line) && !TRAILER_LINE.test(line))
    .map((line) => line.replace(/\s+$/, ''));
  return quietMentions(removeAddresses(kept.join('\n')))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- Dates and titles ----------

// "2026년 12월 23일 21:15 (KST)" for an ISO date. Korea has no daylight saving time.
export function formatKst(iso) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) throw new Error(`Bad date: ${iso}`);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} (KST)`;
}

export function cleanTitle(title) {
  return removeAddresses(String(title).replace(/\s*\(#\d+\)\s*$/, '').trim());
}

export function releaseTitle(n, title) {
  return `Restore point ${n} · ${cleanTitle(title)}`;
}

// ---------- Files changed in files the other member made ----------

// `changes`: [{ path, added, removed }] (added/removed are null for binary files).
// `creatorOf(path)`: GitHub login of the person who first added the path on main, or null.
// Returns the changes in files made by someone other than `maker`, data files grouped.
export function otherMemberChanges(changes, creatorOf, maker) {
  const files = [];
  const data = { count: 0, added: 0, removed: 0, binary: 0 };
  const creators = new Set();
  for (const c of changes) {
    const who = creatorOf(c.path);
    if (!who || !maker || who === maker) continue;
    creators.add(who);
    if (c.path.startsWith(DATA_DIR)) {
      data.count += 1;
      if (c.added == null) data.binary += 1;
      data.added += c.added ?? 0;
      data.removed += c.removed ?? 0;
    } else files.push(c);
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, data, creators: [...creators].sort() };
}

const counts = (added, removed) => (added == null ? '(바이너리 파일)' : `+${added} −${removed}`);

export function otherMemberSection(result) {
  const { files, data, creators } = result;
  if (!files.length && !data.count) return '상대가 만든 파일은 이번에 바뀌지 않았어요.';
  const who = creators.map((c) => `\`${c}\``).join(', ');
  const lines = [`${who} 님이 처음 만든 파일 중 이번에 바뀐 파일이에요.`, ''];
  for (const f of files) lines.push(`- \`${f.path}\` ${counts(f.added, f.removed)}`);
  if (data.count) {
    lines.push(`- \`${DATA_DIR}\` 안의 파일 ${data.count}개 +${data.added} −${data.removed}`);
  }
  return lines.join('\n');
}

// ---------- The release body ----------

// info: { n, repo, sha, date, maker, pr: { number, url, body } | null, commitBody, changes }
export function releaseBody(info) {
  const short = info.sha.slice(0, 7);
  const commitUrl = `https://github.com/${info.repo}/commit/${info.sha}`;
  const who = info.maker ? `\`${info.maker}\` 님이` : '알 수 없는 사람이';
  const prRef = info.pr ? `PR [#${info.pr.number}](${info.pr.url}) · ` : '';
  const parts = [
    `복원 지점 ${info.n}번이에요. ${formatKst(info.date)}, ${who} 만들었어요. ${prRef}커밋 [\`${short}\`](${commitUrl})`,
  ];

  const what = info.pr ? extractSection(info.pr.body, 'What and why') : null;
  let changed = what == null ? '' : demoteHeadings(cleanSection(what));
  if (!changed && !info.pr) changed = demoteHeadings(cleanSection(info.commitBody ?? ''));
  parts.push('## 바뀐 내용', changed || (info.pr ? 'PR에 설명이 없어요.' : 'PR 없이 들어온 변경이에요.'));

  parts.push('## 상대가 만든 파일에서 바뀐 것', otherMemberSection(info.changes));

  const shots = info.pr ? extractSection(info.pr.body, 'Screenshots') : null;
  const shotsText = shots == null ? '' : demoteHeadings(cleanSection(shots));
  if (shotsText) parts.push('## 화면', shotsText);

  const guide = `https://github.com/${info.repo}/blob/main/CONTRIBUTING.md#${GUIDE_ANCHOR}`;
  const undo = info.pr
    ? `- 이 변경 하나만 되돌리기: [PR #${info.pr.number}](${info.pr.url}) 아래쪽의 \`Revert\` 버튼으로 새 PR을 만들어 합쳐요.`
    : `- 이 변경 하나만 되돌리기: 새 브랜치에서 \`git revert ${short}\` 명령으로 되돌리는 커밋을 만들고 PR을 열어요.`;
  parts.push(
    '## 이 지점으로 돌아가는 방법',
    [
      undo,
      `- 이 지점의 상태 전체로 돌아가기: 이슈와 새 브랜치를 만들고 \`node .github/scripts/back-to.mjs ${info.n}\` 명령을 실행한 뒤 PR을 열어요.`,
      `- 자세한 방법: [CONTRIBUTING.md 9. 되돌리기 (복원 지점)](${guide})`,
    ].join('\n'),
  );
  return `${parts.join('\n\n')}\n`;
}

// ---------- Parsing git output ----------

// Parses `git log --first-parent --reverse -M --name-status -z --format=%x01%H`.
// Returns path -> sha of the commit that first added it, following renames.
export function creatorCommits(raw) {
  const creator = new Map();
  let sha = null;
  const tokens = raw.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    let t = tokens[i];
    if (t.includes('\x01')) {
      sha = t.slice(t.indexOf('\x01') + 1).trim();
      continue;
    }
    t = t.replace(/^\n+/, '');
    if (!t) continue;
    const status = t[0];
    if (status === 'R' || status === 'C') {
      const from = tokens[i + 1];
      const to = tokens[i + 2];
      i += 2;
      if (!creator.has(to)) creator.set(to, creator.get(from) ?? sha);
    } else {
      const path = tokens[i + 1];
      i += 1;
      if (status === 'A' && !creator.has(path)) creator.set(path, sha);
    }
  }
  return creator;
}

// Parses `git diff-tree -r -M --numstat -z <parent> <sha>`.
export function parseNumstat(raw) {
  const out = [];
  const tokens = raw.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (!t) continue;
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(t);
    if (!m) continue;
    let path = m[3];
    if (path === '') {
      path = tokens[i + 2]; // rename: "a\tb\t" NUL old NUL new
      i += 2;
    }
    out.push({ path, added: m[1] === '-' ? null : Number(m[1]), removed: m[2] === '-' ? null : Number(m[2]) });
  }
  return out;
}
