/**
 * CLI surface tests.
 *
 * Every case spawns the real binary against a throwaway project, because the
 * failures this catches (a command that exits 0 while doing nothing, a missing
 * argument, a proposal that writes itself without review) only appear in the
 * process boundary.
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

- id: F-t01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock
- rejected: in-process mutex — does not survive multiple processes

Row locks are enough for our concurrency.
`;

function project(facts = FACT) {
  const dir = mkdtempSync(join(tmpdir(), "mneme-test-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  if (facts) writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), facts, "utf-8");
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: "utf-8" });
}

test("check exits 2 on a rejected alternative", () => {
  const dir = project();
  try {
    const res = run(dir, "check", "switch task claiming to SQLite");
    assert.equal(res.status, 2, res.stderr);
    assert.match(res.stdout, /CONFLICT/);
    assert.match(res.stdout, /F-t01/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check exits 0 on an unrelated proposal", () => {
  const dir = project();
  try {
    const res = run(dir, "check", "add a metrics endpoint");
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /No contradiction/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check exits 1 with no text", () => {
  const dir = project();
  try {
    assert.equal(run(dir, "check").status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check --json is valid JSON with the conflict id", () => {
  const dir = project();
  try {
    const res = run(dir, "check", "--json", "use an in-process mutex for claiming");
    assert.equal(res.status, 2, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.clean, false);
    assert.equal(parsed.conflicts[0].id, "F-t01");
    assert.equal(typeof parsed.conflicts[0].score, "number");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("facts --ids lists the entry id", () => {
  const dir = project();
  try {
    const res = run(dir, "facts", "--ids");
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /F-t01/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("audit exits 1 when a decision has no rejected alternative", () => {
  const dir = project(`# Rules

## Prefer small functions

- id: F-t02
- status: active

Keep functions short.
`);
  try {
    const res = run(dir, "audit", "--json");
    assert.equal(res.status, 1, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.unenforceable, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("audit exits 0 when every decision is enforceable", () => {
  const dir = project();
  try {
    const res = run(dir, "audit", "--json");
    assert.equal(res.status, 0, res.stderr);
    assert.equal(JSON.parse(res.stdout).enforceable, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("propose --from + review --approve writes the fact", () => {
  const dir = project();
  try {
    const draft = join(dir, "draft.md");
    writeFileSync(
      draft,
      `## Money is stored as integer cents

- id: F-t03
- status: active

No floating point.
`,
      "utf-8",
    );

    const proposed = run(dir, "propose", "--file=decisions", `--from=${draft}`, "--reason=Verified in reconciliation");
    assert.equal(proposed.status, 0, proposed.stderr + proposed.stdout);
    const id = proposed.stdout.match(/(p-[a-z0-9]+)/)?.[1];
    assert.ok(id, `no proposal id in: ${proposed.stdout}`);

    const approved = run(dir, "review", id, "--approve");
    assert.equal(approved.status, 0, approved.stderr + approved.stdout);

    const written = readFileSync(join(dir, ".ledger", "facts", "decisions.md"), "utf-8");
    assert.match(written, /F-t03/);
    assert.ok(existsSync(join(dir, ".ledger", "proposals", `${id}.json`)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("review refuses an unknown proposal", () => {
  const dir = project();
  try {
    assert.notEqual(run(dir, "review", "p-nope", "--approve").status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
