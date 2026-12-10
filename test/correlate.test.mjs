/**
 * `mneme correlate` — the findings have to fire on real problems and stay quiet
 * on near-misses, or the command trains people to ignore it.
 *
 * The first version of this command flagged twelve of eighteen facts as having a
 * "restated rule", including perfectly good options. Those checks were removed
 * rather than tuned; this file pins the behaviour of what survived.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "mneme.mjs");

const CONTRADICTORY = `# Decisions

## Task claiming uses SQLite

- id: F-c01
- status: active
- rationale: Single file, no server to run
- rejected: PostgreSQL advisory locks — needs a server

## Advisors never open their own connections

- id: F-c02
- status: active
- rationale: Pool exhaustion under load
- rejected: SQLite — single-writer lock, and we run four app processes
`;

const TITLE_ONLY = `# Decisions

## Task claiming uses PostgreSQL advisory locks

- id: F-c01
- status: active
- rationale: Row locks serialize claims
- rejected: SQLite — single-writer lock

## Workers are idempotent through a dedupe table

- id: F-c02
- status: active
- rationale: The database is the only thing every worker agrees on
- rejected: exactly-once delivery — the broker cannot promise it
`;

const DUPLICATES = `# Decisions

## Money is stored as integer cents

- id: F-c01
- status: active
- rationale: Two minor units is enough for every currency we accept
- rejected: floating point dollars — rounding shows up in reconciliation

## Money is stored as integer cents in the ledger

- id: F-c02
- status: active
- rationale: Two minor units is enough for every currency that we accept
- rejected: floating point dollars — rounding errors show up in reconciliation
`;

function project(facts) {
  const dir = mkdtempSync(join(tmpdir(), "mneme-correlate-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), facts, "utf-8");
  return dir;
}

function correlate(dir, ...args) {
  return spawnSync(process.execPath, [BIN, "correlate", ...args], { cwd: dir, encoding: "utf-8" });
}

function kinds(dir) {
  const res = correlate(dir, "--json");
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

test("a fact that rejects what another fact's title decides is a contradiction", () => {
  const dir = project(CONTRADICTORY);
  try {
    const { findings } = kinds(dir);
    const found = findings.filter((f) => f.kind === "contradiction");
    assert.equal(found.length, 1, JSON.stringify(findings));
    assert.equal(found[0].a, "F-c02", "the rejecting fact comes first");
    assert.equal(found[0].b, "F-c01");
    assert.match(found[0].detail, /titled/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mentioning a rejected option in another fact's body is not a contradiction", () => {
  const dir = project(TITLE_ONLY);
  try {
    const { findings } = kinds(dir);
    assert.equal(findings.filter((f) => f.kind === "contradiction").length, 0, JSON.stringify(findings));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("two facts covering the same ground are reported as duplicates", () => {
  const dir = project(DUPLICATES);
  try {
    const { findings } = kinds(dir);
    const found = findings.filter((f) => f.kind === "duplicate");
    assert.equal(found.length, 1, JSON.stringify(findings));
    assert.deepEqual([found[0].a, found[0].b].sort(), ["F-c01", "F-c02"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a consistent ledger reports nothing and still exits 0", () => {
  const dir = project(TITLE_ONLY);
  try {
    const { findings } = kinds(dir);
    assert.equal(findings.length, 0, "a clean ledger must not invent findings");
    assert.equal(correlate(dir).status, 0, "findings are proposals, not failures");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
