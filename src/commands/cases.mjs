/**
 * mneme cases — the precedents, and which of them the ledger does not yet know.
 *
 * `check` records a proposal when it refuses it. Most of those phrasings are
 * already implied by the fact's rejected list; some are new wording that got
 * through and was caught anyway. Those are the ones worth promoting, because
 * promoting one can only ever raise recall: it teaches the matcher words that a
 * real person actually typed.
 *
 * Printing the command instead of running it is the point. Extending a fact's
 * rejected list is a decision, and this command is not allowed to take one.
 */

import { existsSync } from "node:fs";

import { findFact, listFacts, FACTS_DIR } from "../ledger.mjs";
import { listCases, classifyCases, promoteCommand, CASES_DIR } from "../cases.mjs";
import { color, log } from "../utils.mjs";

export async function casesCommand(args = []) {
  if (!existsSync(FACTS_DIR)) {
    log.fail(".ledger/facts/ not found — run `mneme init` to create it.");
    return 1;
  }

  const cases = listCases(process.cwd());
  if (cases.length === 0) {
    console.log("");
    console.log(`${color.bold("mneme cases")} — nothing recorded yet`);
    console.log(color.dim(`  a refusal writes one entry to ${CASES_DIR}/<fact-id>.md`));
    console.log("");
    return 0;
  }

  const facts = listFacts();
  const byId = new Map(facts.map((f) => [f.id, f]));
  const promoteId = args.find((a) => !a.startsWith("-"));

  const rows = cases.map((entry) => {
    const fact = byId.get(entry.id);
    if (!fact) return { ...entry, fact: null, covered: [], uncovered: entry.entries };
    const { covered, uncovered } = classifyCases(fact, entry.entries);
    return { ...entry, fact, covered, uncovered };
  });

  if (promoteId) {
    const row = rows.find((r) => r.id === promoteId);
    if (!row) {
      log.fail(`no cases recorded for ${promoteId}`);
      return 1;
    }
    if (!row.fact) {
      log.fail(`${promoteId} has cases but no fact — was it deleted or superseded?`);
      return 1;
    }
    if (row.uncovered.length === 0) {
      console.log(`${promoteId}: every recorded phrasing is already covered by its rejected list — nothing to promote.`);
      return 0;
    }
    const newest = row.uncovered[row.uncovered.length - 1];
    console.log("");
    console.log(`${color.bold(promoteId)} — ${row.uncovered.length} phrasing(s) this fact cannot match yet`);
    console.log("");
    console.log(color.dim("  run this, read it, then approve it like any other proposal:"));
    console.log("");
    console.log(`  ${promoteCommand(row.fact, newest)}`);
    console.log("");
    console.log(color.dim("  edit the quoted wording into the general form before running it —"));
    console.log(color.dim("  promoting one exact sentence only catches that exact sentence next time."));
    console.log("");
    return 0;
  }

  console.log("");
  const total = rows.reduce((n, r) => n + r.entries.length, 0);
  const newPhrasings = rows.reduce((n, r) => n + r.uncovered.length, 0);
  console.log(`${color.bold("mneme cases")} — ${total} refusal(s) across ${rows.length} decision(s), ${newPhrasings} not yet covered`);
  console.log("");

  for (const row of rows.sort((a, b) => b.uncovered.length - a.uncovered.length)) {
    const flag = row.uncovered.length > 0 ? color.yellow(`${row.uncovered.length} new`) : color.dim("all covered");
    console.log(`  ${row.id}  ${color.dim(`${row.entries.length} refusal(s)`)}  ${flag}`);
    if (row.uncovered.length > 0) {
      console.log(`      ${color.dim(`mneme cases --promote ${row.id}`)}`);
    }
  }

  console.log("");
  console.log(color.dim("  a case changes no verdict; promoting one is a proposal a person approves"));
  console.log("");
  return 0;
}
