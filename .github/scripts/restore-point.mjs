#!/usr/bin/env node
// Saves numbered restore points: one tag `restore-<n>` and one GitHub Release per merge to main.
// Run by .github/workflows/restore-point.yml after every push to main. See CONTRIBUTING.md, section 9.
//
//   node .github/scripts/restore-point.mjs [--dry-run] [--only <n>]
//
// It only creates what is missing, oldest first, so a missed run is repaired by the next one.
// It never moves, edits or deletes a tag or a release. If a restore tag points to another commit
// than its number says, it stops before creating anything.
// When you run it by hand, run `git fetch origin main` first: it numbers what origin/main shows here.
// Uses only Node built-ins and the `git` and `gh` programs, called without a shell.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  creatorCommits,
  numberPoints,
  otherMemberChanges,
  parseNumstat,
  planPoints,
  releaseBody,
  releaseTitle,
} from './restore-point-lib.mjs';

const MAX = 64 * 1024 * 1024;

export function realRunner(cwd = process.cwd()) {
  const run = (cmd, args) => execFileSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: MAX, stdio: ['ignore', 'pipe', 'pipe'] });
  return { git: (args) => run('git', args), gh: (args) => run('gh', args) };
}

export function parseArgs(argv) {
  const opts = { dryRun: false, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--only' || a.startsWith('--only=')) {
      const v = a.includes('=') ? a.slice(7) : argv[(i += 1)];
      if (!/^[1-9]\d*$/.test(v ?? '')) throw new Error('--only needs a point number, for example --only 4');
      opts.only = Number(v);
    } else throw new Error(`Unknown option: ${a}`);
  }
  return opts;
}

function mainRef(git) {
  try {
    git(['rev-parse', '--verify', '-q', 'refs/remotes/origin/main']);
    return 'origin/main';
  } catch {
    return 'HEAD';
  }
}

function repoName(gh, env) {
  if (env.GITHUB_REPOSITORY) return env.GITHUB_REPOSITORY;
  return gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();
}

// tag name -> commit sha, for every restore-* tag on GitHub (annotated tags are followed).
function remoteTags(gh, repo) {
  const out = gh(['api', '--paginate', `repos/${repo}/git/matching-refs/tags/restore-`, '--jq', '.[] | [.ref, .object.type, .object.sha] | @tsv']);
  const tags = new Map();
  for (const line of out.split('\n').filter(Boolean)) {
    const [ref, type, sha] = line.split('\t');
    tags.set(ref.replace(/^refs\/tags\//, ''), type === 'tag' ? derefTag(gh, repo, sha) : sha);
  }
  return tags;
}

function derefTag(gh, repo, sha) {
  let cur = sha;
  for (let i = 0; i < 5; i += 1) {
    const [type, next] = gh(['api', `repos/${repo}/git/tags/${cur}`, '--jq', '[.object.type, .object.sha] | @tsv']).trim().split('\t');
    if (type !== 'tag') return next;
    cur = next;
  }
  return cur;
}

// Published releases only. GitHub turns a release into a draft when its tag is deleted, and nobody else sees a draft.
function remoteReleases(gh, repo) {
  const out = gh(['api', '--paginate', `repos/${repo}/releases?per_page=100`, '--jq', '.[] | select(.draft | not) | .tag_name']);
  return new Set(out.split('\n').map((s) => s.trim()).filter(Boolean));
}

function tagCommit(gh, repo, tag) {
  const [type, sha] = gh(['api', `repos/${repo}/git/ref/tags/${tag}`, '--jq', '[.object.type, .object.sha] | @tsv']).trim().split('\t');
  return type === 'tag' ? derefTag(gh, repo, sha) : sha;
}

// Collects everything the release text needs for one point.
export function gatherInfo({ git, gh }, repo, point, ctx) {
  const [sha, date, subject, ...rest] = git(['show', '-s', '--format=%H%x00%cI%x00%s%x00%b', point.sha]).split('\0');
  const login = ctx.login(sha);

  let pr = null;
  try {
    const pulls = JSON.parse(gh(['api', `repos/${repo}/commits/${sha}/pulls`]));
    pr = pulls.find((p) => p.merge_commit_sha === sha) ?? pulls.find((p) => p.merged_at) ?? null;
  } catch {
    pr = null;
  }
  if (!pr) {
    const m = /\(#(\d+)\)\s*$/.exec(subject);
    if (m) {
      try {
        // The number is only text in the commit subject: use the PR only if it was merged as this very commit.
        const p = JSON.parse(gh(['api', `repos/${repo}/pulls/${m[1]}`]));
        pr = p.merged_at && p.merge_commit_sha === sha ? p : null;
      } catch {
        pr = null;
      }
    }
  }

  const changes = parseNumstat(git(['diff-tree', '-r', '-M', '--numstat', '-z', `${sha}^`, sha]));
  const creatorOf = (path) => {
    const c = ctx.creators.get(path);
    return c ? ctx.login(c) : null;
  };
  const other = otherMemberChanges(changes, creatorOf, login);
  const info = {
    n: point.n,
    repo,
    sha,
    date,
    maker: login,
    pr: pr ? { number: pr.number, url: pr.html_url, body: pr.body ?? '' } : null,
    commitBody: rest.join('\0').trim(),
    changes: other,
  };
  return { title: releaseTitle(point.n, pr ? pr.title : subject), body: releaseBody(info) };
}

export function run(argv, { git, gh, env = process.env, log = console.log, err = console.error } = realRunner()) {
  const opts = parseArgs(argv);
  const repo = repoName(gh, env);
  const ref = mainRef(git);
  const firstParent = git(['rev-list', '--first-parent', '--reverse', ref]).split('\n').filter(Boolean);
  const points = numberPoints(firstParent);
  if (opts.only != null && !points.some((p) => p.n === opts.only)) {
    throw new Error(`There is no point ${opts.only}: main has ${points.length} points.`);
  }

  const plan = planPoints(points, remoteTags(gh, repo), remoteReleases(gh, repo));
  if (plan.errors) {
    for (const e of plan.errors) err(`ERROR: ${e}`);
    err('Stopped: a restore tag does not match main. Nothing was created. Ask the project owner; never move a restore tag.');
    return 1;
  }
  let items = plan.items;
  if (opts.only != null) items = items.filter((p) => p.n === opts.only);
  if (!items.length) {
    log(`Nothing to do: ${opts.only != null ? `point ${opts.only} is` : `all ${points.length} points are`} already saved.`);
    return 0;
  }

  // Path -> commit that first added it on main (follows renames); commit -> GitHub login.
  const creators = creatorCommits(git(['log', '--first-parent', '--reverse', '-M', '--name-status', '-z', '--format=%x01%H', ref]));
  const logins = new Map();
  const login = (sha) => {
    if (!logins.has(sha)) {
      let l = null;
      try {
        l = gh(['api', `repos/${repo}/commits/${sha}`, '--jq', '.author.login // ""']).trim() || null;
      } catch {
        l = null;
      }
      logins.set(sha, l);
    }
    return logins.get(sha);
  };

  const work = opts.dryRun ? null : mkdtempSync(join(tmpdir(), 'restore-point-'));
  let failed = 0;
  try {
    for (const item of items) {
      const what = [item.createTag ? 'tag' : null, item.createRelease ? 'release' : null].filter(Boolean).join(' + ');
      try {
        const { title, body } = gatherInfo({ git, gh }, repo, item, { creators, login });
        if (opts.dryRun) {
          log(`===== ${item.tag} (${item.sha.slice(0, 7)}): would create ${what}${item.latest ? ', marked latest' : ''}`);
          log(`Title: ${title}\n`);
          log(body);
          continue;
        }
        if (item.createRelease) {
          const notes = join(work, `${item.tag}.md`);
          writeFileSync(notes, body, 'utf8');
          const args = ['release', 'create', item.tag, '--repo', repo, '--title', title, '--notes-file', notes, item.latest ? '--latest' : '--latest=false'];
          args.push(...(item.createTag ? ['--target', item.sha] : ['--verify-tag']));
          gh(args);
        } else {
          gh(['api', `repos/${repo}/git/refs`, '-f', `ref=refs/tags/${item.tag}`, '-f', `sha=${item.sha}`]);
        }
        const actual = tagCommit(gh, repo, item.tag);
        if (actual !== item.sha) throw new Error(`after creating, ${item.tag} points to ${actual.slice(0, 7)}, not ${item.sha.slice(0, 7)}. Do not move it; tell the project owner.`);
        log(`Created ${what} for ${item.tag} (${item.sha.slice(0, 7)}): ${title}`);
      } catch (e) {
        failed += 1;
        err(`ERROR: point ${item.n} (${item.tag}) failed: ${(e.stderr || e.message || String(e)).toString().trim()}`);
      }
    }
  } finally {
    if (work) rmSync(work, { recursive: true, force: true });
  }
  if (failed) {
    err(`${failed} point(s) failed. The others were saved. The next run tries the missing ones again.`);
    return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (e) {
    console.error(`ERROR: ${e.message}`);
    process.exitCode = 1;
  }
}

