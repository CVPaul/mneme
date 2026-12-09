/**
 * mneme doctor — Check dependencies and project health.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  execTool,
  hasCommand,
  log,
  color,
  platformLabel,
} from "../utils.mjs";

/**
 * Check a single dependency. Returns true if OK.
 */
function checkCmd(name, args, { hint } = {}) {
  if (!hasCommand(name)) {
    log.fail(`${name} not installed`);
    if (hint) log.info(`  ${color.dim(hint)}`);
    return false;
  }
  const res = execTool(name, args, { timeout: 15_000 });
  const firstLine = (res.stdout || res.stderr || "").split(/\r?\n/)[0];
  log.ok(`${name} ${color.dim(firstLine || "unknown")}`);
  return true;
}

/**
 * Check that the task layer is readable.
 *
 * bd 1.x owns its own Dolt instance (embedded by default, or a server it
 * starts itself), so probing a fixed port that mneme happens to use would
 * report a false failure. Ask bd instead — it knows where its database is.
 */
async function checkDoltServer() {
  if (!hasCommand("bd")) return false;

  const res = execTool("bd", ["list"], { timeout: 30_000 });
  if (!res.ok) {
    const lines = `${res.stderr || ""}\n${res.stdout || ""}`
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const detail = lines.find((l) => /error|not found|unreachable|failed/i.test(l)) || lines[0] || "";

    if (/not found|unreachable|failed to open database/i.test(detail)) {
      log.warn("beads database not initialized here");
      log.info(`  ${color.dim(detail)}`);
      log.info(`  ${color.dim("fix: bd init --non-interactive")}`);
    } else {
      log.warn(`bd cannot read the task database${detail ? `: ${detail}` : ""}`);
    }
    return false;
  }

  let dbInfo = "";
  if (existsSync(".beads/metadata.json")) {
    try {
      const meta = JSON.parse(readFileSync(".beads/metadata.json", "utf-8"));
      if (meta.dolt_database) {
        dbInfo = ` ${color.dim(`(db: ${meta.dolt_database})`)}`;
      }
    } catch {
      /* ignore malformed metadata */
    }
  }
  log.ok(`beads database reachable${dbInfo}`);
  return true;
}

/**
 * Check project structure.
 */
function checkStructure() {
  const checks = [
    [".git/", "git repository"],
    [".ledger/facts/", "Ledger facts directory"],
    [".opencode/prompt.md", "OpenCode session prompt"],
    ["AGENTS.md", "Agent behavior rules"],
    [".beads/", "Beads data directory"],
  ];

  let allOk = true;
  for (const [path, label] of checks) {
    if (existsSync(path)) {
      log.ok(label);
    } else {
      log.warn(`${label} ${color.dim(`(${path} not found)`)}`);
      allOk = false;
    }
  }

  if (existsSync(".ledger/facts/")) {
    const files = readdirSync(".ledger/facts/").filter((f) => f.endsWith(".md"));
    log.info(`  ${files.length} facts file(s): ${files.join(", ")}`);
  }

  return allOk;
}

export async function doctor() {
  console.log(`\n${color.bold("mneme doctor")} — checking health`);
  console.log(color.dim(`  platform: ${platformLabel()}  node: ${process.version}\n`));

  console.log(color.bold("Dependencies:"));
  const gitOk = checkCmd("git", ["--version"], {
    hint: "install git: https://git-scm.com/downloads",
  });
  const opencodeOk = checkCmd("opencode", ["--version"], {
    hint: "install opencode: npm install -g opencode-ai",
  });
  const doltOk = checkCmd("dolt", ["version"], {
    hint: "install dolt: https://docs.dolthub.com/introduction/installation",
  });
  const bdOk = checkCmd("bd", ["version"], {
    hint: "install beads: https://github.com/steveyegge/beads",
  });
  const serverOk = await checkDoltServer();

  console.log(`\n${color.bold("Project structure:")}`);
  const structOk = checkStructure();

  console.log();
  if (gitOk && opencodeOk && doltOk && bdOk && serverOk && structOk) {
    log.ok(color.bold("All checks passed"));
    return;
  }

  log.warn(color.bold("Some checks failed. Run `mneme init` to fix."));
  process.exitCode = 1;
}
