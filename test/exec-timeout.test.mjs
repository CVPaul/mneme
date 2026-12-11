/**
 * `execToolToFile` exists because of a real first-run bug: `mneme init` on a fresh
 * machine took **274 seconds** for a 90-second budget.
 *
 * The cause was not npm being slow. `spawnSync` with piped stdio kills the process
 * it started, but the install's own child (the postinstall that downloads the bd
 * binary) kept the pipe open, so the call blocked long after its timeout had
 * fired. Writing to a file descriptor removes the object that can be held open.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execToolToFile, execTool } from "../src/platform.mjs";

const SLEEPER = (ms) => ["-e", `setTimeout(() => {}, ${ms})`];

test("a timed-out command returns near its budget, not when the process dies", () => {
  const started = Date.now();
  const res = execToolToFile(process.execPath, SLEEPER(10_000), { timeout: 800 });
  const elapsed = Date.now() - started;

  assert.equal(res.ok, false, "a killed command is not a success");
  assert.ok(elapsed < 4_000, `should give up near 800ms, took ${elapsed}ms`);
});

test("output written before the timeout is still readable", () => {
  const res = execToolToFile(
    process.execPath,
    ["-e", "console.log('the part that got written'); setTimeout(() => {}, 10000)"],
    { timeout: 800 },
  );
  assert.match(res.stdout, /the part that got written/);
});

test("a command that finishes in time keeps its exit code and output", () => {
  const res = execToolToFile(process.execPath, ["-e", "console.log('done')"], { timeout: 10_000 });
  const piped = execTool(process.execPath, ["-e", "console.log('done')"], { timeout: 10_000 });

  assert.equal(res.ok, true);
  assert.equal(res.status, 0, "the exit code survives the file redirect");
  assert.equal(res.stdout, piped.stdout);
});
