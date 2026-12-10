/**
 * mneme audit — Which facts can actually stop a re-litigation?
 *
 * A fact that records only a conclusion is a claim. `mneme check` enforces
 * decisions, and a decision needs the alternatives that were ruled out. This
 * command finds the entries that have no rejected alternatives, no rationale,
 * or no id — the ones that will silently fail to protect anything.
 *
 * Usage:
 *   mneme audit                 report, exit 1 if any active entry is unenforceable
 *   mneme audit --json          machine-readable
 *   mneme audit --quiet         summary only
 *
 * Exit codes:
 *   0  every active fact carries at least one rejected alternative
 *   1  at least one active fact cannot be enforced (or no facts at all)
 */

import { existsSync } from "node:fs";
import { listFacts, FACTS_DIR } from "../ledger.mjs";
import { log, color } from "../utils.mjs";

function pad(text, target) {
  const visible = [...text].reduce(
    (n, ch) => n + (/[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFF00-\uFF60]/.test(ch) ? 2 : 1),
    0,
  );
  return text + " ".repeat(Math.max(0, target - visible));
}

function truncate(text, target) {
  return text.length <= target ? text : text.slice(0, target - 1) + "…";
}

/**
 * The ledger's enforcement state, shared by `audit` and `guard` so the two can
 * never disagree about what counts as enforceable.
 */
export function factSummary() {
  const facts = listFacts();
  const rows = facts.map((fact) => {
    const rejected = fact.meta.rejected || [];
    const isNote = fact.kind === "note";
    return {
      id: fact.id,
      file: fact.file,
      title: fact.title,
      legacy: fact.legacy,
      kind: fact.kind,
      status: fact.status,
      rationale: Boolean(fact.meta.rationale),
      rejected: rejected.length,
      source: Boolean(fact.meta.source),
      // A reference note describes the system; it is not supposed to forbid
      // anything, so it is not "unenforceable".
      enforceable: isNote || rejected.length > 0,
    };
  });

  const notes = rows.filter((r) => r.kind === "note");
  const decisions = rows.filter((r) => r.kind !== "note");
  return {
    facts,
    rows,
    notes,
    decisions,
    enforceable: decisions.filter((r) => r.enforceable).length,
    legacy: decisions.filter((r) => r.legacy).length,
    noRationale: decisions.filter((r) => r.enforceable && !r.rationale).length,
    unenforceable: decisions.filter((r) => !r.enforceable),
  };
}

export async function audit(args) {
  const jsonMode = args.includes("--json");
  const quiet = args.includes("--quiet");

  if (!existsSync(FACTS_DIR)) {
    log.fail(".ledger/facts/ not found — run `mneme init` to create it.");
    process.exitCode = 1;
    return;
  }

  const { facts, rows, notes, decisions, enforceable, legacy, noRationale, unenforceable } = factSummary();

  if (jsonMode) {
    console.log(
      JSON.stringify(
        {
          total: rows.length,
          decisions: decisions.length,
          notes: notes.length,
          enforceable,
          unenforceable: unenforceable.length,
          legacy,
          missingRationale: noRationale,
          facts: rows,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(color.bold("\nmneme audit — can this fact stop a re-litigation?"));
    console.log(color.dim("──────────────────────────────────────────────────────"));
    console.log(
      `${pad("", 3)}${pad("id", 12)}${pad("rejected", 9)}${pad("rationale", 11)}${pad("file", 20)}title`,
    );

    for (const row of rows) {
      const isNote = row.kind === "note";
      const mark = isNote ? color.dim("─") : row.enforceable ? color.green("●") : color.yellow("○");
      const rejectedCol = isNote ? color.dim("-") : row.rejected > 0 ? String(row.rejected) : color.yellow("0");
      const rationaleCol = isNote ? color.dim("-") : row.rationale ? "yes" : color.yellow("no");
      console.log(
        `${mark}  ${pad(row.id, 12)}${pad(rejectedCol, 9)}${pad(rationaleCol, 11)}${pad(truncate(row.file, 19), 20)}${truncate(row.title, 42)}`,
      );
    }

    console.log();
    console.log(`${enforceable}/${decisions.length} decisions carry a rejected alternative and can be enforced`);
    if (notes.length > 0) {
      console.log(color.dim(`${notes.length} reference note(s) marked kind: note — not enforced, not counted`));
    }

    if (legacy > 0) {
      console.log(
        color.yellow(`${legacy} legacy entr${legacy === 1 ? "y" : "ies"} without an id — migrate with \`mneme propose --from\` + \`--action=replace\``),
      );
    }
    if (noRationale > 0) {
      console.log(color.dim(`${noRationale} enforceable fact(s) have no rationale — \`mneme facts --why <id>\` will be thin`));
    }

    if (unenforceable.length > 0) {
      console.log();
      console.log(color.yellow("Unenforceable — these record a conclusion, not a decision:"));
      for (const row of unenforceable) {
        console.log(`  - ${row.id}  ${row.title}`);
      }
      console.log();
      console.log(
        color.dim(
          "Fix: re-propose the entry with --rationale and --rejected, then --action=replace the file.",
        ),
      );
    }
  }

  if (unenforceable.length > 0) process.exitCode = 1;
}
