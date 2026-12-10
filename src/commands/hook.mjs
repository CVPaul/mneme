/**
 * mneme hook — one entry point that any harness can call.
 *
 * Every agent harness that can run a subprocess has *some* way to say "before
 * you edit that, ask this program" — a shell hook, a plugin event, an
 * extension callback. What they disagree on is the payload. So the contract
 * here is deliberately small:
 *
 *   stdin  — whatever JSON the harness sends (shape unknown, we look for it)
 *   stdout — a message for the model, or JSON with --json
 *   exit   — 0 allow, 2 block. This is the convention Claude Code uses and the
 *            one the shims in `mneme setup` translate to their own shape.
 *
 * Nothing here depends on a protocol, a port, or a package.
 */

import { readFileSync } from "node:fs";
import { listFacts, findConflicts, optionName } from "../ledger.mjs";
import { color } from "../utils.mjs";

// Keys that carry a proposal in the harnesses we support. Anything else
// (file_path, session_id, tool_name) is context, not something to check.
const PROPOSAL_KEYS = new Set([
  "command",
  "cmd",
  "content",
  "new_string",
  "newString",
  "new_text",
  "replacement",
  "code",
  "patch",
  "diff",
  "text",
  "proposal",
  "input",
  "args",
  "arguments",
  "message",
  "prompt",
]);

/** Collect the strings a harness might be asking about, strongest keys first. */
function extractProposal(payload) {
  const strong = [];
  const weak = [];

  const walk = (node, key, depth) => {
    if (depth > 12 || node === null || node === undefined) return;
    if (typeof node === "string") {
      if (!node.trim()) return;
      if (key && PROPOSAL_KEYS.has(key)) strong.push(node);
      else weak.push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1);
    }
  };

  walk(payload, null, 0);
  const chosen = strong.length > 0 ? strong : weak;
  return chosen.join("\n").slice(0, 8000);
}

function readStdin() {
  if (process.stdin.isTTY) return "";
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}

function parsePayload(raw) {
  if (!raw) return null;
  // A BOM on stdin is common (PowerShell pipes, Windows redirection) and makes
  // JSON.parse throw. Falling back to "the whole thing is the proposal" then
  // checks the JSON envelope itself, so `{"tool_name":"Bash"}` starts matching
  // rejections that mention Bash. Strip it before deciding anything.
  const clean = raw.replace(/^\uFEFF/, "").trim();
  if (!clean) return null;
  try {
    return JSON.parse(clean);
  } catch {
    // Some hooks pass plain text rather than JSON. Treat it as the proposal.
    return clean;
  }
}

/** A compact, budgeted digest of the ledger — what a session should start with. */
function brief({ maxEntries = 30 } = {}) {
  const facts = listFacts().filter((f) => f.kind !== "note");
  const notes = listFacts().filter((f) => f.kind === "note");
  const enforceable = facts.filter((f) => (f.meta.rejected || []).length > 0);

  const lines = [];
  lines.push(
    `Ledger: ${facts.length} decision(s), ${enforceable.length} with rejected alternatives` +
      (notes.length ? `, ${notes.length} reference note(s)` : ""),
  );

  for (const fact of facts.slice(0, maxEntries)) {
    const rejected = fact.meta.rejected || [];
    lines.push(`- ${fact.id}  ${fact.title}` + (rejected.length ? `  [${rejected.length} rejected]` : ""));
  }
  if (facts.length > maxEntries) {
    lines.push(`  … ${facts.length - maxEntries} more (mneme facts)`);
  }

  lines.push("");
  lines.push("Before a non-trivial decision: mneme check \"<what you are about to do>\"");
  return lines.join("\n");
}

function blockedBy(text) {
  const result = findConflicts(text, listFacts().filter((f) => f.kind !== "note"));
  return result.conflicts;
}

function describe(conflict, proposal) {
  const fact = conflict.fact;
  const line = `mneme: already decided — ${fact.id} ${fact.title}`;
  const why = conflict.scope === "rejected" ? optionName(conflict.text) : fact.meta.rationale || "";
  const where = fact.file ? `\n  in ${fact.file}` : "";
  const shown = String(proposal || "").replace(/\s+/g, " ").trim().slice(0, 160);
  return (
    `${line}\n` +
    (why ? `  rejected earlier: ${why}\n` : "") +
    (shown ? `  you were about to: ${shown}${shown.length >= 160 ? "…" : ""}` : ``) +
    `${where}\n` +
    `\nIf that decision is genuinely outdated, propose a replacement — do not override it silently.`
  );
}

export async function hookCommand(args) {
  const event = args.find((a) => !a.startsWith("-")) || "pre-tool";
  const json = args.includes("--json");
  const quiet = args.includes("--quiet") || args.includes("--silent");

  const payloadFlag = args.find((a) => a.startsWith("--payload="));
  const raw = payloadFlag ? payloadFlag.slice("--payload=".length) : readStdin();
  const payload = parsePayload(raw);

  if (event === "session-start" || event === "sessionstart" || event === "start") {
    const text = brief();
    if (json) {
      const facts = listFacts().filter((f) => f.kind !== "note");
      process.stdout.write(
        JSON.stringify({ event: "session-start", text, decisions: facts.length }, null, 2) + "\n",
      );
    } else if (!quiet) {
      process.stdout.write(text + "\n");
    }
    return 0;
  }

  if (event === "pre-tool" || event === "pretool" || event === "check") {
    const proposal = typeof payload === "string" ? payload : extractProposal(payload);
    if (!proposal.trim()) {
      // Nothing to check is not a failure. A hook that blocks on unrecognised
      // payloads would break every harness whose schema we have not seen.
      if (json) process.stdout.write(JSON.stringify({ event: "pre-tool", decision: "allow", reason: "no proposal found" }) + "\n");
      return 0;
    }

    const conflicts = blockedBy(proposal);
    if (conflicts.length === 0) {
      if (json) {
        process.stdout.write(JSON.stringify({ event: "pre-tool", decision: "allow" }) + "\n");
      }
      return 0;
    }

    const message = describe(conflicts[0], proposal);
    if (json) {
      process.stdout.write(
        JSON.stringify(
          {
            event: "pre-tool",
            decision: "block",
            reason: message,
            fact: conflicts[0].fact.id,
            title: conflicts[0].fact.title,
            score: Number(conflicts[0].score.toFixed(2)),
          },
          null,
          2,
        ) + "\n",
      );
    } else {
      // stderr, because that is what Claude Code feeds back to the model.
      process.stderr.write(message + "\n");
      if (!quiet) {
        process.stderr.write(
          color.dim(`  (mneme check hit ${conflicts.length} of ${listFacts().length} entries)`) + "\n",
        );
      }
    }
    return 2;
  }

  process.stderr.write(`mneme hook: unknown event "${event}"\n`);
  process.stderr.write(`  events: session-start, pre-tool\n`);
  return 1;
}

export { brief, extractProposal };
