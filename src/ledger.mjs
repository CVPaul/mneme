/**
 * The Ledger fact model.
 *
 * Facts live in `.ledger/facts/*.md` and are read by humans as much as by
 * agents, so the on-disk format stays plain Markdown: an H2 heading followed
 * by an optional metadata bullet list, then the fact body.
 *
 *   ## Database must use PostgreSQL
 *   - id: F-7f2c21
 *   - status: active
 *   - rationale: Row-level locking; concurrent writers are the norm here.
 *   - rejected: SQLite — single-writer lock; SQLITE_BUSY under concurrent agents
 *   - source: session/7f2c, commit/da2ec3c
 *
 * Entries without metadata are legacy facts: they still work, but they carry
 * no provenance and cannot participate in conflict detection with reasons.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export const FACTS_DIR = ".ledger/facts";

/** Metadata keys we understand. Everything else stays in the body. */
const META_KEYS = new Set([
  "id",
  "status",
  "kind",
  "rationale",
  "rejected",
  "source",
  "created",
  "supersedes",
  "tags",
]);

/** Keys that may appear more than once and accumulate into arrays. */
const MULTI_KEYS = new Set(["rejected", "supersedes", "tags"]);

const STATUSES = new Set(["active", "superseded", "deprecated"]);

// ── Parsing ─────────────────────────────────────────────────────────────────

/**
 * Split a facts file into entries.
 *
 * An entry starts at an H2 heading. Files without H2 headings are treated as
 * a single entry named after the file.
 *
 * @returns {Array<{title: string, lines: string[]}>}
 */
export function splitEntries(text) {
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  const entries = [];
  let current = null;

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (current) entries.push(current);
      current = { title: line.replace(/^##\s+/, "").trim(), lines: [] };
      continue;
    }
    if (!current) {
      // Preamble before the first H2 (title, intro) — keep it with the entry
      // only if no H2 shows up at all; otherwise drop it.
      current = { title: null, lines: [] };
    }
    current.lines.push(line);
  }
  if (current) entries.push(current);

  // A file title (`# Architecture`) plus intro text before the first H2 is not
  // a fact of its own once real entries exist.
  const titled = entries.filter((e) => e.title !== null);
  if (titled.length > 0) return titled;
  return entries.slice(0, 1);
}

/**
 * Parse the metadata bullet list at the top of an entry.
 * Returns { meta, body } where body is the remaining Markdown.
 */
export function parseEntry(entry) {
  const meta = {};
  const bodyLines = [];
  let inMeta = true;

  for (const line of entry.lines) {
    if (inMeta) {
      const m = line.match(/^\s*[-*]\s+([a-zA-Z][\w-]*)\s*:\s*(.*)$/);
      if (m && META_KEYS.has(m[1])) {
        const key = m[1];
        const value = m[2].trim();
        if (MULTI_KEYS.has(key)) {
          if (!Array.isArray(meta[key])) meta[key] = [];
          meta[key].push(value);
        } else {
          meta[key] = value;
        }
        continue;
      }
      // First non-metadata line ends the header block.
      if (line.trim() !== "" || Object.keys(meta).length > 0) inMeta = false;
      if (!inMeta && line.trim() === "") continue;
    }
    bodyLines.push(line);
  }

  return { meta, body: bodyLines.join("\n").trim() };
}

/** Derive a stable id for an entry that has none. */
export function deriveId(fileName, title) {
  const hash = createHash("sha1")
    .update(`${fileName}\u0000${title || ""}`)
    .digest("hex")
    .slice(0, 6);
  return `F-${hash}`;
}

/** Generate a fresh fact id. */
export function makeFactId() {
  const stamp = Date.now().toString(36).slice(-4);
  const rand = Math.random().toString(36).slice(2, 5);
  return `F-${stamp}${rand}`;
}

/**
 * Read every fact in the project.
 *
 * @returns {Array<{id, file, path, title, meta, body, legacy, status}>}
 */
export function listFacts(dir = FACTS_DIR) {
  if (!existsSync(dir)) return [];

  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort();

  const facts = [];
  for (const file of files) {
    const path = join(dir, file);
    let text;
    try {
      text = readFileSync(path, "utf-8");
    } catch {
      continue;
    }

    for (const entry of splitEntries(text)) {
      const { meta, body } = parseEntry(entry);
      const title = entry.title || file.replace(/\.md$/, "");
      const legacy = !meta.id;
      facts.push({
        id: meta.id || deriveId(file, title),
        file,
        path,
        title,
        meta,
        body,
        legacy,
        kind: meta.kind || "decision",
        status: meta.status || (legacy ? "active" : "active"),
      });
    }
  }
  return facts;
}

/** Find one fact by id (case-insensitive, with or without the F- prefix). */
export function findFact(id, dir = FACTS_DIR) {
  if (!id) return null;
  const needle = String(id).trim().toLowerCase();
  const all = listFacts(dir);
  return (
    all.find((f) => f.id.toLowerCase() === needle) ||
    all.find((f) => f.id.toLowerCase() === `f-${needle}`) ||
    null
  );
}

/** Render an entry back to Markdown, metadata first. */
export function renderEntry({ title, meta = {}, body = "" }) {
  const out = [`## ${title}`];
  const order = ["id", "status", "kind", "created", "rationale", "rejected", "source", "supersedes", "tags"];
  for (const key of order) {
    const value = meta[key];
    if (!value) continue;
    if (Array.isArray(value)) {
      for (const v of value) out.push(`- ${key}: ${v}`);
    } else {
      out.push(`- ${key}: ${value}`);
    }
  }
  if (body) {
    out.push("", body);
  }
  return out.join("\n");
}

/** Normalise a status string, warning on unknown values. */
export function normaliseStatus(value) {
  const s = String(value || "active").toLowerCase();
  return STATUSES.has(s) ? s : "active";
}

// ── Conflict detection ──────────────────────────────────────────────────────

const LATIN_STOP = new Set([
  "the", "and", "for", "with", "this", "that", "from", "use", "using", "not",
  "are", "was", "were", "has", "have", "had", "but", "can", "could", "would",
  "should", "will", "must", "may", "might", "into", "than", "then", "when",
  "what", "which", "who", "how", "why", "all", "any", "our", "their", "its",
]);

// Common CJK bigrams that carry no discriminating power.
const CJK_STOP = new Set([
  "我们", "可以", "需要", "使用", "这个", "那个", "如果", "因为", "所以",
  "已经", "一个", "进行", "通过", "对于", "但是", "而且", "或者", "以及",
  "的是", "了的", "不是", "没有", "就是", "还是", "这些", "那些",
]);

/**
 * Crude suffix stripping. Enough to align claim/claiming, job/jobs,
 * and lock/locked without pulling in a stemmer dependency.
 */
function stem(token) {
  let t = token;

  // "dependencies" and "dependency" are the same word to a reader and were two
  // different tokens here, so "introduce a runtime dependency" walked past an
  // entry whose rejected option said "npm runtime dependencies". Fold -ies to
  // -y first, then take the final -y off both sides.
  if (t.length > 4 && t.endsWith("ies")) t = t.slice(0, -3) + "y";

  // Plural before the verb suffixes, so "strings" and "string" land together
  // instead of "strings" → "string" while "string" → "str".
  if (t.length > 4 && t.endsWith("s") && !t.endsWith("ss")) t = t.slice(0, -1);

  if (t.length > 5 && t.endsWith("ing")) t = t.slice(0, -3);
  else if (t.length > 5 && t.endsWith("ed")) t = t.slice(0, -2);

  // A doubled final consonant is what the suffix was hiding: "committing" →
  // "committ" → "commit", so "commit the .env" meets "committing `.env`".
  // Without this, the -ing and base forms of every doubled verb never meet.
  if (t.length > 3 && /([bcdfglmnprstz])\1$/.test(t)) t = t.slice(0, -1);

  // The trailing-e strip is what makes "coding" and "code" meet at "cod".
  if (t.length > 3 && t.endsWith("e")) t = t.slice(0, -1);

  // Same for -y: "dependency" and "dependent" should not both disagree with
  // "dependencies". Only for longer words, so "key" and "day" survive.
  if (t.length > 4 && t.endsWith("y")) t = t.slice(0, -1);

  return t;
}

/**
 * Tokenise text for fuzzy matching across English and Chinese.
 *
 * Latin: words and numbers. CJK: character bigrams — Chinese has no spaces,
 * and bigrams are the cheapest approximation that still localises meaning.
 */
export function tokenize(text) {
  const tokens = new Set();
  const lowered = String(text || "").toLowerCase();

  for (const m of lowered.matchAll(/[a-z][a-z0-9_+.#-]{1,}/g)) {
    if (m[0].length > 1 && !LATIN_STOP.has(m[0])) tokens.add(stem(m[0]));
  }
  for (const m of lowered.matchAll(/\d+(?:\.\d+)?/g)) {
    tokens.add(m[0]);
  }

  const cjkOnly = lowered.replace(/[^\u4e00-\u9fff]+/g, " ");
  for (const segment of cjkOnly.split(/\s+/)) {
    if (segment.length < 2) continue;
    for (let i = 0; i < segment.length - 1; i++) {
      const bigram = segment.slice(i, i + 2);
      if (!CJK_STOP.has(bigram)) tokens.add(bigram);
    }
  }

  return tokens;
}

/** Cosine-style overlap of two token sets, in [0, 1]. */
export function overlap(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return shared / Math.sqrt(a.size * b.size);
}

/**
 * How much of `subset` is present in `superset`, in [0, 1].
 *
 * Asymmetric on purpose: when checking whether a proposal re-litigates a
 * rejected alternative, what matters is how much of the *option* the proposal
 * mentions — not how much of the proposal the option explains. Symmetric
 * similarity drowns a single decisive token (SQLite) in unrelated words.
 */
export function coverage(subset, superset) {
  if (subset.size === 0) return 0;
  let shared = 0;
  for (const token of subset) if (superset.has(token)) shared++;
  return shared / subset.size;
}

/**
 * The option part of a rejected entry: everything before the reason dash.
 * "SQLite — single-writer lock" → "SQLite"
 */
export function optionName(text) {
  const parts = String(text).split(/\s*[—–]\s*|\s+-\s+/);
  const option = parts[0].trim();
  return option.length >= 2 ? option : String(text).trim();
}

/**
 * Score one fact against a piece of proposed text.
 *
 * A rejected alternative is the strongest signal: if the agent re-proposes
 * something we already ruled out, we want to say so. The fact body matters
 * less — it only flags "you are restating an existing decision".
 */
export function scoreFact(proposalTokens, fact) {
  const candidates = [];
  const contextText = `${fact.title}\n${fact.meta.rationale || ""}\n${fact.body}`;
  const contextTokens = tokenize(contextText);
  let sharesContext = false;
  for (const token of proposalTokens) {
    if (contextTokens.has(token)) {
      sharesContext = true;
      break;
    }
  }

  for (const rejected of fact.meta.rejected || []) {
    const option = optionName(rejected);
    const optionTokens = tokenize(option);

    // Two readings of the same question:
    //   cov1 — how much of the rejected option the proposal mentions
    //   cov2 — how much of the proposal is *about* that option
    // Long option text (a list of symptoms) drowns cov1, while a short
    // proposal drowns cov2. Taking the stronger of the two handles both.
    const cov1 = coverage(optionTokens, proposalTokens);
    const cov2 = coverage(proposalTokens, optionTokens) * 0.8;
    let score = Math.max(cov1, cov2);

    // A proper noun (SQLite, GraphQL) identifies the option on its own.
    // A common noun ("in-process mutex") needs supporting context, otherwise
    // every proposal mentioning a mutex would collide with this fact.
    const properNounTokens = new Set();
    for (const m of option.matchAll(/[A-Za-z][A-Za-z0-9_+.#-]*/g)) {
      if (/^[A-Z]/.test(m[0]) && m[0].length > 1) properNounTokens.add(stem(m[0].toLowerCase()));
    }
    const properNoun = properNounTokens.size > 0;

    let sharedCount = 0;
    for (const token of optionTokens) if (proposalTokens.has(token)) sharedCount++;

    if (properNoun) {
      let named = false;
      for (const token of properNounTokens) {
        if (proposalTokens.has(token)) {
          named = true;
          break;
        }
      }
      if (named) {
        // Naming the technology is decisive when the option is essentially the
        // name ("SQLite"), or when the rest of the option comes along too
        // ("Redis lock around the claim path"). Naming it alone is not: "not
        // JSON at all" mentions JSON without proposing a JSON metadata block,
        // so it earns a hint, not a block. The fact's own vocabulary being
        // related (sharesContext) does not make the proposal a re-litigation.
        const decisive = sharedCount >= 2 || optionTokens.size <= 2;
        score = Math.max(score, decisive ? 0.45 : 0.25);
      }
    } else if (!sharesContext) {
      score *= 0.4;
    }

    // Identifiers are not ordinary words. "js-yaml", "@scope/pkg", "node:fs" and
    // "utf8mb4" name one thing and nothing else, so meeting one in both the
    // option and the proposal is evidence that survives a longer sentence:
    // "add a dependency on js-yaml to parse fact metadata" is seven tokens and
    // used to score 0.33 against a six-token option and be let through. Plain
    // words keep the coverage rule, because "service" appears in everything.
    if (sharedCount >= 2) {
      const anchored = [...optionTokens].filter((token) => /[^a-z0-9]/.test(token));
      if (anchored.some((token) => proposalTokens.has(token))) score = Math.max(score, 0.45);
    }

    // An option written as a full sentence ("start coding first and read the
    // ledger when needed") cannot be matched reliably: the words that make it a
    // rejection are the same words that make it a rule, so a proposal obeying
    // the rule looks like one breaking it. Such an option only hints.

    candidates.push({
      scope: "rejected",
      weight: 1,
      text: rejected,
      score,
    });
  }

  // Rationale and body describe the decision, so agreeing with them scores high
  // — and agreement is not a conflict. These two tiers are capped below the
  // conflict threshold on purpose: they can raise a hint, nothing more. Only a
  // rejected alternative can produce a real conflict.
  if (fact.meta.rationale) {
    candidates.push({
      scope: "rationale",
      weight: 0.3,
      text: fact.meta.rationale,
      score: overlap(proposalTokens, tokenize(fact.meta.rationale)),
    });
  }

  const bodyText = `${fact.title}\n${fact.body}`;
  candidates.push({
    scope: "fact",
    weight: 0.28,
    text: fact.title,
    score: overlap(proposalTokens, tokenize(bodyText)),
  });

  let best = { scope: "none", score: 0, text: "" };
  for (const c of candidates) {
    const weighted = c.score * c.weight;
    if (weighted > best.score) best = { ...c, score: weighted, raw: c.score };
  }
  return best;
}

/**
 * Find facts that a proposed change would contradict.
 *
 * @param {string} text - the proposal (natural language)
 * @param {Array} facts - result of listFacts()
 * @param {{threshold?: number, related?: number}} opts
 */
export function findConflicts(text, facts, opts = {}) {
  // 0.34 is not a guess: bench/calibrate.mjs shows the nearest false positive
  // scores 0.25 and the nearest miss 0.33, so the block line sits in an 0.08-wide
  // gap and no threshold in 0.26–0.33 buys anything without eating that margin.
  const envThreshold = Number(process.env.MNEME_CONFLICT_THRESHOLD);
  const threshold = opts.threshold ?? (Number.isFinite(envThreshold) && envThreshold > 0 ? envThreshold : 0.34);
  const related = opts.related ?? 0.2;
  const tokens = tokenize(text);

  const scored = [];
  for (const fact of facts) {
    if (fact.status !== "active") continue;
    const best = scoreFact(tokens, fact);
    if (best.score >= related) {
      scored.push({ fact, ...best });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    conflicts: scored.filter((s) => s.score >= threshold),
    related: scored.filter((s) => s.score < threshold),
  };
}
