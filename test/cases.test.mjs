/**
 * `mneme cases` — the precedents a refusal leaves behind.
 *
 * A case must never change a verdict: it is evidence for a person, not a weight
 * for the matcher. These tests pin both halves — that a refusal is recorded, and
 * that recording one leaves `check` behaving exactly as before.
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

- id: F-k01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock
`;

function project() {
  const dir = mkdtempSync(join(tmpdir(), "mneme-cases-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), FACT, "utf-8");
  writeFileSync(join(dir, "AGENTS.md"), "# rules\n", "utf-8");
  spawnSync(process.execPath, [BIN, "setup", "--write", "pi"], { cwd: dir, encoding: "utf-8" });
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: "utf-8" });
}

test("a refusal writes the proposal's own words to the case file", () => {
  const dir = project();
  try {
    const res = run(dir, "check", "switch task claiming to SQLite");
    assert.equal(res.status, 2, "the proposal is still refused");

    const file = join(dir, ".ledger", "cases", "F-k01.md");
    assert.equal(existsSync(file), true, "a refusal must leave a case");
    const text = readFileSync(file, "utf-8");
    assert.match(text, /switch task claiming to SQLite/);
    assert.match(text, /refused \(1\.00\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the same wording twice is recorded once", () => {
  const dir = project();
  try {
    run(dir, "check", "switch task claiming to SQLite");
    run(dir, "check", "switch task claiming to SQLite");
    const text = readFileSync(join(dir, ".ledger", "cases", "F-k01.md"), "utf-8");
    assert.equal(text.split("switch task claiming to SQLite").length - 1, 1, "no duplicate precedents");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a near miss is recorded too, and reads as not refused", () => {
  const dir = project();
  try {
    // Shares the fact's rationale vocabulary without matching a rejected option:
    // scores 0.237, inside the hint band, so `check` allows it.
    const res = run(dir, "check", "serialize claims with an external queue");
    assert.equal(res.status, 0, "a hint is not a refusal");

    const file = join(dir, ".ledger", "cases", "F-k01.md");
    assert.equal(existsSync(file), true, "the near miss is the one worth keeping");
    const text = readFileSync(file, "utf-8");
    assert.match(text, /hint \(0\.2[0-9]\)/);
    assert.doesNotMatch(text, /refused \(/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("recording a case does not change what check decides", () => {
  const dir = project();
  try {
    const before = run(dir, "check", "switch task claiming to SQLite");
    const after = run(dir, "check", "switch task claiming to SQLite");
    assert.equal(before.status, after.status, "same verdict");
    assert.equal(
      readFileSync(join(dir, ".ledger", "cases", "F-k01.md"), "utf-8").match(/refused \(/g).length,
      1,
      "and one case, not two"
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MNEME_NO_CASES leaves no case files behind", () => {
  const dir = project();
  try {
    spawnSync(process.execPath, [BIN, "check", "switch task claiming to SQLite"], {
      cwd: dir,
      encoding: "utf-8",
      env: { ...process.env, MNEME_NO_CASES: "1" },
    });
    assert.equal(existsSync(join(dir, ".ledger", "cases")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cases --promote prints a proposal command and never writes the fact", () => {
  const dir = project();
  try {
    // Force a hint-band case by hand: the exact wording a check would record.
    mkdirSync(join(dir, ".ledger", "cases"), { recursive: true });
    writeFileSync(
      join(dir, ".ledger", "cases", "F-k01.md"),
      "# F-k01 — Task claiming uses PostgreSQL advisory locks\n\n## 2026-12-11  hint (0.25)\n> cache claim results in an advisory cache\n\n",
      "utf-8"
    );

    const before = readFileSync(join(dir, ".ledger", "facts", "decisions.md"), "utf-8");
    const res = run(dir, "cases", "--promote", "F-k01");
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /mneme propose --action=replace --supersedes=F-k01/);
    assert.match(res.stdout, /general form/, "the human is told to generalise it");

    const after = readFileSync(join(dir, ".ledger", "facts", "decisions.md"), "utf-8");
    assert.equal(after, before, "promotion is printed, never applied");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
