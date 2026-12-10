/**
 * mneme correlate — find structure the ledger already contains, without learning
 * anything from usage.
 *
 * The tempting version of this command watches which facts co-occur and thickens
 * those links. That measures the agent's phrasing habits rather than the
 * project's structure, and it changes verdicts without a person deciding
 * anything — see the decision this repo recorded on the subject. So every check
 * here is a pure function of the fact files: run it twice, get the same answer,
 * and every finding can be restated to a human.
 *
 * Two findings, all advisory:
 *
 *   contradiction — fact A rejects X while fact B's title is X
 *   duplicate     — two facts covering the same ground, so one should probably
 *                   supersede the other
 *
 * A third check was written and removed: flagging rejected options that restate
 * their own rule ("start coding first and read the ledger when needed" shares
 * every word with the rule it breaks). The signal is real — a phrase that
 * describes behaviour instead of naming an alternative cannot be matched — but
 * every heuristic for it flagged good options too: twelve of eighteen facts came
 * back as suspects, because a good option about `bd edit` naturally shares `bd`
 * and `edit` with the fact that discusses it. A checker that cries wolf twelve
 * times in eighteen is worse than no checker, so this one waits for a judge that
 * can tell "named thing" from "described behaviour" — not for a better threshold.
 *
 * Exit code is 0 even when findings exist: these are proposals for a person, not
 * failures. `mneme audit` is the command that fails.
 */

import { existsSync } from "node:fs";

import { listFacts, optionName, tokenize, FACTS_DIR } from "../ledger.mjs";
import { color, log } from "../utils.mjs";

// "This fact rejects what that fact requires" is a strong claim; keep the bar
// high enough that shared background vocabulary does not trigger it.
const CONTRADICTION = 0.5;

// Two facts this similar are probably one decision told twice.
const DUPLICATE = 0.7;
const DUPLICATE_MIN_TOKENS = 2;

function overlap(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return shared / Math.min(a.size, b.size);
}

function contradictions(facts) {
  const found = [];
  for (const fact of facts) {
    for (const rejected of fact.meta.rejected || []) {
      const option = optionName(rejected);
      const tokens = tokenize(option);
      if (tokens.size === 0) continue;

      for (const other of facts) {
        if (other.id === fact.id || other.status !== "active") continue;
        // Compare against the other fact's *title* only. Its body and rationale
        // may discuss or even spell out the rejected option, so comparing
        // against them reports "these facts share vocabulary" and calls it a
        // contradiction — which it is not. scoreFact() is the wrong tool here:
        // it scores a proposal against a fact's own rejected options and returns
        // nothing when there are none.
        const titleTokens = tokenize(other.title);
        if (tokens.size === 0) continue;
        const covered = [...tokens].filter((t) => titleTokens.has(t)).length / tokens.size;
        if (covered >= CONTRADICTION) {
          found.push({
            kind: "contradiction",
            a: fact.id,
            b: other.id,
            text: option,
            score: Number(covered.toFixed(2)),
            detail: `${fact.id} rejects "${option}", and ${other.id} is titled "${other.title}"`,
          });
        }
      }
    }
  }
  return found;
}

function duplicates(facts) {
  const found = [];
  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i];
      const b = facts[j];
      if (a.status !== "active" || b.status !== "active") continue;
      if (a.kind === "note" || b.kind === "note") continue;

      // Titles only, not bodies. Two facts about the same decision written from
      // different angles share vocabulary but are not duplicates; two facts with
      // the same title are. On this repository's 24 facts the highest unrelated
      // title overlap is 0.50 ("Compaction Efficiency" vs "Context Management
      // Efficiency"), which leaves the bar some room.
      const ta = tokenize(a.title);
      const tb = tokenize(b.title);
      if (ta.size < DUPLICATE_MIN_TOKENS || tb.size < DUPLICATE_MIN_TOKENS) continue;

      const ratio = overlap(ta, tb);
      if (ratio >= DUPLICATE) {
        found.push({
          kind: "duplicate",
          a: a.id,
          b: b.id,
          text: `${a.title} / ${b.title}`,
          score: Number(ratio.toFixed(2)),
          detail: `${a.id} "${a.title}" and ${b.id} "${b.title}" effectively the same title — one should probably supersede the other`,
        });
      }
    }
  }
  return found;
}

export async function correlate(args = []) {
  const json = args.includes("--json");

  if (!existsSync(FACTS_DIR)) {
    log.fail(".ledger/facts/ not found — run `mneme init` to create it.");
    return 1;
  }

  const facts = listFacts().filter((f) => f.status === "active");
  const findings = [...contradictions(facts), ...duplicates(facts)];

  if (json) {
    console.log(JSON.stringify({ facts: facts.length, findings }, null, 2));
    return 0;
  }

  console.log("");
  console.log(`${color.bold("mneme correlate")} — ${facts.length} active fact(s), ${findings.length} candidate(s)`);
  console.log(color.dim("every finding is a proposal for a person; nothing here changes a verdict"));
  console.log("");

  if (findings.length === 0) {
    console.log(`  ${color.green("nothing to look at")} — no contradictions, no duplicates`);
    console.log("");
    return 0;
  }

  for (const kind of ["contradiction", "duplicate"]) {
    const group = findings.filter((f) => f.kind === kind);
    if (group.length === 0) continue;
    console.log(`  ${color.yellow(kind)}`);
    for (const finding of group) {
      console.log(`    ${finding.a}${finding.b === finding.a ? "" : ` → ${finding.b}`}  ${color.dim(finding.score.toFixed(2))}`);
      console.log(`      ${color.dim(finding.detail)}`);
    }
    console.log("");
  }

  console.log(color.dim("  fix by proposing a change and reviewing it: mneme propose ... then mneme review"));
  console.log("");
  return 0;
}
