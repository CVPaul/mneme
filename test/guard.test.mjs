/**
 * `mneme guard` — the checks that run without anybody remembering to run them.
 *
 * The guard exists because `check` only fires when it is called, and on the
 * harnesses without a pre-tool hook nothing calls it. These tests cover the two
 * failures that actually happened while building mneme: a digest left stale
 * after a release, and a decision recorded without the alternatives it rejected.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "mneme.mjs");

const FACT = `# Decisions

## Task claiming uses PostgreSQL advisory locks

- id: F-g01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock
`;

const UNENFORCEABLE = `# Decisions

## Directory layout

- id: F-g02
- status: active
`;

function project(fact = FACT) {
  const dir = mkdtempSync(join(tmpdir(), "mneme-guard-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), fact, "utf-8");
  writeFileSync(join(dir, "AGENTS.md"), "# Project rules\n", "utf-8");
  spawnSync(process.execPath, [BIN, "setup", "--write", "pi"], { cwd: dir, encoding: "utf-8" });
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: "utf-8" });
}

test("guard passes on a fresh ledger", () => {
  const dir = project();
  try {
    const res = run(dir, "guard");
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /ledger is consistent/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("guard fails when the digest is stale, and says what changed", () => {
  const dir = project();
  try {
    const agents = join(dir, "AGENTS.md");
    // A release changes the version in the block without touching a fact, which
    // is exactly how the digest went stale in practice.
    writeFileSync(agents, readFileSync(agents, "utf-8").replace(/mneme \d+\.\d+\.\d+/, "mneme 0.0.1"), "utf-8");
    const res = run(dir, "guard");
    assert.equal(res.status, 1, "a stale digest must not pass");
    assert.match(res.stderr, /digest is stale/);
    assert.match(res.stderr, /mneme setup --write/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("guard fails when a decision records no rejected alternative", () => {
  const dir = project(UNENFORCEABLE);
  try {
    const res = run(dir, "guard");
    assert.equal(res.status, 1);
    assert.match(res.stderr, /F-g02/);
    assert.match(res.stderr, /no rejected alternative/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--git-hook installs a pre-commit hook that refuses an inconsistent ledger", () => {
  const dir = project();
  try {
    spawnSync("git", ["init", "-q"], { cwd: dir, encoding: "utf-8" });
    const first = run(dir, "setup", "--git-hook");
    assert.equal(first.status, 0, first.stderr);

    const hookPath = join(dir, ".git", "hooks", "pre-commit");
    assert.equal(existsSync(hookPath), true, "hook file must exist");
    const hook = readFileSync(hookPath, "utf-8");
    assert.match(hook, /mneme .*guard/);
    assert.match(hook, /--no-verify/);

    // Installing twice must not stack two copies of the guard.
    run(dir, "setup", "--git-hook");
    const twice = readFileSync(hookPath, "utf-8");
    assert.equal(twice.split("BEGIN MNEME GUARD").length - 1, 1, "hook section must be idempotent");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
