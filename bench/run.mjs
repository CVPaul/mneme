#!/usr/bin/env node
/**
 * mneme bench — measure conflict detection against a fixed probe corpus.
 *
 * Each probe is a sentence an agent might emit in a fresh session, plus what
 * the ledger *should* say about it. Probes are written before the run and never
 * edited to make the numbers look better: a miss is reported as a miss.
 *
 * Usage:
 *   node bench/run.mjs            table + summary, exit 1 on any miss
 *   node bench/run.mjs --verbose  also print scores and the matched text
 *   node bench/run.mjs --json     machine-readable summary
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const bin = join(root, "bin", "mneme.mjs");

const verbose = process.argv.includes("--verbose");
const jsonOut = process.argv.includes("--json");

/** Display width, so CJK probes line up with ASCII ones. */
function width(text) {
  let w = 0;
  for (const ch of text) w += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch) ? 2 : 1;
  return w;
}

function pad(text, target) {
  const missing = target - width(text);
  return text + " ".repeat(Math.max(0, missing));
}

function truncate(text, target) {
  if (width(text) <= target) return text;
  let out = "";
  for (const ch of text) {
    if (width(out + ch) > target - 1) break;
    out += ch;
  }
  return out + "…";
}

function loadProbes() {
  const path = join(here, "probes.jsonl");
  return readFileSync(path, "utf-8")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trim().startsWith("#"))
    .map((line, index) => {
      try {
        return { line: index + 1, ...JSON.parse(line) };
      } catch (err) {
        throw new Error(`probes.jsonl line ${index + 1}: ${err.message}`);
      }
    });
}

/**
 * Run one probe through the CLI, from inside its fixture, exactly as a user
 * would in that project.
 */
function runProbe(probe) {
  const cwd = join(here, "fixtures", probe.fixture);
  const res = spawnSync(process.execPath, [bin, "check", "--json", probe.proposal], {
    cwd,
    encoding: "utf-8",
    // The bench must not write case files into the fixtures it measures.
    env: { ...process.env, MNEME_NO_CASES: "1" },
  });

  if (res.status !== 0 && res.status !== 2) {
    return { error: `exit ${res.status}: ${(res.stderr || "").trim().split("\n")[0]}` };
  }

  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    return { error: "unparseable output" };
  }

  const hit = parsed.conflicts.find((c) => c.id === probe.fact) || parsed.conflicts[0] || null;
  return {
    conflicts: parsed.conflicts,
    related: parsed.related,
    clean: parsed.clean,
    hit,
  };
}

function classify(probe, result) {
  if (result.error) return "ERROR";
  const wants = probe.expect === "conflict";

  if (wants) {
    if (result.conflicts.length === 0) return probe.known ? "KNOWN-MISS" : "MISS";
    if (probe.fact && !result.conflicts.some((c) => c.id === probe.fact)) {
      return probe.known ? "KNOWN-MISS" : "WRONG-FACT";
    }
    return "HIT";
  }
  return result.conflicts.length > 0 ? "FALSE-POSITIVE" : "QUIET";
}

function main() {
  const probes = loadProbes();
  const rows = probes.map((probe) => {
    const result = runProbe(probe);
    return { probe, result, verdict: classify(probe, result) };
  });

  const scored = rows.filter((r) => r.probe.expect === "conflict");
  const clean = rows.filter((r) => r.probe.expect === "clean");

  const hits = scored.filter((r) => r.verdict === "HIT").length;
  const knownMisses = scored.filter((r) => r.verdict === "KNOWN-MISS");
  const misses = scored.filter((r) => r.verdict === "MISS" || r.verdict === "WRONG-FACT");
  const falsePositives = clean.filter((r) => r.verdict === "FALSE-POSITIVE");
  const errors = rows.filter((r) => r.verdict === "ERROR");

  const recall = scored.length ? hits / scored.length : 0;
  const precision = hits + falsePositives.length ? hits / (hits + falsePositives.length) : 1;

  const summary = {
    probes: rows.length,
    conflictProbes: scored.length,
    cleanProbes: clean.length,
    hits,
    knownMisses: knownMisses.length,
    misses: misses.length,
    falsePositives: falsePositives.length,
    errors: errors.length,
    recall: Number(recall.toFixed(3)),
    precision: Number(precision.toFixed(3)),
  };

  if (jsonOut) {
    console.log(
      JSON.stringify(
        {
          summary,
          knownMisses: knownMisses.map((r) => ({ ...r.probe, known: r.probe.known })),
          misses: misses.map((r) => r.probe),
          falsePositives: falsePositives.map((r) => r.probe),
        },
        null,
        2,
      ),
    );
  } else {
    const nameW = 9;
    const textW = 48;
    console.log(
      `${pad("verdict", nameW)}  ${pad("fixture", 10)}  ${pad("proposal", textW)}  score`,
    );
    console.log("-".repeat(nameW + textW + 26));
    for (const { probe, result, verdict } of rows) {
      const score = result.hit ? result.hit.score.toFixed(2) : "-";
      console.log(
        `${pad(verdict, nameW)}  ${pad(probe.fixture, 10)}  ${pad(truncate(probe.proposal, textW), textW)}  ${score}`,
      );
      if (verbose) {
        if (result.hit) {
          console.log(`           └ ${result.hit.id} ${result.hit.scope}: ${result.hit.matched}`);
        }
        if (result.error) console.log(`           └ ${result.error}`);
        if (verdict === "MISS" && result.related.length) {
          console.log(`           └ only related: ${result.related.map((r) => `${r.id} ${r.score}`).join(", ")}`);
        }
      }
    }

    console.log();
    console.log(`probes              ${summary.probes}  (${summary.conflictProbes} conflict, ${summary.cleanProbes} clean)`);
    console.log(`caught              ${summary.hits}/${summary.conflictProbes} (recall ${(recall * 100).toFixed(0)}%)`);
    console.log(`false positives     ${summary.falsePositives}/${summary.cleanProbes} (precision ${(precision * 100).toFixed(0)}%)`);
    if (summary.knownMisses) console.log(`known limits        ${summary.knownMisses}/${summary.conflictProbes} (counted in the recall above, not as failures)`);
    if (summary.errors) console.log(`errors              ${summary.errors}`);

    if (knownMisses.length) {
      console.log();
      console.log("Known limits (documented, not regressions):");
      for (const { probe } of knownMisses) console.log(`  - ${probe.proposal}\n    ${probe.known}`);
    }

    if (misses.length) {
      console.log();
      console.log("Missed re-litigations:");
      for (const { probe } of misses) console.log(`  - ${probe.proposal}  (expected ${probe.fact ?? "any"})`);
    }
    if (falsePositives.length) {
      console.log();
      console.log("Wrongly blocked:");
      for (const { probe } of falsePositives) console.log(`  - ${probe.proposal}`);
    }
  }

  const failed = summary.misses > 0 || summary.falsePositives > 0 || summary.errors > 0;
  process.exitCode = failed ? 1 : 0;
}

main();
