/**
 * Shared utilities: colored output and small helpers.
 *
 * OS interaction lives in platform.mjs — import from there for `which`,
 * process control, port checks and command execution.
 */

export {
  OS,
  IS_WINDOWS,
  IS_MACOS,
  IS_LINUX,
  homeDir,
  platformLabel,
  which,
  hasCommand,
  execTool,
  execToolToFile,
  runTool,
  runLiveTool,
  spawnTool,
  isPortOpen,
  findPidOnPort,
  isProcessAlive,
  processName,
  killProcess,
  sleep,
} from "./platform.mjs";

// ── Colors ──────────────────────────────────────────────────────────────────

// FORCE_COLOR means "colour even when stdout is a pipe", which is what CI logs,
// asciinema captures and screenshot tools need. Setting it to 0, or NO_COLOR to
// anything, turns colour off. Without this the same command looks different in a
// terminal and in the log somebody is trying to read.
const forced = process.env.FORCE_COLOR;
const isColorSupported =
  forced === undefined
    ? Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
    : forced !== "0" && forced !== "false";

const c = (code) => (isColorSupported ? `\x1b[${code}m` : "");

export const color = {
  red: (s) => `${c("0;31")}${s}${c("0")}`,
  green: (s) => `${c("0;32")}${s}${c("0")}`,
  yellow: (s) => `${c("1;33")}${s}${c("0")}`,
  blue: (s) => `${c("0;34")}${s}${c("0")}`,
  magenta: (s) => `${c("0;35")}${s}${c("0")}`,
  cyan: (s) => `${c("0;36")}${s}${c("0")}`,
  dim: (s) => `${c("2")}${s}${c("0")}`,
  bold: (s) => `${c("1")}${s}${c("0")}`,
};

export const log = {
  info: (msg) => console.log(`${color.blue("==>")} ${msg}`),
  ok: (msg) => console.log(`${color.green("[OK]")} ${msg}`),
  warn: (msg) => console.log(`${color.yellow("[!!]")} ${msg}`),
  fail: (msg) => console.log(`${color.red("[FAIL]")} ${msg}`),
  step: (n, total, msg) =>
    console.log(`\n${color.bold(`--- ${n}/${total}`)} ${msg} ---`),
};

// ── Platform detection (kept for callers that print it) ─────────────────────

export function getPlatform() {
  const os = process.platform; // 'linux', 'darwin', 'win32'
  const arch = process.arch; // 'x64', 'arm64'
  return { os, arch };
}

// ── File helpers ────────────────────────────────────────────────────────────

export { existsSync } from "node:fs";
