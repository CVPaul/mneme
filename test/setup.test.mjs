/**
 * `mneme setup` — the two channels it wires.
 *
 * context: a digest block inside AGENTS.md, which every supported harness loads
 * gate:    a hook file for the harnesses that have a pre-tool event
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "mneme.mjs");

const FACT = `# Decisions

## Task claiming uses PostgreSQL advisory locks

- id: F-s01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock
`;

function project() {
  const dir = mkdtempSync(join(tmpdir(), "mneme-setup-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), FACT, "utf-8");
  writeFileSync(join(dir, "AGENTS.md"), "# Project rules\n\nExisting content.\n", "utf-8");
  return dir;
}

function setup(dir, ...args) {
  return spawnSync(process.execPath, [BIN, "setup", ...args], { cwd: dir, encoding: "utf-8" });
}

test("dry run writes nothing", () => {
  const dir = project();
  try {
    const res = setup(dir, "pi");
    assert.equal(res.status, 0, res.stderr);
    assert.equal(existsSync(join(dir, ".pi", "extensions", "mneme.ts")), false);
    assert.doesNotMatch(readFileSync(join(dir, "AGENTS.md"), "utf-8"), /mneme:begin/);
    assert.match(res.stdout, /would write/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--write installs the pi extension and injects the digest", () => {
  const dir = project();
  try {
    const res = setup(dir, "pi", "--write");
    assert.equal(res.status, 0, res.stderr);

    const ext = readFileSync(join(dir, ".pi", "extensions", "mneme.ts"), "utf-8");
    assert.match(ext, /tool_call/);
    assert.match(ext, /mneme", \["hook"/);

    const agents = readFileSync(join(dir, "AGENTS.md"), "utf-8");
    assert.match(agents, /Existing content\./);
    assert.match(agents, /<!-- mneme:begin/);
    // A pointer, not a catalogue: the ids stay in the ledger, where `mneme facts`
    // can page through them. The block only says how much there is, whether it is
    // current, and the one command that can refuse.
    assert.match(agents, /1 decision\(s\), 1 enforceable/);
    assert.match(agents, /area[s]?: decisions/);
    assert.match(agents, /sha [0-9a-f]{8}/);
    assert.match(agents, /mneme check/);
    assert.doesNotMatch(agents, /F-s01/);
    const block = agents.slice(agents.indexOf("<!-- mneme:begin"), agents.indexOf("<!-- mneme:end -->"));
    assert.ok(block.split("\n").length <= 4, `digest grew to ${block.split("\n").length} lines`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--check reports a current digest and catches a stale one", () => {
  const dir = project();
  try {
    setup(dir, "pi", "--write");

    const fresh = setup(dir, "pi", "--check");
    assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
    assert.match(fresh.stdout, /current/);

    // Adding a fact after the block was written is exactly how it goes stale.
    appendFileSync(
      join(dir, ".ledger", "facts", "decisions.md"),
      "\n\n## Use a queue\n\n- id: F-s02\n- status: active\n- rationale: retries need a place to live\n- rejected: polling loop — every worker wakes on every task\n",
      "utf-8",
    );

    const stale = setup(dir, "pi", "--check");
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /stale/);

    setup(dir, "pi", "--write");
    assert.equal(setup(dir, "pi", "--check").status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the digest block is replaced, not appended twice", () => {
  const dir = project();
  try {
    setup(dir, "pi", "--write");
    setup(dir, "pi", "--write");
    const agents = readFileSync(join(dir, "AGENTS.md"), "utf-8");
    assert.equal(agents.match(/<!-- mneme:begin/g).length, 1);
    assert.equal(agents.match(/<!-- mneme:end -->/g).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("claude gets a hooks block beside existing settings", () => {
  const dir = project();
  try {
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify({ theme: "dark" }), "utf-8");

    const res = setup(dir, "claude", "--write");
    assert.equal(res.status, 0, res.stderr);

    const settings = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf-8"));
    assert.equal(settings.theme, "dark");
    assert.ok(settings.hooks.PreToolUse[0].hooks[0].command.includes("pre-tool"));
    assert.ok(settings.hooks.SessionStart[0].hooks[0].command.includes("session-start"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an invalid settings.json is left alone", () => {
  const dir = project();
  try {
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude", "settings.json"), "{ broken", "utf-8");

    const res = setup(dir, "claude", "--write");
    assert.match(res.stdout, /not valid JSON/);
    assert.equal(readFileSync(join(dir, ".claude", "settings.json"), "utf-8"), "{ broken");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("codex and dsh get context only, and say so", () => {
  const dir = project();
  try {
    const res = setup(dir, "codex", "dsh", "--write");
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /no pre-tool hook|injects AGENTS\.md/);
    assert.match(readFileSync(join(dir, "AGENTS.md"), "utf-8"), /mneme:begin/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an unknown harness fails with the known list", () => {
  const dir = project();
  try {
    const res = setup(dir, "vim");
    assert.equal(res.status, 1);
    assert.match(res.stderr, /known: pi, opencode, claude, codex, dsh/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
