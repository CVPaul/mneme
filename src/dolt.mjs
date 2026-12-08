/**
 * Shared dolt server utilities.
 *
 * Used by both `mneme init` and `mneme server`.
 *
 * Binary is optional: every function degrades gracefully when dolt is not
 * installed, so `mneme doctor` can report the problem instead of crashing.
 */

import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  findPidOnPort,
  hasCommand,
  homeDir,
  isPortOpen,
  isProcessAlive,
  killProcess,
  processName,
  sleep,
  spawnTool,
} from "./platform.mjs";

/**
 * Shared dolt data directory. All projects store their databases here,
 * isolated by database name (e.g. beads_projectA, beads_projectB).
 * One dolt server on port 3307 serves all projects on this machine.
 */
export const DOLT_DATA_DIR =
  process.env.MNEME_DOLT_DATA_DIR || join(homeDir(), ".dolt", "databases");

export const DOLT_PORT = parseInt(process.env.MNEME_DOLT_PORT || "3307", 10);

/** Runtime state (pid files) — separate from the data dir. */
const RUN_DIR = join(homeDir(), ".mneme", "run");
const PID_FILE = join(RUN_DIR, "dolt.json");

export { isPortOpen };

// ── PID tracking ────────────────────────────────────────────────────────────

function writePidFile(pid) {
  try {
    if (!existsSync(RUN_DIR)) mkdirSync(RUN_DIR, { recursive: true });
    writeFileSync(
      PID_FILE,
      JSON.stringify({ pid, port: DOLT_PORT, dataDir: DOLT_DATA_DIR }),
      "utf-8",
    );
  } catch {
    // Non-fatal: process discovery falls back to scanning the port.
  }
}

function readPidFile() {
  if (!existsSync(PID_FILE)) return null;
  try {
    const info = JSON.parse(readFileSync(PID_FILE, "utf-8"));
    return typeof info?.pid === "number" ? info : null;
  } catch {
    return null;
  }
}

function clearPidFile() {
  try {
    rmSync(PID_FILE, { force: true });
  } catch {
    // ignore
  }
}

// ── Discovery ───────────────────────────────────────────────────────────────

/**
 * Find the dolt server process, if any.
 *
 * Order: our own PID file first (cheap and exact), then a port scan so we
 * still notice servers started outside of mneme.
 *
 * @returns {{pid: number, dataDir: string|null, port: number}|null}
 */
export function findDoltProcess() {
  const tracked = readPidFile();
  if (tracked && isProcessAlive(tracked.pid)) {
    return { pid: tracked.pid, dataDir: tracked.dataDir ?? null, port: tracked.port ?? DOLT_PORT };
  }
  if (tracked) clearPidFile();

  const pid = findPidOnPort(DOLT_PORT);
  if (!pid) return null;

  const name = processName(pid);
  if (name && !name.includes("dolt")) {
    // Port is taken by something that is not dolt.
    return null;
  }

  return { pid, dataDir: null, port: DOLT_PORT };
}

/** True when a dolt process we can identify is listening. */
export function isDoltRunning() {
  return findDoltProcess() !== null;
}

// ── Lifecycle ───────────────────────────────────────────────────────────────

/**
 * Ensure the dolt data directory exists.
 */
export function ensureDataDir() {
  if (!existsSync(DOLT_DATA_DIR)) {
    mkdirSync(DOLT_DATA_DIR, { recursive: true });
  }
}

/**
 * Start the dolt server in the background.
 * Does NOT check if already running — caller should check first.
 *
 * @returns {Promise<boolean>} true once the port accepts connections
 */
export async function startDoltServer() {
  if (!hasCommand("dolt")) return false;

  ensureDataDir();

  const logFile = join(DOLT_DATA_DIR, "server.log");
  let fd;
  try {
    fd = openSync(logFile, "a");
  } catch {
    fd = "ignore";
  }

  const child = spawnTool(
    "dolt",
    [
      "sql-server",
      "--host",
      "127.0.0.1",
      "--port",
      String(DOLT_PORT),
      "--data-dir",
      DOLT_DATA_DIR,
    ],
    {
      detached: true,
      stdio: ["ignore", fd, fd],
      cwd: DOLT_DATA_DIR,
    },
  );

  child.unref();
  if (!child.pid) return false;
  writePidFile(child.pid);

  // Wait for the server to accept connections (up to 15s).
  for (let i = 0; i < 75; i++) {
    if (child.exitCode !== null) break;
    if (await isPortOpen(DOLT_PORT)) return true;
    await sleep(200);
  }

  if (child.exitCode !== null) clearPidFile();
  return false;
}

/**
 * Stop the dolt server.
 * @returns {Promise<boolean>} true when the port is free afterwards
 */
export async function killDoltProcess() {
  const info = findDoltProcess();
  if (!info) {
    clearPidFile();
    return !(await isPortOpen(DOLT_PORT));
  }

  await killProcess(info.pid);
  clearPidFile();

  for (let i = 0; i < 20; i++) {
    if (!(await isPortOpen(DOLT_PORT))) return true;
    await sleep(100);
  }
  return false;
}

/** Remove stale pid file (used when the server was stopped externally). */
export function forgetDoltPid() {
  clearPidFile();
}
