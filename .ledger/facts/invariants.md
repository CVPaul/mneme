# Invariants — Hard Constraints

## Three-Layer Separation Principle

- id: F-inv01
- status: active
- rationale: A fact that is also a task cannot be audited; a task that is also a fact cannot be re-decided
- rejected: store task progress in the ledger — progress changes daily and would make the ledger unreadable
- rejected: keep architecture decisions only in bead notes — notes are closed with the bead and disappear from the session-start read
- rejected: let an agent write to facts without human approval — an unverified hypothesis becomes authority for every later session
- rejected: one bead covering a whole module — no verifiable completion condition, so progress cannot be tracked

1. **Facts and state must not be mixed**
   - Ledger stores only confirmed long-term facts — no task progress or temporary conclusions
   - Beads stores only task state and progress — no architecture decisions or long-term facts
   - Information transfer between layers must be explicit, never implicit

2. **Ledger immutability**
   - Once written, Ledger facts must not be unilaterally modified or deleted by agents
   - If an agent finds facts contradicting current reality, it must **raise the contradiction** rather than edit directly
   - Modifying Ledger content requires human approval

3. **Beads atomicity**
   - Every bead must be a clear, verifiable task
   - No vague beads that cannot be objectively judged as complete or incomplete
   - No oversized beads — break them into sub-tasks or use an epic

## Information Writing Rules

- id: F-inv02
- status: active
- rationale: The ledger is only useful while every entry in it is true; one speculative entry costs every later session
- rejected: record a hypothesis now and verify it later — later never comes, and the entry is read as fact in the meantime
- rejected: let agent reasoning override a ledger fact — the fact exists precisely because reasoning got it wrong once

4. **Only record confirmed information**
   - Ledger must not contain: temporary ideas, unverified hypotheses, speculative conclusions
   - Information must be verified or human-approved before being written to facts

5. **Priority chain**
   - Ledger facts take priority **over** conversation history
   - Ledger facts take priority **over** agent reasoning
   - When they conflict, Ledger wins unless there is clear evidence to overturn it

## Session Behavior Rules

- id: F-inv03
- status: active
- rationale: A session that starts from memory instead of state re-derives what was already decided
- rejected: code-first workflow — by the time the reading starts, the approach is already chosen
- rejected: work on several beads in one session — context fills with unrelated state and none of them finish
- rejected: let compaction drop state that was not flushed — the next session cannot tell "not done" from "forgotten"

6. **Every session must begin by reading all three layers**
   - Read Ledger facts → check Beads via `mneme ready` / `mneme list` → then start executing
   - Skipping any step is prohibited

7. **Single focus principle**
   - Each session selects exactly one bead as its focus
   - No working on multiple unrelated beads in a single session

8. **Must persist before compaction**
   - Before context compaction, confirmed conclusions must be written to Beads (`mneme update --notes`)
   - If a new long-term fact is discovered, it must be proposed to Ledger
   - Principle: **you can lose the reasoning process, but you must not lose state or facts**

## Beads Usage Rules

- id: F-inv04
- status: active
- rationale: One command surface keeps every operation scriptable and reviewable in a diff
- rejected: use bd edit for changes — it opens an interactive editor and hangs a non-interactive agent
- rejected: markdown TODO lists for task tracking — invisible to the next session, and they drift from the real state
- rejected: text priorities like high/medium/low — not comparable, not sortable

9. **Manage tasks through mneme CLI**
   - Use `mneme create` to create tasks (must specify `--title`, `--description`, `--type`, `-p`)
   - Use `mneme update` to update tasks (never use `bd edit` — it opens an interactive editor)
   - Use `mneme close` to close completed tasks
   - Use `mneme dep add` to manage dependencies

10. **Priorities use numbers 0–4**
    - 0 = Critical, 1 = High, 2 = Medium (default), 3 = Low, 4 = Backlog
    - Do not use text descriptions like "high" / "medium" / "low"

## Format and Naming Rules

- id: F-inv05
- status: active
- rationale: Facts are read far more often than written, and they must stay diffable in git
- rejected: YAML front matter for facts — needs a parser we refuse to depend on, and half-implemented YAML is worse than none
- rejected: hand-edit `.beads/` or issue ids — the database owns them, and a manual edit desynchronises every later sync

11. **Ledger facts use Markdown format**
    - Each file has a clear topical scope
    - Use numbering for easy reference

12. **Beads are managed through mneme CLI**
    - Data is stored in a Dolt database (`.beads/` directory)
    - IDs are prefixed and hashed (e.g. `mneme-yzr`) and must not be manually edited
