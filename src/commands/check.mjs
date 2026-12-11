/**
 * mneme check — Conflict detection against the Ledger.
 *
 * Given a proposed decision (natural language or a pending proposal file),
 * report which ledger facts it would contradict. The strongest signal is a
 * match against a rejected alternative — that is the exact case of an agent
 * re-litigating a decision that was already made.
 *
 * Usage:
 *   mneme check "use SQLite for task storage"
 *   mneme check --proposal p-xxxx
 *   mneme check --json "..."
 *
 * Exit codes:
 *   0  no contradiction found
 *   1  hard error (bad usage, unreadable proposal)
 *   2  contradiction found — at least one active fact conflicts
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { findConflicts, listFacts, FACTS_DIR } from "../ledger.mjs";
import { recordCase } from "../cases.mjs";
import { log, color } from "../utils.mjs";

const PROPOSALS_DIR = ".ledger/proposals";

function usage() {
  console.error(`
Usage: mneme check "<proposed decision>"
       mneme check --proposal <id>
       mneme check --json "<text>"          machine-readable output

What it does:
  Compares your proposal with every active fact in .ledger/facts/.
  A match against a fact's rejected alternatives means you are about
  to re-litigate a decision that was already made.

Exit codes: 0 = clean, 2 = contradiction found, 1 = error
`);
}

/**
 * Load proposal text from a pending proposal id.
 */
function loadProposalText(id) {
  const path = join(PROPOSALS_DIR, `${id}.json`);
  if (!existsSync(path)) throw new Error(`Proposal not found: ${id}`);
  const proposal = JSON.parse(readFileSync(path, "utf-8"));
  return [proposal.content, proposal.reason].filter(Boolean).join("\n");
}

function renderHuman({ text, facts, conflicts, related }) {
  if (facts.length === 0) {
    console.log(color.dim("mneme check — no facts in .ledger/facts/, nothing to contradict"));
    return;
  }

  console.log(
    color.dim(
      `mneme check — across ${facts.length} decision(s), ${facts.filter((f) => !f.legacy).length} with provenance`,
    ),
  );
  console.log();

  if (conflicts.length === 0 && related.length === 0) {
    log.ok(`No contradiction: "${text}"`);
    return;
  }

  for (const hit of conflicts) {
    console.log(
      `${color.red("CONFLICT")} ${hit.score.toFixed(2)}  ${color.bold(hit.fact.id)}  ${hit.fact.title}`,
    );
    if (hit.scope === "rejected") {
      console.log(`  rejected alternative → ${hit.text}`);
    } else if (hit.scope === "rationale") {
      console.log(`  rationale → ${hit.text}`);
    } else {
      console.log(`  restates the fact itself`);
    }
    console.log(`  ${color.dim(hit.fact.path)}`);
    console.log();
  }

  for (const hit of related) {
    console.log(
      `${color.yellow("related ")} ${hit.score.toFixed(2)}  ${color.bold(hit.fact.id)}  ${hit.fact.title}`,
    );
    console.log(`  ${color.dim(hit.fact.path)}`);
    console.log();
  }

  if (conflicts.length > 0) {
    console.log(
      color.dim("The fact wins. If you believe it is outdated, raise the contradiction — do not override it silently."),
    );
  }
}

export async function check(args) {
  const jsonMode = args.includes("--json");
  const proposalIdx = args.findIndex((a) => a === "--proposal");

  let text = null;
  let source = "command line";

  if (proposalIdx !== -1) {
    const id = args[proposalIdx + 1];
    if (!id || id.startsWith("-")) {
      log.fail("--proposal requires an id");
      usage();
      process.exitCode = 1;
      return;
    }
    try {
      text = loadProposalText(id);
      source = `proposal ${id}`;
    } catch (err) {
      log.fail(err.message);
      process.exitCode = 1;
      return;
    }
  } else {
    text = args
      .filter((a) => a !== "--json")
      .filter((a) => !a.startsWith("--"))
      .join(" ");
  }

  if (!text || !text.trim()) {
    log.fail("Nothing to check. Pass a proposed decision as text.");
    usage();
    process.exitCode = 1;
    return;
  }

  // Reference notes (`kind: note`) describe the system; they do not forbid
  // anything, so they cannot make a proposal a re-litigation.
  const all = listFacts();
  const facts = all.filter((fact) => fact.kind !== "note");
  const { conflicts, related } = findConflicts(text, facts);

  if (jsonMode) {
    console.log(
      JSON.stringify(
        {
          text,
          source,
          consideredFacts: facts.length,
          skippedNotes: all.length - facts.length,
          clean: conflicts.length === 0,
          conflicts: conflicts.map((h) => ({
            id: h.fact.id,
            file: h.fact.file,
            title: h.fact.title,
            score: Number(h.score.toFixed(3)),
            scope: h.scope,
            matched: h.text,
          })),
          related: related.map((h) => ({
            id: h.fact.id,
            file: h.fact.file,
            title: h.fact.title,
            score: Number(h.score.toFixed(3)),
          })),
        },
        null,
        2,
      ),
    );
  } else {
    renderHuman({ text, facts, conflicts, related });
  }

  if (conflicts.length > 0) {
    // Record what was actually proposed against the decision that refused it.
    // This changes no verdict: it is a precedent waiting for a person to decide
    // whether the wording belongs in the fact's rejected list.
    if (!process.env.MNEME_NO_CASES) {
      try {
        for (const hit of conflicts) recordCase(process.cwd(), text, hit.fact, hit.score, "refused");
      } catch {
        // A read-only checkout must not turn a refusal into an error.
      }
    }
    process.exitCode = 2;
  } else if (related.length > 0 && !process.env.MNEME_NO_CASES) {
    // The near misses are the valuable ones: the ledger noticed and did not
    // refuse, which is exactly the phrasing its rejected list is missing.
    try {
      recordCase(process.cwd(), text, related[0].fact, related[0].score, "hint");
    } catch {
      /* same reason as above */
    }
  }
}
