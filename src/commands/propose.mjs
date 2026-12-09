/**
 * mneme propose — Propose a new fact for Ledger.
 *
 * Creates a pending proposal in `.ledger/proposals/` that requires
 * human review via `mneme review` before being written to facts.
 *
 * Usage:
 *   mneme propose --file=architecture --content="..." --reason="..."
 *   mneme propose --file=pitfalls --content="..." --reason="..."
 *
 * Options:
 *   --file      Target facts file name (without .md extension)
 *   --content   The fact content to append
 *   --reason    Why this qualifies as a long-term fact
 *   --action    append (default) | create
 */

import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { makeFactId } from "../ledger.mjs";
import { log, color } from "../utils.mjs";

const PROPOSALS_DIR = ".ledger/proposals";
const FACTS_DIR = ".ledger/facts";

/**
 * Parse --key=value and --key "value" style args.
 * Repeated keys accumulate into arrays.
 */
function parseArgs(args) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;

    let key;
    let value;
    const eqIdx = arg.indexOf("=");
    if (eqIdx !== -1) {
      key = arg.slice(2, eqIdx);
      value = arg.slice(eqIdx + 1);
    } else {
      key = arg.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith("--")) {
        value = next;
        i++;
      } else {
        value = true;
      }
    }

    if (result[key] !== undefined) {
      if (!Array.isArray(result[key])) result[key] = [result[key]];
      result[key].push(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function asArray(value) {
  if (value === undefined || value === null || value === false) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Generate a short proposal ID from timestamp + content hash.
 */
function generateId(content) {
  const ts = Date.now().toString(36);
  const hash = createHash("sha256")
    .update(content + ts)
    .digest("hex")
    .slice(0, 4);
  return `p-${ts.slice(-4)}${hash}`;
}

export async function propose(args) {
  const opts = parseArgs(args);

  // Validate required fields
  if (!opts.file) {
    console.error(`
Usage: mneme propose --file=<facts-file> --content="<fact>" --reason="<why>"

Options:
  --file        Target facts file (e.g. architecture, invariants, pitfalls)
  --content     The fact content to append
  --reason      Why this qualifies as a long-term fact
  --rationale   The technical justification (what --why will answer later)
  --rejected    Alternative ruled out: "Option — why it fails" (repeatable)
  --supersedes  Fact id this proposal replaces (optional)
  --from        Read content from a file instead of --content (long text)
  --action      append (default) | create | replace

Example:
  mneme propose --file=architecture \\
    --content="Task scheduler uses PostgreSQL advisory locks for job claiming" \\
    --reason="Verified under 8 concurrent agents" \\
    --rationale="Row locks serialize claims without an external queue" \\
    --rejected "SQLite — single-writer lock; SQLITE_BUSY with concurrent agents" \\
    --rejected "in-process mutex — does not survive multiple processes"
`);
    process.exit(1);
  }

  if (!opts.reason) {
    log.fail('--reason is required. Why is this a long-term fact?');
    process.exit(1);
  }

  const action = opts.action || "append";
  if (!["append", "create", "replace"].includes(action)) {
    log.fail(`Invalid action: ${action}. Use "append", "create" or "replace".`);
    process.exit(1);
  }

  // Long content (or a whole-file rewrite) comes from a file: shell command
  // lines are capped at ~8K on Windows and ~2MB elsewhere, and quoting a facts
  // file through --content is how encoding damage happens.
  let content = opts.content;
  if (opts.from) {
    const fromPath = String(opts.from);
    if (!existsSync(fromPath)) {
      log.fail(`--from file not found: ${fromPath}`);
      process.exit(1);
    }
    content = readFileSync(fromPath, "utf-8");
  }

  if (!content) {
    log.fail("--content is required. What fact do you want to propose?");
    process.exit(1);
  }

  if (!opts.reason) {
    log.fail("--reason is required. Why is this a long-term fact?");
    process.exit(1);
  }

  // Validate target file exists (for append) or doesn't exist (for create)
  const targetFile = opts.file.endsWith(".md") ? opts.file : `${opts.file}.md`;
  const targetPath = join(FACTS_DIR, targetFile);

  if (action === "append" && !existsSync(targetPath)) {
    log.fail(`Facts file not found: ${targetPath}`);
    const available = existsSync(FACTS_DIR)
      ? readdirSync(FACTS_DIR)
          .filter((f) => f.endsWith(".md"))
          .map((f) => f.replace(/\.md$/, ""))
      : [];
    if (available.length > 0) {
      console.log(`Available files: ${available.join(", ")}`);
    }
    console.log('Use --action=create to propose a new facts file.');
    process.exit(1);
  }

  if (action === "replace" && !existsSync(targetPath)) {
    log.fail(`Cannot replace a missing facts file: ${targetPath}`);
    process.exit(1);
  }

  // Create proposals directory
  if (!existsSync(PROPOSALS_DIR)) {
    mkdirSync(PROPOSALS_DIR, { recursive: true });
  }

  // Build proposal
  const id = generateId(content);
  const proposal = {
    id,
    factId: makeFactId(),
    file: targetFile,
    action,
    content,
    reason: opts.reason,
    rationale: opts.rationale || null,
    rejected: asArray(opts.rejected),
    supersedes: asArray(opts.supersedes),
    status: "pending",
    created: new Date().toISOString(),
  };

  if (!opts.rationale) {
    log.warn(
      "no --rationale given: a fact without justification cannot stop\n" +
        "future decisions from being re-litigated. See mneme facts --why <id>.",
    );
  }

  // Write proposal file
  const proposalPath = join(PROPOSALS_DIR, `${id}.json`);
  writeFileSync(proposalPath, JSON.stringify(proposal, null, 2) + "\n", "utf-8");

  log.ok(`Proposal created: ${color.bold(id)}`);
  console.log(`  File:    ${targetFile}`);
  console.log(`  Action:  ${action}`);
  console.log(`  Content: ${String(content).slice(0, 80).replace(/\n/g, " ")}${String(content).length > 80 ? "..." : ""}`);
  console.log(`  Reason:  ${opts.reason}`);
  if (proposal.rationale) console.log(`  Why:     ${proposal.rationale}`);
  for (const rejected of proposal.rejected) console.log(`  Rejected: ${rejected}`);
  console.log();
  console.log(color.dim(`Fact id:   ${proposal.factId}  (visible after approval via mneme facts --why)`));
  console.log(color.dim(`Review with: mneme review`));
  console.log(color.dim(`Approve:     mneme review ${id} --approve`));
}
