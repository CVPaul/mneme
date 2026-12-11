/**
 * Cross-platform primitives.
 *
 * Everything in mneme that touches the operating system goes through this
 * module, so the rest of the codebase never has to think about
 * `cmd.exe` vs `sh`, `taskkill` vs `kill`, or whether `.cmd` shims are
 * executable.
 *
 * Design rules:
 *   - No shell string interpolation. Commands are always (file, args[]).
 *   - No dependency on bash, curl, or /dev/tcp — Windows has none of them.
 *   - Async for anything that waits on the network or a process.
 */

import { spawn, spawnSync } from "node:child_process";
import { accessSync, closeSync, constants, openSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { homedir, platform, tmpdir } from "node:os";
import { delimiter, extname, isAbsolute, join, resolve } from "node:path";

// ── Platform facts ──────────────────────────────────────────────────────────

export const OS = platform(); // "win32" | "darwin" | "linux"
export const IS_WINDOWS = OS === "win32";
export const IS_MACOS = OS === "darwin";
export const IS_LINUX = OS === "linux";

export const homeDir = () => homedir();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Human-readable platform label, e.g. "Windows x64". */
export function platformLabel() {
  const arch = process.arch === "x64" ? "x64" : process.arch;
  const name = IS_WINDOWS ? "Windows" : IS_MACOS ? "macOS" : "Linux";
  return `${name} ${arch}`;
}

// ── Executable discovery ────────────────────────────────────────────────────

const WINDOWS_EXTS = (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM")
  .split(";")
  .filter(Boolean)
  .map((e) => e.toLowerCase());

function isExecutableFile(path) {
  try {
    accessSync(path, IS_WINDOWS ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve a command name to an absolute path, or null if not found.
 *
 * This replaces `command -v`, which does not exist in cmd.exe and is the
 * reason every dependency check used to fail on Windows.
 */
export function which(cmd) {
  if (!cmd) return null;

  // Explicit path: check it directly.
  if (cmd.includes("/") || cmd.includes("\\")) {
    const abs = isAbsolute(cmd) ? cmd : resolve(cmd);
    if (isExecutableFile(abs)) return abs;
    if (IS_WINDOWS && !extname(abs)) {
      for (const ext of WINDOWS_EXTS) {
        if (isExecutableFile(abs + ext)) return abs + ext;
      }
    }
    return null;
  }

  const dirs = (process.env.PATH || "").split(delimiter).filter(Boolean);
  const hasExt = extname(cmd) !== "";

  for (const dir of dirs) {
    if (hasExt) {
      const candidate = join(dir, cmd);
      if (isExecutableFile(candidate)) return candidate;
      continue;
    }
    for (const ext of IS_WINDOWS ? WINDOWS_EXTS : [""]) {
      const candidate = join(dir, cmd + ext);
      if (isExecutableFile(candidate)) return candidate;
    }
  }

  return null;
}

/** True if the command exists on PATH. */
export const hasCommand = (cmd) => which(cmd) !== null;

// ── Process execution ───────────────────────────────────────────────────────

/**
 * On Windows, npm-installed CLIs are `.cmd` shims that CreateProcess cannot
 * execute directly. They need `cmd.exe /c`, and the command line must be
 * quoted by hand — Node's automatic quoting breaks on paths containing
 * spaces (e.g. "C:\Program Files\nodejs\npm.cmd").
 */
function needsShellShim(resolvedPath) {
  return IS_WINDOWS && /\.(cmd|bat)$/i.test(resolvedPath);
}

function quoteForCmd(value) {
  const str = String(value);
  if (str === "") return '""';
  if (!/[\s"&<>|^()%!]/.test(str)) return str;
  return `"${str.replace(/"/g, '""')}"`;
}

function shellShimInvocation(resolvedPath, args) {
  const line = [resolvedPath, ...args].map(quoteForCmd).join(" ");
  return {
    file: process.env.ComSpec || "cmd.exe",
    args: ["/d", "/s", "/c", `"${line}"`],
    verbatim: true,
  };
}

/** Build the (file, args) pair to launch, honouring Windows shims. */
function invocationFor(cmd, args) {
  const resolved = which(cmd) || cmd;
  if (needsShellShim(resolved)) return shellShimInvocation(resolved, args);
  return { file: resolved, args, verbatim: false };
}

/**
 * Run a command and capture its output. Never throws.
 *
 * @returns {{ok: boolean, status: number|null, stdout: string, stderr: string, error?: Error}}
 */
export function execTool(cmd, args = [], opts = {}) {
  const inv = invocationFor(cmd, args);
  const res = spawnSync(inv.file, inv.args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: opts.timeout ?? 20_000,
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    windowsVerbatimArguments: inv.verbatim,
    windowsHide: true,
  });

  return {
    ok: res.status === 0,
    status: res.status,
    stdout: (res.stdout ?? "").toString().trim(),
    stderr: (res.stderr ?? "").toString().trim(),
    error: res.error,
  };
}

/**
 * Like execTool, but buffers output in a file instead of a pipe.
 *
 * spawnSync's `timeout` kills the process it started, not everything that process
 * started. On Windows, an npm install whose postinstall downloads a binary leaves
 * a grandchild holding the pipe open, so the call blocks well past its timeout —
 * 274 seconds for a 90-second budget, which is exactly the first run that loses a
 * new user. A file descriptor cannot be held open that way: the timeout lands, and
 * whatever the process managed to write is still readable.
 */
export function execToolToFile(cmd, args = [], opts = {}) {
  const inv = invocationFor(cmd, args);
  const log = join(tmpdir(), `mneme-${process.pid}-${Date.now()}.log`);
  const fd = openSync(log, "w");
  let res;
  try {
    res = spawnSync(inv.file, inv.args, {
      stdio: ["ignore", fd, fd],
      timeout: opts.timeout ?? 20_000,
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
      windowsVerbatimArguments: inv.verbatim,
      windowsHide: true,
    });
  } finally {
    closeSync(fd);
  }

  let output = "";
  try {
    output = readFileSync(log, "utf-8").trim();
  } catch {
    /* nothing was written */
  }
  rmSync(log, { force: true });

  return {
    ok: res.status === 0,
    status: res.status,
    stdout: output,
    stderr: output,
    timedOut: res.error?.code === "ETIMEDOUT",
    error: res.error,
  };
}

/** Run a command and return stdout, or null when it fails. */
export function runTool(cmd, args = [], opts = {}) {
  const res = execTool(cmd, args, opts);
  return res.ok ? res.stdout : null;
}

/** Run a command with inherited stdio so the user sees live output. */
export function runLiveTool(cmd, args = [], opts = {}) {
  const inv = invocationFor(cmd, args);
  const res = spawnSync(inv.file, inv.args, {
    stdio: "inherit",
    timeout: opts.timeout ?? 120_000,
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    windowsVerbatimArguments: inv.verbatim,
    windowsHide: true,
  });
  if (res.error && res.error.code === "ENOENT") return 127;
  return res.status ?? 1;
}

/**
 * Start a long-running tool. Returns the ChildProcess (caller decides
 * whether to unref/detach).
 */
export function spawnTool(cmd, args = [], opts = {}) {
  const inv = invocationFor(cmd, args);
  return spawn(inv.file, inv.args, {
    ...opts,
    windowsVerbatimArguments: inv.verbatim,
    windowsHide: opts.windowsHide ?? true,
  });
}

// ── TCP / ports ─────────────────────────────────────────────────────────────

/** Resolve true when something is listening on 127.0.0.1:port. */
export function isPortOpen(port, timeoutMs = 750) {
  return new Promise((resolveP) => {
    const socket = connect({ host: "127.0.0.1", port });
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolveP(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

/**
 * Find the PID listening on a local port.
 *
 * Windows: `netstat -ano` (present on every Windows since XP).
 * POSIX:   `lsof` where available, otherwise `ss`.
 */
export function findPidOnPort(port) {
  if (IS_WINDOWS) {
    const out = runTool("netstat", ["-ano", "-p", "tcp"]);
    if (!out) return null;
    for (const line of out.split(/\r?\n/)) {
      if (!/\bLISTENING\b/i.test(line)) continue;
      const cols = line.trim().split(/\s+/);
      if (cols.length < 5) continue;
      if (!cols[1].endsWith(`:${port}`)) continue;
      const pid = Number(cols[cols.length - 1]);
      if (Number.isInteger(pid) && pid > 0) return pid;
    }
    return null;
  }

  if (hasCommand("lsof")) {
    const out = runTool("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
    const pid = Number((out || "").split(/\s+/)[0]);
    if (Number.isInteger(pid) && pid > 0) return pid;
    return null;
  }

  if (hasCommand("ss")) {
    const out = runTool("ss", ["-ltnp"]);
    if (!out) return null;
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes(`:${port}`)) continue;
      const m = line.match(/pid=(\d+)/);
      if (m) return Number(m[1]);
    }
  }

  return null;
}

// ── Processes ───────────────────────────────────────────────────────────────

/** True when the PID exists and this user may signal it. */
export function isProcessAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM"; // exists but owned by someone else
  }
}

/** Process image name for a PID, lowercased (e.g. "dolt.exe"). */
export function processName(pid) {
  if (IS_WINDOWS) {
    const out = runTool("tasklist", [
      "/FI",
      `PID eq ${pid}`,
      "/FO",
      "CSV",
      "/NH",
    ]);
    if (!out) return null;
    const m = out.match(/^"([^"]+)"/);
    return m ? m[1].toLowerCase() : null;
  }
  const out = runTool("ps", ["-p", String(pid), "-o", "comm="]);
  return out ? out.trim().toLowerCase() : null;
}

/**
 * Terminate a process. Tries graceful first, then force.
 * Returns true when the process is gone afterwards.
 */
export async function killProcess(pid, { force = false } = {}) {
  if (!pid) return false;
  if (!isProcessAlive(pid)) return true;

  if (IS_WINDOWS) {
    const args = ["/PID", String(pid), "/T"];
    if (force) args.push("/F");
    execTool("taskkill", args);
  } else {
    try {
      process.kill(pid, force ? "SIGKILL" : "SIGTERM");
    } catch {
      return !isProcessAlive(pid);
    }
  }

  for (let i = 0; i < 25; i++) {
    if (!isProcessAlive(pid)) return true;
    await sleep(100);
  }

  if (!force) return killProcess(pid, { force: true });
  return !isProcessAlive(pid);
}
