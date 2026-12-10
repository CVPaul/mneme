/**
 * The hook contract, which is what every harness actually talks to.
 *
 * The first case here is a regression test: PowerShell prefixes stdin with a
 * BOM, JSON.parse threw, and the hook fell back to checking the raw JSON
 * envelope — so a harmless `npm run build` was blocked because the envelope
 * contained the word "Bash".
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "mneme.mjs");

const FACT = `# Decisions

## Task claiming uses PostgreSQL advisory locks

- id: F-h01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock
- rejected: in-process mutex — does not survive multiple processes

Row locks are enough.

## Fact metadata is a Markdown bullet list

- id: F-h02
- status: active
- rationale: Metadata must stay readable in a diff
- rejected: JSON metadata block — unreadable in a diff

Bullets, not YAML or JSON.
`;

function project() {
  const dir = mkdtempSync(join(tmpdir(), "mneme-hook-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), FACT, "utf-8");
  return dir;
}

function hook(dir, ...args) {
  return spawnSync(process.execPath, [BIN, "hook", ...args], { cwd: dir, encoding: "utf-8" });
}

function hookWith(dir, stdin, ...args) {
  return spawnSync(process.execPath, [BIN, "hook", ...args], { cwd: dir, encoding: "utf-8", input: stdin });
}

test("session-start prints a budgeted digest", () => {
  const dir = project();
  try {
    const res = hook(dir, "session-start");
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /2 decision\(s\)/);
    assert.match(res.stdout, /F-h01/);
    assert.match(res.stdout, /mneme check/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("session-start --json is machine readable", () => {
  const dir = project();
  try {
    const res = hook(dir, "session-start", "--json");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.event, "session-start");
    assert.equal(parsed.decisions, 2);
    assert.match(parsed.text, /F-h02/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-tool blocks a rejected alternative with exit 2", () => {
  const dir = project();
  try {
    const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "switch claiming to SQLite" } });
    const res = hookWith(dir, payload, "pre-tool");
    assert.equal(res.status, 2, res.stdout);
    assert.match(res.stderr, /F-h01/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-tool allows an unrelated command", () => {
  const dir = project();
  try {
    const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm run build" } });
    assert.equal(hookWith(dir, payload, "pre-tool").status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-tool survives a UTF-8 BOM on stdin", () => {
  const dir = project();
  try {
    const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm run build" } });
    // The envelope mentions "Bash"; if it were ever treated as the proposal the
    // word alone must not block, and with a BOM it used to.
    assert.equal(hookWith(dir, "\uFEFF" + payload, "pre-tool").status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-tool reads the edit body, not the file path", () => {
  const dir = project();
  try {
    const payload = JSON.stringify({
      tool_name: "Write",
      tool_input: { file_path: "src/claim.mjs", content: "use a JSON metadata block for facts" },
    });
    const res = hookWith(dir, payload, "pre-tool");
    assert.equal(res.status, 2, res.stdout);
    assert.match(res.stderr, /F-h02/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-tool allows on an unrecognised payload", () => {
  const dir = project();
  try {
    assert.equal(hookWith(dir, JSON.stringify({ something: { else: 1 } }), "pre-tool").status, 0);
    assert.equal(hookWith(dir, "", "pre-tool").status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-tool --json reports decision and fact", () => {
  const dir = project();
  try {
    const payload = JSON.stringify({ tool_input: { command: "use an in-process mutex" } });
    const res = hookWith(dir, payload, "pre-tool", "--json");
    assert.equal(res.status, 2);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.decision, "block");
    assert.equal(parsed.fact, "F-h01");
    assert.equal(typeof parsed.score, "number");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an unknown event fails loudly", () => {
  const dir = project();
  try {
    const res = hook(dir, "nonsense");
    assert.equal(res.status, 1);
    assert.match(res.stderr, /unknown event/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
