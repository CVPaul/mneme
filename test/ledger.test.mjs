/**
 * Unit tests for the matching layer.
 *
 * These cover the behaviour that broke twice during development: stemming,
 * option extraction, and the asymmetry between "mentions the option" and
 * "is about the option".
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize, coverage, optionName, findConflicts } from "../src/ledger.mjs";

test("tokenize collapses inflections onto one token", () => {
  const same = (a, b) => {
    const ta = [...tokenize(a)];
    const tb = [...tokenize(b)];
    assert.deepEqual(ta, tb, `${a} vs ${b}`);
  };

  same("coding", "code");
  same("claims", "claim");
  same("cached", "cache");
  same("SQLite", "sqlite");
  same("strings", "string");
});

test("tokenize keeps CJK as bigrams", () => {
  const tokens = tokenize("浮点数");
  assert.ok(tokens.has("浮点"));
  assert.ok(tokens.has("点数"));
  assert.equal(tokens.has("浮"), false);
});

test("tokenize drops stop words but keeps technology names", () => {
  const tokens = tokenize("use the SQLite for storage");
  assert.deepEqual([...tokens], [...tokenize("sqlite storage")]);
});

test("coverage is asymmetric", () => {
  const small = tokenize("sqlite");
  const big = tokenize("sqlite is a single writer lock with busy errors");
  assert.equal(coverage(small, big), 1);
  assert.ok(coverage(big, small) < 0.5);
});

test("optionName keeps the part before the reason dash", () => {
  assert.equal(optionName("SQLite — single-writer lock"), "SQLite");
  assert.equal(optionName("Redis lock around the claim path - a second system"), "Redis lock around the claim path");
  assert.equal(optionName("plain option"), "plain option");
});

test("a doubled consonant after -ing still meets its base form", () => {
  // "committing" stems to "committ"; without collapsing the doubled consonant it
  // never meets "commit", so the entry's own rejected option walks straight past.
  const facts = [
    {
      id: "F-2",
      status: "active",
      title: "Secrets never enter the repository",
      meta: {
        rationale: "A clone is permanent",
        rejected: ["committing .env for convenience — one clone leaks every key"],
      },
      body: "",
      kind: "decision",
    },
  ];

  assert.equal(findConflicts("commit the .env file for convenience", facts).conflicts.length, 1);
});

test("a rejected technology is a conflict, an unrelated mention is not", () => {
  const facts = [
    {
      id: "F-1",
      status: "active",
      title: "Task claiming uses PostgreSQL advisory locks",
      meta: {
        rationale: "Row locks serialize claims without an external queue",
        rejected: ["SQLite — single-writer lock", "Redis lock around the claim path — a second system"],
      },
      body: "Row locks are enough.",
      kind: "decision",
    },
  ];

  const hit = findConflicts("switch task claiming to SQLite", facts);
  assert.equal(hit.conflicts.length, 1);
  assert.equal(hit.conflicts[0].fact.id, "F-1");

  assert.equal(findConflicts("cache exchange rates in Redis", facts).conflicts.length, 0);
});

test("rationale and body matches are hints, never conflicts", () => {
  const facts = [
    {
      id: "F-2",
      status: "active",
      title: "Read the ledger at session start",
      meta: {
        rationale: "Facts are read at every session start, so their size is a permanent tax",
        rejected: [],
      },
      body: "Read Ledger facts before writing code.",
      kind: "decision",
    },
  ];

  const result = findConflicts("read the ledger facts at session start", facts);
  assert.equal(result.conflicts.length, 0);
});

test("an entry that is not a decision is skipped by status", () => {
  const facts = [
    {
      id: "F-3",
      status: "superseded",
      title: "Task claiming uses SQLite",
      meta: { rejected: ["PostgreSQL — another service to run"] },
      body: "",
      kind: "decision",
    },
  ];
  assert.equal(findConflicts("use PostgreSQL for claiming", facts).conflicts.length, 0);
});

test("MNEME_CONFLICT_THRESHOLD moves the block line", () => {
  const facts = [
    {
      id: "F-1",
      status: "active",
      title: "Task claiming uses PostgreSQL advisory locks",
      meta: { rejected: ["Redis lock around the claim path — a second system that can be down"] },
      body: "",
    },
  ];
  // Scores 0.25: related to the fact, but caching is not re-litigating the lock.
  const proposal = "cache exchange rates in Redis for 60 seconds";

  // The probe sits in the hint band by default, and a project with different
  // vocabulary can move the line without a code change.
  assert.equal(findConflicts(proposal, facts).conflicts.length, 0);

  process.env.MNEME_CONFLICT_THRESHOLD = "0.10";
  try {
    assert.equal(findConflicts(proposal, facts).conflicts.length, 1);
  } finally {
    delete process.env.MNEME_CONFLICT_THRESHOLD;
  }
});