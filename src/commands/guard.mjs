import { existsSync } from "node:fs";

import { color, log } from "../utils.mjs";
import { digestStatus } from "./setup.mjs";
import { factSummary } from "./audit.mjs";

const FACTS_DIR = ".ledger/facts";

/**
 * The checks that do not need a human to remember to run them.
 *
 * `mneme check` guards a decision, and only runs if somebody calls it. This
 * guards the ledger itself — the two failure modes that actually happened:
 * a digest that went stale after a release (so the agent context described a
 * version that no longer existed), and decisions that were written without
 * their rejected alternatives (so `check` could never refuse anything).
 *
 * Wire it in with `mneme setup --git-hook` and it runs before every commit.
 */
export async function guardCommand(args = []) {
  const quiet = args.includes("--quiet");
  const root = process.cwd();
  const problems = [];

  const digest = digestStatus(root);
  if (digest.state !== "current") {
    problems.push(`AGENTS.md digest is ${digest.state} — ${digest.detail}`);
  }

  if (!existsSync(FACTS_DIR)) {
    problems.push(".ledger/facts/ does not exist — there is nothing to enforce");
  } else {
    const summary = factSummary();
    if (summary.facts.length === 0) {
      problems.push(".ledger/facts/ is empty — there is nothing to enforce");
    }
    for (const fact of summary.unenforceable) {
      problems.push(`${fact.id} "${fact.title}" records no rejected alternative, so check can never refuse it`);
    }
  }

  if (problems.length === 0) {
    if (!quiet) log.ok("ledger is consistent: digest current, every decision carries a rejection");
    return 0;
  }

  if (!quiet) {
    log.fail(`ledger guard found ${problems.length} problem(s)`);
    for (const problem of problems) console.error(`     ${color.dim("•")} ${problem}`);
    console.error(`  ${color.dim("fix: mneme setup --write, then mneme propose/review for the rest")}`);
  }
  return 1;
}
