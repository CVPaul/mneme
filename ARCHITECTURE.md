# Architecture

## Design goals

mneme exists to solve a specific problem: AI coding agents lose context over time. They work in sessions with limited context windows. When the window fills up, the runtime compacts it — and information disappears. Over the course of a long project, this means agents forget architectural decisions, lose track of task progress, and repeat analysis they already did.

The architecture is built around four goals:

1. **Survive compaction.** The important things — verified facts and task state — must persist outside the context window, in storage the agent reads at session start.

2. **Separate by stability.** Not all information changes at the same rate. Architecture decisions last months. Task progress changes daily. Code analysis is disposable. Mixing them means the wrong things get lost.

3. **Keep humans in the loop.** Agents should not unilaterally rewrite long-term project knowledge. Facts require human approval. Tasks are transparent and inspectable.

4. **Stay simple.** One CLI, zero npm dependencies. External tools (Dolt, bd, OpenCode) are installed and managed automatically by `mneme init`.

## Three layers

mneme separates agent memory into three layers, each with a different stability and lifetime:

```
┌─────────────────────────────────────────────────┐
│  Layer 1: Ledger    Facts       (long-term)   │
├─────────────────────────────────────────────────┤
│  Layer 2: Beads       Task state  (mid-term)    │
├─────────────────────────────────────────────────┤
│  Layer 3: OpenCode    Execution   (short-term)  │
└─────────────────────────────────────────────────┘
```

Information flows downward at session start (agent reads facts, then tasks) and upward during work (agent proposes facts, updates tasks). Each layer has strict ownership rules that prevent information from leaking into the wrong place.

### Layer 1: Ledger (Facts)

**Purpose:** Store verified engineering facts that outlive any single task or session.

**Storage:** `.ledger/facts/*.md` — plain Markdown files in version control.

**Contents:**
- Architecture decisions ("We use PostgreSQL, not SQLite")
- Constraints and invariants ("Never modify production data directly")
- Performance rules ("Batch size must not exceed 1000")
- Known pitfalls ("The bd edit command opens an interactive editor — don't use it from agents")

**Write rules:**
- Agents cannot write directly. They propose changes via the `mneme_propose_fact` tool (or `mneme propose` CLI).
- A human reviews and approves via `mneme review`.
- Only verified, long-term facts belong here. No hypotheses, no temporary conclusions.

**Read rules:**
- Every session starts by reading all facts files (via the `mneme_facts` tool).
- Facts have higher priority than conversation history or agent reasoning.
- If an agent finds a fact that seems wrong, it must raise the contradiction rather than ignore or override the fact.

**Why Markdown files?** They're diffable, reviewable in pull requests, and readable without tooling. There's no query language to learn. The total budget is kept under 800 lines across all files — small enough to load into any context window.

### Layer 2: Beads (Task state)

**Purpose:** Track what work exists, what's done, what's blocked, and what's next — across sessions.

**Storage:** `.beads/` directory, managed by [bd](https://github.com/steveyegge/beads), backed by [Dolt](https://www.dolthub.com/) (a version-controlled SQL database).

**Contents:**
- Task definitions with title, description, type, and priority (P0–P4)
- Status: open, in_progress, closed, blocked, deferred
- Dependencies between tasks (task A blocks task B)
- Notes recording progress at each stage

**Write rules:**
- Agents claim tasks (`mneme_update` tool or `mneme update` CLI) before starting work.
- Progress is recorded in notes (`mneme_update` with notes) after each milestone.
- New sub-tasks are created as they're discovered (`mneme_create`).
- Completed tasks are closed with a reason (`mneme_close`).

**Read rules:**
- Every session checks `mneme_ready` (unblocked tasks) and `mneme_list` (current work).
- The agent picks one task as its focus for the session. Not two. Not five. One.

**Why Dolt?** Hash-based IDs prevent merge conflicts when multiple agents or branches create tasks concurrently. Dolt's cell-level merge means task updates from parallel sessions don't collide. The dependency graph lets agents reason about what's actionable without human intervention.

### Layer 3: OpenCode (Execution)

**Purpose:** Execute the current task. Read code, edit files, run commands.

**Runtime:** [OpenCode](https://opencode.ai) with [oh-my-opencode](https://github.com/nickarora/oh-my-opencode) for multi-agent orchestration.

**Agent system:** oh-my-opencode provides specialized agents that the user can switch between:
- **Sisyphus (Ultraworker)** — primary coding agent, handles most tasks
- **Hephaestus** — deep analysis, architecture, complex debugging
- **Prometheus** — fast planning, quick tasks, scaffolding
- **Atlas** — large-scale refactoring across many files
- **Oracle, Metis, Momus** — specialized roles (review, strategy, critique)

All agents access the Ledger and Beads layers through 12 mneme tools registered as an OpenCode plugin:
- Beads tools: `mneme_ready`, `mneme_list`, `mneme_show`, `mneme_create`, `mneme_update`, `mneme_close`, `mneme_blocked`, `mneme_dep`
- Ledger tools: `mneme_facts`, `mneme_propose_fact`
- Status tools: `mneme_status`, `mneme_doctor`

A compaction hook automatically injects mneme task state and facts overview into the compaction context, so critical information survives context compaction.

**Storage:** None. Lives entirely in the agent's context window.

**Contents:**
- Code analysis and reasoning
- File edits in progress
- Command output
- Intermediate conclusions that only matter for the current task

**Rules:**
- The execution layer does not carry memory. When the session ends, this context is gone.
- It does not manage tasks. It reads task state from Beads and writes progress back.
- It does not store facts. It reads facts from Ledger and proposes new ones for human review.
- Before context compaction, it must flush confirmed conclusions to Beads and propose any new facts to Ledger.

**Why no persistence?** Because most of what happens during execution is transient. The reasoning chain, the failed approaches, the debug output — these don't need to survive. What matters is the conclusion, and that gets written to the appropriate layer (Beads for progress, Ledger for facts). Trying to persist everything leads to bloated context that slows down future sessions.

## Why separate the layers?

The separation isn't arbitrary. It follows from three observations about how information behaves in long-running projects:

### Different information has different lifetimes

An architecture decision ("use event sourcing") lasts the life of the project. A task ("implement the event store") lasts days or weeks. A code analysis ("this function has a bug on line 47") lasts minutes. Storing all three in the same place means either the short-lived information drowns out the long-lived, or the system tries to keep everything forever and becomes unwieldy.

By assigning each category to a layer with a matching lifetime, nothing is over-retained or under-retained.

### Different information has different trust levels

Facts in Ledger have been verified by a human. Task state in Beads is maintained by agents but is inspectable and correctable. Execution context is raw agent reasoning that may be wrong.

If these were mixed, an agent could overwrite a human-verified architectural decision with a conclusion from a single debugging session. The layered model prevents this: facts require human approval to change, while task notes can be updated freely.

### Compaction is inevitable

Context windows are finite. Every production agent system will compact context eventually. The question is what survives.

Without structure, compaction is lossy in unpredictable ways — maybe the architecture decision survives, maybe the task progress does, maybe neither. With the three-layer model, compaction only affects Layer 3 (execution context). Layers 1 and 2 are outside the context window entirely, stored on disk, and read fresh at session start.

The design principle is: **you can lose the reasoning, but you must not lose the state or the facts.**

## Information routing

When an agent encounters new information during work, it must decide where it belongs. The routing logic is a decision tree:

```
New information
  │
  ├─ "Will this matter in 6 months?"
  │    ├─ Yes, and it's a fact/constraint/lesson → Ledger (propose, await approval)
  │    ├─ Yes, and it's a task or progress note  → Beads (write directly)
  │    └─ No →  "Will the next session need this?"
  │              ├─ Yes → Beads (write to notes or create a task)
  │              └─ No  → Stay in execution context, don't persist
```

Examples:

| Information | Layer | Reasoning |
|---|---|---|
| "This project uses Dolt as its database" | Ledger | Architecture decision, won't change |
| "Never run bd edit from an agent" | Ledger | Pitfall, repeatedly relevant |
| "Need to implement auth module" | Beads | Work item with a clear completion criteria |
| "Auth module: JWT signing done, verification next" | Beads | Progress that the next session needs |
| "This function's third arg is a timeout" | Execution | Only relevant to the current task |

## Data flow

```
Session start:
  Agent ──read──→ Ledger facts (via mneme_facts tool)
  Agent ──read──→ Beads (via mneme_ready / mneme_list tools)
  Agent ──claim──→ one task (via mneme_update tool)

During execution:
  Agent ──work──→ code changes
  Agent ──write──→ Beads notes (via mneme_update tool)
  Agent ──create──→ new Beads tasks (via mneme_create tool)

Before compaction:
  Agent ──flush──→ Beads notes (via mneme_update tool)
  Agent ──propose──→ Ledger (via mneme_propose_fact tool, pending human review)
  Compaction hook ──inject──→ mneme state into compaction context

Session end:
  Agent ──close──→ Beads task (via mneme_close tool)
  Agent ──push──→ git (code + facts + task state)
```

## Decision records and conflict detection

A fact that states only a conclusion is inert: nothing stops the next agent from
reaching the opposite conclusion and acting on it. mneme therefore treats each Ledger
entry as a **decision record**, not a note.

### Entry format

An H2 heading, an optional metadata bullet list, then the body:

```markdown
## Task claiming uses PostgreSQL advisory locks
- id: F-7f2c21
- status: active
- created: 2026-12-09
- rationale: Row locks serialize claims without an external queue
- rejected: SQLite — single-writer lock; SQLITE_BUSY under concurrent agents
- rejected: in-process mutex — does not survive multiple processes
- source: commit/da2ec3c

Advisory locks are taken with SELECT ... FOR UPDATE SKIP LOCKED.
```

The metadata is a plain bullet list rather than YAML because the file has to stay
readable and editable by hand, and because mneme has no dependencies. Unknown keys stay
in the body, multiple `rejected`/`supersedes` lines accumulate into arrays, and entries
without an `id` are treated as legacy facts with their id derived from file + heading.

### Conflict detection

`mneme check "<proposal>"` tokenises the proposal and compares it against every active
fact, in three tiers:

| Tier | Compared against | Weight | Meaning |
|---|---|---|---|
| 1 | each `rejected` alternative | 1.0 | you are re-proposing something already ruled out |
| 2 | `rationale` | 0.75 | your reasoning overlaps a decision that went the other way |
| 3 | title + body | 0.45 | you are restating an existing decision |

Tier 1 is scored by **coverage, not similarity**: how much of the rejected *option*
(from `Option — reason`, the part before the dash) appears in the proposal. Symmetric
similarity drowns one decisive token (`SQLite`) in a sentence of unrelated words.

Two correctness guards:

- **Proper nouns stand alone** — `SQLite`, `GraphQL` identify the option by themselves.
- **Common nouns need context** — a rejected "in-process mutex" is only a conflict if
  the proposal also overlaps the fact's own domain words; otherwise every unrelated
  mention of a mutex would trigger it.

Scores ≥ 0.34 are contradictions (exit code `2`); 0.20–0.34 are surfaced as related.
Tokenisation is English words (with light suffix stripping) plus CJK character bigrams,
so a Chinese proposal matches a Chinese decision without a segmenter.

### Why an exit code

The check has to be usable in three places: a human at a terminal, a shell script, and
the agent loop. An exit code gives all three the same answer without parsing prose.
Inside the plugin, `mneme_propose_fact` runs the check *before* writing a proposal and
refuses on conflict, which turns the ledger from documentation into a guardrail.

## Platform layer

mneme runs on Windows, macOS and Linux, and every OS-specific concern is isolated in `src/platform.mjs`. Nothing outside that module may assume a POSIX shell.

The reason is concrete: the first public releases shelled out to `command -v`, `ps aux`, `/dev/tcp`, `nohup`, `kill` and `curl | bash`. Those work on macOS and Linux, and every one of them fails on Windows — `mneme doctor` reported every dependency as missing even when git and OpenCode were installed.

The platform layer provides:

| Concern | POSIX | Windows |
|---|---|---|
| Executable lookup | `PATH` scan + `X_OK` | `PATH` scan + `PATHEXT` |
| Running a command | `execFile` / `spawn` | `.cmd`/`.bat` shims are launched through `cmd.exe /d /s /c` with manual quoting |
| Port open check | `node:net` connect | `node:net` connect |
| Port → PID | `lsof -iTCP:<port> -sTCP:LISTEN`, `ss -ltnp` | `netstat -ano -p tcp` |
| Process name | `ps -p <pid> -o comm=` | `tasklist /FI "PID eq <pid>" /FO CSV /NH` |
| Terminate | `SIGTERM`, then `SIGKILL` | `taskkill /PID <pid> /T`, then `/F` |
| Home directory | `$HOME` | `os.homedir()` |
| Background server | detached `spawn`, stdio to log file | same |
| PID tracking | `~/.mneme/run/dolt.json` | same |

Two consequences follow for the rest of the codebase:

1. **No shell strings.** Callers pass `(command, args[])`; quoting and shim resolution happen in one place.
2. **Port checks are async.** They use `node:net`, so functions that probe or start servers are `async`.

## Technical dependencies

mneme is a Node.js CLI with zero npm dependencies. It orchestrates these external tools:

| Component | Role | Storage |
|---|---|---|
| **mneme** | Unified CLI entry point | — |
| **[OpenCode](https://opencode.ai)** | AI agent runtime | Context window (ephemeral) |
| **[oh-my-opencode](https://github.com/nickarora/oh-my-opencode)** | Multi-agent orchestration (OpenCode plugin) | `.opencode/` config |
| **mneme plugin** | Exposes Ledger + Beads as OpenCode tools | `.opencode/plugins/mneme.ts` |
| **[bd (beads)](https://github.com/steveyegge/beads)** | Task tracker | `.beads/` (Dolt database) |
| **[Dolt](https://www.dolthub.com/)** | Version-controlled SQL database | `.beads/dolt/` |
| **Git** | Version control | `.git/` |

Ledger is not a separate tool — it's a convention: Markdown files in `.ledger/facts/`, managed through `mneme propose` and `mneme review`.

## File layout

```
opencode.json                            OpenCode config (declares plugins, sets model)
AGENTS.md                                Agent behavior rules and routing logic
.ledger/
  facts/
    architecture.md                      Verified architecture decisions
    invariants.md                        Constraints that must not be violated
    performance_rules.md                 Performance boundaries
    pitfalls.md                          Known traps and lessons learned
  proposals/
    <timestamp>-<hash>.json              Pending fact proposals awaiting review
.beads/
  config.yaml                            Beads configuration
  dolt/                                  Dolt database (gitignored)
.opencode/
  prompt.md                              Session startup instructions for the agent
  plugins/
    mneme.ts                             mneme plugin (13 tools + compaction hook)
  oh-my-opencode.jsonc                   Agent/model routing configuration
  package.json                           Plugin dependencies (@opencode-ai/plugin, oh-my-opencode)
  node_modules/                          Installed plugins (gitignored)
```
