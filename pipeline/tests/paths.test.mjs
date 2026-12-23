// isInside: the shared check that keeps outputs out of the repository and the data. Temporary folders only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isInside } from "../paths.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "paths-test-"));

test("inside, outside, the folder itself and paths that do not exist yet", () => {
  const t = scratch();
  try {
    const repo = join(t, "repo");
    mkdirSync(join(repo, "web"), { recursive: true });
    assert.equal(isInside(repo, repo), true);
    assert.equal(isInside(join(repo, "web", "new", "out.json"), repo), true);
    assert.equal(isInside(join(t, "repo2", "out.json"), repo), false);
    assert.equal(isInside(join(repo, "..", "other"), repo), false);
    assert.equal(isInside(t, repo), false);
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
});

test("a folder in the repository whose name starts with '..' is inside", () => {
  const t = scratch();
  try {
    const repo = join(t, "repo");
    mkdirSync(join(repo, "..data"), { recursive: true });
    assert.equal(isInside(join(repo, "..data", "out.json"), repo), true);
    assert.equal(isInside(join(repo, "..new", "out.json"), repo), true);
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
});

test("a path that reaches the repository through a junction or link is inside", () => {
  const t = scratch();
  try {
    const repo = join(t, "repo");
    mkdirSync(join(repo, "web"), { recursive: true });
    const via = join(t, "via");
    symlinkSync(repo, via, process.platform === "win32" ? "junction" : "dir");
    assert.equal(isInside(join(via, "web", "out.json"), repo), true);
    assert.equal(isInside(join(via, "new", "deeper", "out.json"), repo), true);
    assert.equal(isInside(join(repo, "web"), via), true);
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
});
