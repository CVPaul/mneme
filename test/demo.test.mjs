/**
 * `mneme demo` — the first command a stranger runs.
 *
 * It has to work with nothing installed, it has to show a refusal, and it has to
 * fail when the matcher stops refusing. A demo that always passes is a demo that
 * lies, so the self-check is part of the contract.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "mneme.mjs");

test("demo refuses two proposals and allows one", () => {
  const res = spawnSync(process.execPath, [BIN, "demo"], { encoding: "utf-8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /exit 2/);
  assert.match(res.stdout, /exit 0/);
  assert.match(res.stdout, /blocked by F-demo02/);
  assert.match(res.stdout, /blocked by F-demo01/);
  assert.match(res.stdout, /2 of 3 proposals were refused/);
});

test("demo needs no dolt, no bd, no git", () => {
  const res = spawnSync(process.execPath, [BIN, "demo"], {
    encoding: "utf-8",
    env: { ...process.env, PATH: "", Path: "" },
  });
  assert.equal(res.status, 0, res.stderr);
});
