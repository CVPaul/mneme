# AGENTS.md

Rules for AI coding agents operating within a mneme-managed project.

This file is read by the agent at the start of every session. It defines what agents are allowed to do, what they are not allowed to do, and how to prioritize conflicting information.

## Context priority order

When information conflicts, resolve it using this priority chain (highest first):

| Priority | Source | Example |
|----------|--------|---------|
| 1 (highest) | **Ledger facts** (`.ledger/facts/`) | "Database must use PostgreSQL" |
| 2 | **This file** (AGENTS.md) | "Never skip the startup sequence" |
| 3 | **Beads task state** (`mneme ready`, `mneme list`) | "Auth module is in progress" |
| 4 | **User instructions** in the current session | "Focus on the auth module first" |
| 5 (lowest) | **Agent reasoning** and conversation history | "I think we should use SQLite" |

If an agent's reasoning contradicts an Ledger fact, the fact wins. If the agent believes the fact is outdated, it must raise the contradiction to the user rather than silently overriding it.

## What agents are allowed to do

### Read from all three layers

- Read all files in `.ledger/facts/` at session start
- Run `mneme ready` and `mneme list` to check task state
- Read any project file needed for the current task

### Manage tasks through mneme

- Claim a task: `mneme update <id> --status=in_progress`
- Record progress: `mneme update <id> --notes="what was done"`
- Create sub-tasks: `mneme create --title="..." --description="..." --type=task -p 2`
- Add dependencies: `mneme dep add <child> <parent>`
- Close completed work: `mneme close <id> --reason="what was accomplished"`

### Propose facts (with human approval)

- Propose new long-term facts: `mneme propose --file=<name> --content="..." --reason="..." --rationale="..." --rejected="Option — why it fails"`
- A proposal must specify: which facts file, the exact content, why it qualifies as a long-term fact, and **why the obvious alternatives were rejected**
- The proposal is not written to facts until a human approves it via `mneme review`

### Check before deciding

Before acting on any non-trivial design or technology decision:

```bash
mneme check "<what you are about to do>"
```

Exit code `2` means a fact in the ledger already rejected this. The fact wins. If you believe it is outdated, say so to the user — never quietly override it.

### Execute code operations

- Read, analyze, and modify code files
- Run commands (build, test, lint, etc.)
- Create commits and push to remote
- All code operations must serve the current focused task

### Persist state before compaction

When context is getting long or a milestone is reached:
- Flush confirmed conclusions to Beads: `mneme update <id> --notes="..."`
- Propose any discovered facts to Ledger
- Close completed tasks or update notes with current progress and blockers
- Then allow compaction to proceed

### Complete sessions cleanly

Before ending a session:
1. Create tasks for any remaining work: `mneme create`
2. Run quality gates if code changed (tests, linters, builds)
3. Close finished tasks, update in-progress tasks with notes
4. Push to remote — this is mandatory:
   ```bash
   git pull --rebase
   git push
   git status  # Must show "up to date with origin"
   ```
5. If push fails, resolve and retry until it succeeds

## What agents are not allowed to do

### Never skip the startup sequence

Every session must begin with:
1. Read `.ledger/facts/` (all files) — including each fact's `rationale` and `rejected` alternatives
2. Run `mneme ready` and `mneme list --status=open`
3. Pick one task as the session focus
4. Run `mneme check` on the approach you intend to take, before writing code
5. Begin work

Skipping any step is prohibited. Do not start coding before reading facts and tasks.

### Never re-litigate a decided question

- Every fact records the alternatives that were ruled out, with reasons
- Do not propose, implement, or argue for one of those alternatives as if it were new
- If new evidence genuinely invalidates the old decision, raise it explicitly to the user, then propose a replacement with `--supersedes=<fact-id>`
- Silence is not permission: do not "just try it and see" on a decision that was already made

### Never modify Ledger facts directly

- Do not edit, delete, or overwrite files in `.ledger/facts/`
- Do not write unverified hypotheses, temporary conclusions, or speculative analysis to facts
- The only path to changing facts is `mneme propose` followed by human `mneme review --approve`

### Never recover state from conversation history

- Do not reconstruct task progress from earlier messages in the conversation
- All task state must come from Beads (`mneme list`, `mneme show`)
- If a bead's notes are empty, ask the user rather than guessing from context

### Never work on multiple unrelated tasks

- Each session focuses on one task (one bead)
- Do not switch between unrelated tasks within a single session
- If a new urgent task is discovered, create it as a bead and let the next session pick it up

### Never create vague tasks

- Every bead must have a clear, verifiable completion condition
- Bad: "Improve performance" — no way to know when it's done
- Good: "Reduce API response time below 200ms for /users endpoint"

### Never use bd edit

- `bd edit` opens an interactive editor (`$EDITOR`), which hangs non-interactive agents
- Always use `mneme update <id>` with flags (`--notes`, `--status`, `--title`, `--description`)

### Never use markdown TODOs for task tracking

- All task tracking goes through mneme/beads
- Do not create TODO lists in markdown files, code comments, or any other format
- Do not use external issue trackers

### Never stop before pushing

- Work is not complete until `git push` succeeds
- Do not say "ready to push when you are" — push immediately
- If push fails, resolve the conflict and retry

## Session lifecycle

### 1. Startup

```bash
# Read long-term facts
cat .ledger/facts/*.md

# Check available work
mneme ready
mneme list --status=open
mneme list --status=in_progress

# Claim a task
mneme update <id> --status=in_progress
```

### 2. Execution

Work on the focused task. After each milestone:

```bash
mneme update <id> --notes="Completed X. Next step: Y."
```

If you discover a sub-task:

```bash
mneme create --title="Sub-task title" --description="Context" --type=task -p 2
mneme dep add <new-id> <parent-id>
```

### 3. Pre-compaction

When context is growing long or you've finished a milestone:

1. Write confirmed conclusions to Beads notes
2. Propose any new facts via `mneme propose`
3. Close completed tasks or update notes with blockers

Principle: **you can lose the reasoning, but you must not lose the state or the facts.**

### 4. Completion

```bash
# Close finished work
mneme close <id> --reason="Summary of what was done"

# Create tasks for remaining work
mneme create --title="Follow-up" --description="..." --type=task -p 2

# Push everything
git pull --rebase && git push
```

## Information routing

When you encounter new information, classify it immediately:

```
New information
  │
  ├─ Will this matter in 6 months?
  │    ├─ Yes + it's a fact/constraint/lesson  → Propose to Ledger
  │    ├─ Yes + it's a task or progress update → Write to Beads
  │    └─ No  → Will the next session need it?
  │              ├─ Yes → Write to Beads (notes or new task)
  │              └─ No  → Keep in context, don't persist
```

| Information | Layer | Action |
|---|---|---|
| "This project uses event sourcing" | Ledger | `mneme propose --file=architecture` |
| "Never call the payments API without idempotency keys" | Ledger | `mneme propose --file=invariants` |
| "Batch size over 1000 causes OOM" | Ledger | `mneme propose --file=performance_rules` |
| "The config parser silently drops unknown keys" | Ledger | `mneme propose --file=pitfalls` |
| "Need to add rate limiting to the API" | Beads | `mneme create --title="Add API rate limiting"` |
| "Rate limiting: token bucket implemented, need tests" | Beads | `mneme update <id> --notes="..."` |
| "This function returns null on line 47" | Context | Don't persist |

### Proposing facts: threshold check

Before proposing a fact, verify all five conditions:

- [ ] The information has been verified (not a hypothesis or guess)
- [ ] Future sessions will repeatedly need it (not one-time)
- [ ] It won't become outdated quickly (not a temporary state)
- [ ] No equivalent fact already exists in `.ledger/facts/`
- [ ] `mneme check "<the decision>"` returns no conflict (exit 0)

All five must pass. Then propose and wait for human approval.

### Recording a decision: what makes it useful later

A fact that only states the conclusion cannot stop anyone from re-deciding.
Record the reasoning alongside it:

```bash
mneme propose --file=architecture \
  --content="Task claiming uses PostgreSQL advisory locks" \
  --reason="Verified under 8 concurrent agents in staging" \
  --rationale="Row locks serialize claims without an external queue" \
  --rejected="SQLite — single-writer lock; SQLITE_BUSY with concurrent agents" \
  --rejected="in-process mutex — does not survive multiple processes"
```

The `--rejected` lines are what `mneme check` matches against in future
sessions. Without them the fact is a claim; with them it is a decision.

## Task management reference

### Issue types

| Type | Use for |
|---|---|
| `bug` | Something broken |
| `feature` | New functionality |
| `task` | Work items: tests, docs, refactoring |
| `epic` | Large feature with sub-tasks |
| `chore` | Maintenance: dependencies, tooling |

### Priorities

| Priority | Level | Use for |
|---|---|---|
| `0` / P0 | Critical | Security, data loss, broken builds |
| `1` / P1 | High | Major features, important bugs |
| `2` / P2 | Medium | Default priority |
| `3` / P3 | Low | Polish, optimization |
| `4` / P4 | Backlog | Future ideas |

### Commands

```bash
# Find work
mneme ready                           # Unblocked tasks
mneme list --status=open              # All open tasks
mneme list --status=in_progress       # Active work
mneme show <id>                       # Task details with dependencies
mneme blocked                         # Tasks waiting on blockers

# Create and link
mneme create --title="..." --description="..." --type=task -p 2
mneme dep add <child> <parent>

# Update
mneme update <id> --status=in_progress
mneme update <id> --notes="Progress notes"

# Complete
mneme close <id> --reason="Done"
```

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:46cd31e7 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   bd dolt push
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->

<!-- BEGIN BEADS CODEX SETUP: generated by bd setup codex -->
## Beads Issue Tracker

Use Beads (`bd`) for durable task tracking in repositories that include it. Use the `beads` skill at `.agents/skills/beads/SKILL.md` (project install) or `~/.agents/skills/beads/SKILL.md` (global install) for Beads workflow guidance, then use the `bd` CLI for issue operations.

### Quick Reference

```bash
bd ready                # Find available work
bd show <id>            # View issue details
bd update <id> --claim  # Claim work
bd close <id>           # Complete work
bd prime                # Refresh Beads context
```

### Rules

- Use `bd` for all task tracking; do not create markdown TODO lists.
- Run `bd prime` when Beads context is missing or stale. Codex 0.129.0+ can load Beads context automatically through native hooks; use `/hooks` to inspect or toggle them.
- Keep persistent project memory in Beads via `bd remember`; do not create ad hoc memory files.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.
<!-- END BEADS CODEX SETUP -->
