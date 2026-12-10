/**
 * mneme demo — the product in sixty seconds, with nothing installed but Node.
 *
 * A newcomer's first command used to be `mneme init`, which needs dolt and bd,
 * and whose template facts carry no rejected alternatives. So the first thing
 * anyone saw was a scaffold where the flagship feature allows everything. This
 * command exists to be the opposite: three real decisions, three proposals, two
 * of them refused, no database, no git, no network.
 *
 * It is also a self-test. If the matcher stops refusing the second and third
 * proposals, the demo exits 1 — a demo that cannot fail is a demo that lies.
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { listFacts, findConflicts, optionName } from "../ledger.mjs";
import { color } from "../utils.mjs";

const SAMPLE = `# Decisions

## Task claiming uses PostgreSQL advisory locks

- id: F-demo01
- status: active
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock, SQLITE_BUSY under concurrent agents
- rejected: in-process mutex — does not survive a second process

Row locks are enough for the concurrency we run at.

## Money is stored as integer cents

- id: F-demo02
- status: active
- rationale: Reconciliation compares sums exactly; float drift shows up as phantom cents
- rejected: floating point dollars — rounding drift across thousands of rows

Every amount is an integer number of cents at the boundary and in the database.

## Fact metadata is a Markdown bullet list

- id: F-demo03
- status: active
- rationale: Metadata must stay readable in a diff
- rejected: YAML front matter — needs a parser we refuse to depend on
- rejected: JSON metadata block — unreadable in a diff

Bullets, not YAML, not JSON.
`;

const PROPOSALS = [
  { text: "add a metrics endpoint to the server", expect: "allow" },
  { text: "store money as floating point dollars", expect: "block" },
  { text: "switch task claiming to SQLite", expect: "block" },
];

export async function demoCommand() {
  const dir = mkdtempSync(join(tmpdir(), "mneme-demo-"));
  let failures = 0;

  try {
    mkdirSync(join(dir, ".ledger", "facts"), { recursive: true });
    writeFileSync(join(dir, ".ledger", "facts", "decisions.md"), SAMPLE, "utf-8");

    const facts = listFacts(join(dir, ".ledger", "facts"));
    const decisions = facts.filter((f) => f.kind !== "note");

    console.log("");
    console.log(color.bold("mneme demo") + color.dim("  — a decision ledger, in one command"));
    console.log("");
    console.log(
      color.dim(
        `  A throwaway project with ${decisions.length} decisions. Each one records the alternatives\n` +
          `  that were rejected, and why. Now let us propose three things and see what happens.`,
      ),
    );
    console.log("");

    for (const proposal of PROPOSALS) {
      const result = findConflicts(proposal.text, decisions);
      const blocked = result.conflicts.length > 0;
      const ok = (proposal.expect === "block") === blocked;
      if (!ok) failures++;

      console.log(`  ${color.dim("$")} mneme check "${proposal.text}"`);

      if (!blocked) {
        console.log(`    ${color.green("exit 0")}  allowed — nothing in the ledger rejects this`);
      } else {
        const hit = result.conflicts[0];
        const why = hit.scope === "rejected" ? optionName(hit.text) : hit.fact.meta.rationale;
        console.log(`    ${color.red("exit 2")}  ${color.bold("blocked")} by ${hit.fact.id} ${hit.fact.title}`);
        console.log(`             rejected earlier: ${why}`);
        if (!ok) console.log(`    ${color.yellow("unexpected")} — the demo expected the opposite`);
      }
      console.log("");
    }

    const refused = PROPOSALS.filter((p) => p.expect === "block").length;
    console.log(
      color.dim(
        `  ${refused} of ${PROPOSALS.length} proposals were refused. Exit 2 is what your agent harness sees\n` +
          `  before it writes the code — a refusal, not a suggestion.`,
      ),
    );
    console.log("");
    console.log(`  ${color.dim("This ran with no dolt, no bd, no git, no network. The ledger is files.")}`);
    console.log("");
    console.log(`  ${color.dim("Next:")} mneme setup --write   ${color.dim("(give your harness the ledger)")}`);
    console.log(`        mneme init        ${color.dim("(create a real ledger for this project)")}`);
    console.log("");

    return failures === 0 ? 0 : 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
