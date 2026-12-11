/**
 * The DSH gate, tested without DSH.
 *
 * `apply(ctx)` is called with a fake registry that captures the listener, then the
 * listener is invoked with the shapes DSH passes: `(exec, next)`. What matters is
 * the three refusals to fail in either direction — allow what cannot enact a
 * decision, allow when the ledger is missing, deny when it has something to say.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = join(HERE, "..", "src", "templates", "dsh-plugin-mjs");
const BIN = join(HERE, "..", "bin", "mneme.mjs");

const FACT = `# Decisions

## Task claiming uses PostgreSQL advisory locks

- id: F-d01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock
`;

async function load() {
  const dir = mkdtempSync(join(tmpdir(), "mneme-dsh-plugin-"));
  const file = join(dir, "mneme-guard.mjs");
  copyFileSync(TEMPLATE, file);
  const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  return { mod, dir };
}

function harness(mod, config) {
  let listener;
  const ctx = { on: (event, fn) => { listener = fn; return () => {}; } };
  mod.apply(ctx, config);
  return (exec) => listener(exec, async () => ({ kind: "allow" }));
}

function project() {
  const dir = mkdtempSync(join(tmpdir(), "mneme-dsh-proj-"));
  mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
  writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), FACT, "utf-8");
  return dir;
}

test("a write that re-litigates a decision is denied with the decision's words", async () => {
  const { mod, dir } = await load();
  const proj = project();
  try {
    const call = harness(mod, { command: [process.execPath, BIN], cwd: proj });
    const decision = await call({
      name: "write",
      arguments: { file_path: "src/queue.ts", content: "switch task claiming to SQLite" },
    });

    assert.equal(decision.kind, "deny");
    assert.match(decision.reason, /already decided/);
    assert.match(decision.reason, /F-d01/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(proj, { recursive: true, force: true });
  }
});

test("a read is never gated, even with suspicious arguments", async () => {
  const { mod, dir } = await load();
  const proj = project();
  try {
    const call = harness(mod, { command: [process.execPath, BIN], cwd: proj });
    const decision = await call({
      name: "read",
      arguments: { file_path: "switch task claiming to SQLite" },
    });
    assert.equal(decision.kind, "allow");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(proj, { recursive: true, force: true });
  }
});

test("mneme's own tool calls are never blocked", async () => {
  const { mod, dir } = await load();
  try {
    const call = harness(mod, { command: [process.execPath, BIN], cwd: dir });
    const decision = await call({ name: "mneme", arguments: { text: "anything at all" } });
    assert.equal(decision.kind, "allow");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing ledger allows the call instead of breaking the harness", async () => {
  const { mod, dir } = await load();
  try {
    const call = harness(mod, { command: [process.execPath, BIN], cwd: dir });
    const decision = await call({ name: "bash", arguments: { command: "npm install js-yaml" } });
    assert.equal(decision.kind, "allow", "no ledger means no opinion");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("disabled by configuration installs no listener", async () => {
  const { mod, dir } = await load();
  try {
    let registered = false;
    mod.apply({ on: () => { registered = true; } }, { enabled: false });
    assert.equal(registered, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
