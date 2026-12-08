/**
 * mneme doctor — Check dependencies and project health.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  execTool,
  hasCommand,
  isPortOpen,
  log,
  color,
  platformLabel,
} from "../utils.mjs";
import { DOLT_PORT } from "../dolt.mjs";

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
 * Check if the dolt server is reachable and show which database is in use.
 */
async function checkDoltServer() {
  if (!hasCommand("bd")) return false;

  if (!(await isPortOpen(DOLT_PORT))) {
    log.warn("dolt server not running — start it with `mneme up dolt`");
    return false;
  }

  const res = execTool("bd", ["list", "--status=open"], { timeout: 20_000 });
  const combined = `${res.stdout}\n${res.stderr}`;
  if (!res.ok || combined.includes("unreachable")) {
    log.warn("dolt server port is open but bd cannot reach it");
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
  log.ok(`dolt server reachable${dbInfo}`);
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
