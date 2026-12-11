/**
 * Case files — what people actually typed when the ledger refused them.
 *
 * A rejected option is written once, by one person, in one phrasing. Every later
 * session invents its own words for the same idea, and when a block happens that
 * wording is the most valuable thing in the run: it is a precedent, in the exact
 * voice of whoever is about to write the code.
 *
 * Recording it is the only kind of growth allowed here. A case changes no
 * verdict, no score and no threshold; it waits for a person to decide whether the
 * phrasing belongs in the fact's `--rejected` list. That is the difference
 * between case law and a learned weight: a case is a document, and a document can
 * be diffed, reviewed and revoked.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { findConflicts } from "./ledger.mjs";

export const CASES_DIR = ".ledger/cases";

/** Collapse the differences that do not change what was proposed. */
function normalize(text) {
  return String(text).replace(/\s+/g, " ").trim();
}

function casePath(root, factId) {
  return join(root, CASES_DIR, `${factId}.md`);
}

/**
 * Append one refusal. Returns false when the phrasing is already recorded, so a
 * repeated check of the same idea does not fill the file with duplicates.
 */
export function recordCase(root, proposal, fact, score, kind = "refused") {
  const text = normalize(proposal);
  if (!text) return false;

  const dir = join(root, CASES_DIR);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  const file = casePath(root, fact.id);
  const existing = existsSync(file) ? readFileSync(file, "utf-8") : "";

  // Same words, different whitespace or case: already precedented.
  const seen = existing
    .split("\n")
    .filter((line) => line.startsWith("> "))
    .map((line) => line.slice(2).toLowerCase());
  if (seen.includes(text.toLowerCase())) return false;

  if (!existing) {
    writeFileSync(file, `# ${fact.id} — ${fact.title}\n\nProposals refused by this decision, newest last.\nA person decides which ones belong in the fact's rejected list.\n\n`, "utf-8");
  }

  const day = new Date().toISOString().slice(0, 10);
  appendFileSync(file, `## ${day}  ${kind} (${score.toFixed(2)})\n> ${text}\n\n`, "utf-8");
  return true;
}

/** Every case file, parsed into fact id + entries. */
export function listCases(root = process.cwd()) {
  const dir = join(root, CASES_DIR);
  if (!existsSync(dir)) return [];

  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => {
      const id = name.replace(/\.md$/, "");
      const text = readFileSync(join(dir, name), "utf-8");
      const entries = [];
      let current = null;
      for (const line of text.split("\n")) {
        const heading = line.match(/^## (\S+)\s+(refused|hint) \(([\d.]+)\)/);
        if (heading) {
          current = { date: heading[1], kind: heading[2], score: Number(heading[3]), text: "" };
          entries.push(current);
        } else if (current && line.startsWith("> ")) {
          current.text = line.slice(2).trim();
        }
      }
      return { id, file: name, entries };
    })
    .filter((c) => c.entries.length > 0);
}

/**
 * Split the recorded phrasings into those the fact already refuses and those it
 * does not. The second list is what a person may want to promote.
 */
export function classifyCases(fact, entries) {
  const covered = [];
  const uncovered = [];
  for (const entry of entries) {
    // Re-running the matcher against this one fact tells us whether the phrasing
    // is already inside its rejected list. This is a test of the record, not a
    // change to how future proposals are judged.
    const { conflicts } = findConflicts(entry.text, [fact]);
    if (conflicts.length > 0) covered.push(entry);
    else uncovered.push(entry);
  }
  return { covered, uncovered };
}

/**
 * The exact command a person would run to add one phrasing to the fact.
 *
 * Printed, never executed: extending a fact's rejected list is a decision, and
 * this module does not get to take one. The quoted sentence is what somebody
 * actually typed, and promoting it verbatim only catches that exact sentence
 * next time — generalising it is the human part of the job.
 */
export function promoteCommand(fact, entry) {
  const was = entry.kind === "refused"
    ? "and was refused"
    : "and was only noticed, not refused";
  const option = `${normalize(entry.text)} — proposed again on ${entry.date} ${was}`;
  const file = fact.file.replace(/\.md$/, "");
  return [
    "mneme propose",
    `--action=replace --supersedes=${fact.id} --file=${file}`,
    `--content=${JSON.stringify(fact.title)}`,
    `--reason=${JSON.stringify("A real proposal used these words and the fact did not stop it cleanly")}`,
    `--rationale=${JSON.stringify(fact.meta.rationale || "")}`,
    `--rejected=${JSON.stringify(option)}`,
  ].join(" ");
}