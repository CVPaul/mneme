# Decisions

Decision records for mneme itself. Each entry states what was chosen, why, and what
was ruled out. The `rejected` lines are what `mneme check` matches against, so an
agent cannot quietly re-open a question that was already settled.

## Zero npm dependencies

- id: F-dec01
- status: active
- created: 2026-12-09
- rationale: The CLI is installed globally and has to run in locked-down and offline environments; a dependency tree also turns every install into a supply-chain decision
- rejected: npm runtime dependencies (js-yaml, zod, commander) — inverts the install guarantee and adds a resolution failure mode for a tool whose job is to work when other things don't
- source: migration/0.3.0

Node built-ins only: `node:fs`, `node:path`, `node:child_process`, `node:net`,
`node:crypto`, `node:os`. Front-matter parsing, tokenising, and HTTP all live in
`src/` rather than in a package.

## Ledger facts require human approval

- id: F-dec02
- status: active
- created: 2026-12-09
- rationale: A fact that an agent can write is a fact an agent can be wrong about, and future sessions treat the ledger as authority
- rejected: letting agents write `.ledger/facts/` directly — unverified hypotheses enter the ledger and are then cited as established fact
- source: migration/0.3.0

The only write path is `mneme propose` followed by a human `mneme review --approve`.

## Every OS interaction goes through src/platform.mjs

- id: F-dec03
- status: active
- created: 2026-12-09
- rationale: Windows has no `command -v`, `ps aux`, `/dev/tcp`, `nohup` or `kill`; scattering shell strings made the CLI silently unusable there
- rejected: shell one-liners (`command -v`, `ps aux`, `/dev/tcp`, `nohup`, `kill`) — fail on Windows, and every call site has to re-solve quoting
- rejected: requiring WSL or Git Bash on Windows — a dependency the tool promised not to have
- source: commit/da2ec3c

Executable lookup, command execution, port probing, PID discovery and process
termination each have one implementation, chosen by platform inside that module.

## bd owns its Dolt instance; mneme does not require a shared server

- id: F-dec04
- status: active
- created: 2026-12-09
- rationale: bd 1.x runs Dolt embedded by default and starts its own server when needed, so a second mneme-managed server is dead weight and a failure mode
- rejected: requiring a mneme-managed Dolt server on port 3307 — doctor reported the task layer broken while `bd` worked fine
- rejected: probing a fixed port to decide whether beads is healthy — measures the wrong thing
- source: commit/f0c901b

Health is decided by asking `bd` whether it can read its database. `mneme up dolt`
remains available for shared-server setups, but nothing depends on it.

## Fact metadata is a Markdown bullet list

- id: F-dec05
- status: active
- created: 2026-12-09
- rationale: Facts must stay readable and editable by hand, and the parser must not pull in a dependency
- rejected: YAML front matter — needs a YAML parser, and half-implemented YAML is worse than none
- rejected: JSON metadata block — unreadable in a diff, and nobody edits it by hand
- source: commit/a72ee59

An unknown key stays in the body rather than failing the parse, so hand-written
additions never break the ledger.

## Conflict detection is an exit code, not a suggestion

- id: F-dec06
- status: active
- created: 2026-12-09
- rationale: A rule that only lives in a document is not enforced; the same check has to be callable from a terminal, a script, and the agent loop
- rejected: documenting the rule in AGENTS.md only — agents skip steps they are not stopped at
- rejected: prompt-level reminders — no reliable failure signal, and they accumulate in history
- source: commit/a72ee59

`mneme check` exits 2 on contradiction. The agent plugin calls it before writing a
proposal and refuses on conflict.

## Conflict scoring is coverage-based, not similarity-based

- id: F-dec07
- status: active
- created: 2026-12-09
- rationale: What matters is whether the proposal mentions a rejected option, not whether two blobs of prose look alike
- rejected: symmetric cosine similarity — scored a real conflict 0.16 because one decisive token was diluted by unrelated words
- rejected: exact keyword matching — misses paraphrase, and fails on Chinese without a segmenter
- source: commit/a72ee59

Tier 1 compares against the rejected option before its reason dash. Proper nouns
match alone; common nouns additionally require domain overlap with the fact.

## Learned associations are evidence, never weights
- id: F-12i6pi6
- status: active
- created: 2026-12-10
- rationale: A guardrail's authority is that every refusal can be restated as 'F-dec01 rejected this, on this date, and a person approved that'. A learned weight cannot be restated that way, cannot be diffed, and drifts toward whatever an agent types most. Recorded evidence can rise to a proposal and be approved; a weight cannot.
- rejected: thicken fact-to-fact links by co-occurrence count — measures the agent's phrasing habits and drifts without a human decision
- rejected: learn relevance weights from usage and feed them into the conflict score — not diffable, not restatable when refusing a commit
- rejected: auto-merge facts that keep appearing together — merging is a decision, and only a person may take it
- source: commit/f14ddad
