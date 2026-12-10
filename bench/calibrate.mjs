#!/usr/bin/env node
/**
 * mneme calibrate — where should the conflict threshold actually sit?
 *
 * The 0.34 in src/ledger.mjs was chosen by hand. This script scores every probe
 * in bench/probes.jsonl against its fixture with the threshold set to zero, then
 * sweeps it and prints the recall/precision frontier.
 *
 * Two honest caveats, printed by the script itself:
 *   - the corpus is small; this is a prior, not a measurement of the world
 *   - the probes are also what the rules were tuned against, so the frontier is
 *     optimistic. Adding probes that were written *before* a rule change is the
 *     only way to get a clean reading, and this bench does not have enough of them.
 *
 * Usage:
 *   node bench/calibrate.mjs            table of thresholds
 *   node bench/calibrate.mjs --json     the same numbers, machine-readable
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { findConflicts, listFacts } from "../src/ledger.mjs";

const here = dirname(fileURLToPath(import.meta.url));

function loadProbes() {
  return readFileSync(join(here, "probes.jsonl"), "utf-8")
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

/** Every probe, scored with no threshold applied, keeping only its best candidate. */
function scoreAll(probes) {
  const byFixture = new Map();

  return probes.map((probe) => {
    if (!byFixture.has(probe.fixture)) {
      const dir = join(here, "fixtures", probe.fixture, ".ledger", "facts");
      byFixture.set(probe.fixture, listFacts(dir));
    }
    const facts = byFixture.get(probe.fixture);
    // threshold 0: we want the raw score of the best candidate, not a verdict.
    const all = findConflicts(probe.proposal, facts, { threshold: 0 });

    // The bench cares about the fact a probe names; for "clean" probes it cares
    // about the strongest candidate anywhere, because that is what would leak.
    const best = probe.fact
      ? all.conflicts.find((c) => c.fact.id === probe.fact) || all.conflicts[0]
      : all.conflicts[0];

    return { probe, best: best || null, score: best ? best.score : 0 };
  });
}

function sweep(rows, threshold) {
  const scored = rows.filter((r) => r.probe.expect === "conflict");
  const clean = rows.filter((r) => r.probe.expect === "clean");

  const hits = scored.filter((r) => {
    if (r.score < threshold) return false;
    return !r.probe.fact || (r.best && r.best.fact.id === r.probe.fact);
  }).length;

  const falsePositives = clean.filter((r) => r.score >= threshold).length;

  return {
    threshold,
    hits,
    total: scored.length,
    recall: hits / scored.length,
    falsePositives,
    cleanTotal: clean.length,
    precision: clean.length ? 1 - falsePositives / clean.length : 1,
  };
}

function main() {
  const rows = scoreAll(loadProbes());
  const thresholds = [];
  for (let t = 0.05; t <= 0.7001; t += 0.01) thresholds.push(Number(t.toFixed(2)));

  const table = thresholds.map((t) => sweep(rows, t));

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ current: 0.34, table }, null, 2));
    return;
  }

  console.log("threshold  recall        false positives");
  console.log("─────────────────────────────────────────────");
  for (const row of table) {
    if (row.threshold % 0.05 > 0.001) continue;
    const marker = Math.abs(row.threshold - 0.34) < 0.001 ? "  ← current" : "";
    console.log(
      `  ${row.threshold.toFixed(2)}     ${row.hits}/${row.total} (${(row.recall * 100).toFixed(0)}%)` +
        `      ${row.falsePositives}/${row.cleanTotal}${marker}`
    );
  }

  // The operating point: the lowest threshold that still admits no false
  // positive, because a guardrail that cries wolf gets switched off.
  const clean = table.filter((r) => r.falsePositives === 0);
  const best = clean.reduce((a, b) => (b.recall > a.recall ? b : a), clean[0]);
  const lowest = clean.reduce((a, b) => (b.threshold < a.threshold ? b : a), clean[0]);

  console.log("");
  console.log(`lowest threshold with zero false positives: ${lowest.threshold.toFixed(2)}  (${lowest.hits}/${lowest.total} caught)`);
  console.log(`best recall with zero false positives:      ${best.threshold.toFixed(2)}  (${best.hits}/${best.total} caught)`);
  console.log("");
  console.log("caveats:");
  console.log("  - 35 probes: this is a prior, not a measurement of the world");
  console.log("  - the probes were also what the rules were tuned against, so the");
  console.log("    frontier above is optimistic; treat a threshold change as a hypothesis");
}

main();
