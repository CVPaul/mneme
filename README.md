# mneme

**The decision ledger for AI coding agents — a guardrail, not a memory layer.**

AI coding agents don't only forget — they re-litigate. A new session re-derives decisions that were settled months ago, re-proposes approaches the team already ruled out, and argues for them with the same confidence as the first time. mneme gives an agent — or a group of agents on the same repo — one durable, human-approved record of **what was decided, why, and what was rejected**, and returns exit code `2` when a rejected option is proposed again.

### A bigger context window does not fix this

Three reasons, in order of how hard they are to work around.

1. **A window cannot contain a record nobody wrote.** A billion tokens of code, chat and git history still does not say "we rejected SQLite in March: single-writer lock, four app processes". Context became cheap; the decision was never written down at any price.
2. **Being shown a rule is not being bound by it.** A context window is data the model may follow. It has no exit code. In the session that built mneme, the ledger sat in the agent's context for hours and `mneme check` was called on purpose zero times; the commit hook caught the same agent within minutes.
3. **A window is a pile, not a hierarchy.** The stale README, the abandoned plan, the wrong comment and the real decision all weigh the same. mneme's priority chain — facts, then this file, then task state, then instructions, then the agent's own reasoning — is the ranking a window does not have, and the longer the window the more contradictions it holds.

So: if your problem is *recall*, a large context window is the better answer and mneme is not competing for it. If your problem is that settled decisions get re-opened, the window does not help, because what was missing was never tokens.

```
┌──────────────────────────────────────────────┐
│  Ledger    decisions  (project lifetime)     │  survives forever
├──────────────────────────────────────────────┤
│  Beads     tasks      (cross-session)        │  survives compaction
├──────────────────────────────────────────────┤
│  OpenCode  execution  (single session)       │  disposable by design
└──────────────────────────────────────────────┘
```

| Layer | Stores | Lifetime | Example |
|---|---|---|---|
| **Ledger** | Decisions and constraints: what we chose, why, and what we ruled out | Project lifetime | "Task claiming uses PostgreSQL advisory locks — SQLite rejected: single-writer lock" |
| **Beads** | Task state: what is done, blocked, next; dependency graph; notes | Across sessions | "Auth: JWT signing done, verification pending" |
| **OpenCode** | Working context: code analysis, edits, command output | One session | "This function's third argument is a timeout" |

Three rules keep the layers honest:

1. **Agents cannot write facts directly.** They propose; a human approves with `mneme review`. Everything in `.ledger/facts/` has passed through a person.
2. **Every decision records its rejected alternatives.** A fact that only states a conclusion cannot stop anyone from re-deciding — the `--rejected` lines are the part that does the work.
3. **Task state never lives in the conversation.** It lives in Beads, so compaction cannot destroy it.

## See it refuse something, in sixty seconds

![mneme demo — three decisions, two refusals](docs/demo.gif)

```bash
npx @xqli02/mneme demo
```

No dolt, no bd, no git, no network — this needs nothing but Node. It builds a throwaway ledger with three decisions, proposes three things, and two of them are refused:

```
  $ mneme check "add a metrics endpoint to the server"
    exit 0  allowed — nothing in the ledger rejects this

  $ mneme check "store money as floating point dollars"
    exit 2  blocked by F-demo02 Money is stored as integer cents
             rejected earlier: floating point dollars

  $ mneme check "switch task claiming to SQLite"
    exit 2  blocked by F-demo01 Task claiming uses PostgreSQL advisory locks
             rejected earlier: SQLite
```

That exit code is the product. It is what your agent harness sees before it writes the code.

### The guardrail

Before acting, an agent runs:

```bash
mneme check "use SQLite for the task queue"
```

```
CONFLICT 1.00  F-pg001  Task claiming uses PostgreSQL advisory locks
  rejected alternative → SQLite — single-writer lock; SQLITE_BUSY under concurrent agents
```

Exit code `2`. The fact wins. If the agent believes the fact is outdated, it must say so to a human — it cannot quietly override it. This is the difference between a memory that is merely *available* and a decision that is *enforced*.

Only the `rejected` lines can produce a conflict. A match against a fact's rationale or body is reported as `related`, because agreeing with a decision is not re-litigating it — "read the facts at session start" must never be blocked by a fact that says to read them.

### How well the guardrail works

The repo ships a probe corpus: 30 sentences an agent might emit in a fresh session, run against two fixture ledgers (an English payments service, a Chinese frontend). Each probe states what the ledger *should* say. Probes were written before the run and are not edited to improve the score:

```
probes              30  (20 conflict, 10 clean)
caught              18/20 (recall 90%)
false positives      0/10 (precision 100%)
known limits         2/20
```

The two misses are documented rather than tuned away:

- **Cross-language.** The ledger entry is English (`floating point dollars`) and the proposal Chinese (`把金额改成浮点数存`). `check` matches tokens, not translations, so it does not cross languages.
- **Option wording.** The entry says `dotenv`, the proposal says `.env file`. Both name the same thing; the lookup does not know that. Listing both spellings in `--rejected` fixes it.

Run it yourself — it is also a regression gate (exit `1` on any miss or false positive):

```bash
npm test               # unit + CLI surface (node:test, no dependencies)
npm run bench          # table + summary
npm run bench -- --verbose   # scores and the matched text
```

This measures the guardrail, not an agent's inclination to re-litigate. A model that ignores `mneme check` is out of scope for any number here.

### Not every fact is a decision

Some entries describe the system rather than forbid something. Tag them so the guardrail does not pretend to enforce them:

```markdown
## Directory layout
- id: F-arch05
- status: active
- kind: note
```

`kind: note` entries are skipped by `check` and excluded from `audit`'s count. Everything else is a decision, and `audit` tells you which ones are unenforceable:

```
$ mneme audit
   id          rejected rationale  file                title
─  F-arch05    -        -          architecture.md     Directory Structure
●  F-dec01     1        yes        decisions.md        Zero npm dependencies
○  F-2213af    0        no         invariants.md       Session Behavior Rules

7/18 decisions carry a rejected alternative and can be enforced
6 reference note(s) marked kind: note — not enforced, not counted
```

Exit code `1` means some decisions record a conclusion with no alternatives — they will not stop anyone from re-deciding. That is the migration list.

## Install

Requires **Node.js 18+**. Git is required; [Dolt](https://www.dolthub.com/) and [bd (beads)](https://github.com/steveyegge/beads) are needed for the task layer, and [OpenCode](https://opencode.ai) for the agent layer.

```bash
npm install -g @xqli02/mneme
```

### Platform support

| Platform | Status | Notes |
|---|---|---|
| Windows 10/11 | ✅ Verified | Process, port and path handling tested on Windows 11 (Node 22) |
| macOS | ✅ Supported | Uses `lsof` for port→PID, `brew` for optional installs |
| Linux | ✅ Supported | Uses `lsof`/`ss`, `apt`/`dnf`/`pacman` for optional installs |

mneme has **zero npm dependencies** — everything above is Node built-ins plus those external tools.

## Works with your harness

mneme is not an OpenCode add-on. It is a CLI plus two files, and every agent harness can be given both through two channels:

- **context** — a four-line digest of the ledger, written into `AGENTS.md` between `<!-- mneme:begin -->` markers: how many decisions exist, how many are enforceable, a hash of the fact files, and the command that can refuse. Every harness below loads `AGENTS.md`, so this channel always works. It is a pointer, not a catalogue: the ids stay in the ledger, one `mneme facts` away.
- **gate** — a hook that runs `mneme hook pre-tool` before a tool call, for harnesses that expose such an event.
- **commit** — `mneme guard` in a git `pre-commit` hook, for everything the first two cannot reach.

The third channel exists because the first two both depend on somebody remembering. `check` refuses a decision only if it is called, and a harness without a pre-tool event never calls it — which was true of DSH until 0.5.10, where the gate became a profile plugin instead of an MCP server. `mneme guard` does not check your plan; it checks the ledger, for the two things that actually went wrong while building mneme:

```bash
mneme guard                   # exit 1 = the ledger cannot be trusted as written
mneme setup --git-hook        # run it before every commit (keeps any hook you already have)
```

It fails when the digest no longer matches what `setup --write` would produce (a release changes the version in the block without touching a fact — that happened twice), and when a `kind: decision` entry was recorded without the alternatives it rejected, which makes it impossible for `check` to ever refuse anything.

```bash
mneme setup pi --write        # .pi/extensions/mneme.ts      + digest
mneme setup opencode --write  # .opencode/plugin/mneme.ts    + digest
mneme setup claude --write    # .claude/settings.json hooks  + digest
mneme setup codex --write     # digest only (no pre-tool hook)
mneme setup dsh --write       # digest + profile plugin (gate), restart dsh to load it
mneme setup --git-hook        # pre-commit guard (works with every harness)
mneme setup                   # dry run: print the plan, write nothing
mneme setup --check           # exit 1 if the digest no longer matches the facts
```

`--check` exists because a digest that silently goes stale is worse than no digest: it keeps looking authoritative after the facts have moved. Run it in CI, or after `mneme review --approve`.


| Harness | Context | Gate | Verified here |
|---|---|---|---|
| [pi](https://pi.dev) | `AGENTS.md` at startup | `pi.on("tool_call")` → `{ block: true }` | API read from Pi's extension docs |
| [OpenCode](https://opencode.ai) | `AGENTS.md` + plugin tools | `mneme_check` tool, `tool.execute.before` | shipped before v0.4.0 |
| [Claude Code](https://claude.com/code) | `AGENTS.md` | `PreToolUse` hook, exit `2` | hook shape from Claude Code docs, **not** run here |
| [Codex](https://github.com/openai/codex) | `AGENTS.md` | none (no pre-tool hook) | context only |
| [DSH](https://github.com/deepseek-ai) | `AGENTS.md` injected at session start | profile plugin on `tools/pre-execute` → `{kind:"deny"}` | bundle composed and unit-tested; needs a `dsh` restart to load |

The two channels are deliberately separate: a harness with no hook still gets the decisions in front of the model, and a harness with a hook can also *refuse*. Both reuse the same binary, so there is no second protocol to keep in sync.

Everything the harness needs is one command:

```bash
mneme hook session-start   # digest for the first message
mneme hook pre-tool        # JSON on stdin → exit 2 = block, message on stderr
mneme hook pre-tool --json # { decision, reason, fact, score }
```

The hook does not require a known payload shape. It looks for the proposal under `command`, `content`, `new_string`, `code`, `args` and friends, walks the rest of the object if it finds none, and **allows** when nothing looks like a proposal — a hook that blocks on an unrecognised schema would break the first harness whose format it had not seen.

## Quick start

```bash
cd your-project
mneme init        # check deps, scaffold .ledger/, AGENTS.md, OpenCode integration
mneme             # launch the agent TUI
```

`mneme init` is safe to re-run: existing files are left alone, and missing ones are created.

If a dependency is missing, `init` tells you how to install it and continues with the rest of the setup. Add `--yes` to let mneme attempt the install itself:

```bash
mneme init --yes          # no prompts, but still installs nothing by itself
mneme init --yes --install-deps   # also let it run winget/brew/npm to fill gaps
mneme init --skip-tasks   # ledger only: no dolt, no bd, no network
mneme init cn             # scaffold Chinese templates
mneme init cn --yes
```

**Ledger-only is a supported configuration, not a broken one.** `check`, `audit`, `propose` and `review` run on plain files; only the task layer needs dolt and bd. `mneme doctor` says `Ledger ready / Task layer not installed` and exits `0`.

The task layer is the one piece with a network dependency: `@beads/bd` is a wrapper whose postinstall downloads a platform binary from GitHub releases. When that download is blocked, npm fails the whole install and leaves nothing behind. mneme prints the URL that failed and the ledger continues to work; install bd later from [the releases page](https://github.com/gastownhall/beads/releases).


## How it works day to day

The agent gets 13 tools through the OpenCode plugin, so it never has to shell out:

| Tool | Purpose |
|---|---|
| `mneme_facts`, `mneme_check` | Read the Ledger; test a proposal against it before acting |
| `mneme_ready`, `mneme_list` | See available / active work |
| `mneme_update` | Claim a task, record progress notes |
| `mneme_create`, `mneme_dep` | Break work down, link dependencies |
| `mneme_close` | Finish a task with a summary |
| `mneme_propose_fact` | Propose a fact with rationale and rejected alternatives (refused on conflict) |
| `mneme_status`, `mneme_doctor` | Inspect state and health |

`mneme_propose_fact` runs the conflict check itself: if the new fact contradicts an
existing decision, the proposal is refused with the matching fact id. The agent has to
report the contradiction rather than write over it.

A compaction hook injects the current task state and a facts overview into the compaction context, so the agent re-enters the session oriented rather than blind.

### Autonomous mode

```bash
mneme auto                   # OpenCode TUI with mneme tools
mneme auto "Build auth"      # start with a goal
mneme auto --headless "..."  # non-interactive run
```

## CLI reference

| Command | What it does |
|---|---|
| `mneme` | Launch the OpenCode TUI |
| `mneme demo` | Three decisions, two refusals, nothing to install |
| `mneme init [cn] [--yes] [--skip-tasks] [--install-deps]` | Scaffold the three layers; only installs missing tools when asked |
| `mneme doctor` | Check dependencies and project health (ledger-only installs pass) |
| `mneme status` | Three-layer dashboard |
| `mneme compact` | Pre-compaction persistence check |
| `mneme facts [name] [--stats]` | Read Ledger facts |
| `mneme facts --ids` | List entries with their ids |
| `mneme facts --why <id>` | Provenance: rationale, rejected alternatives, source, supersede chain |
| `mneme check "<decision>"` | Conflict check against the ledger (exit 2 = contradiction) |
| `mneme audit` | Which facts can actually stop a re-litigation (exit 1 = some cannot) |
| `mneme propose` / `mneme review` | Fact proposal and human approval |
| `mneme propose --from=<file> --action=replace` | Rewrite a facts file through the same gate |
| `mneme setup [harness] [--write]` | Wire the digest and, where possible, the gate into pi / opencode / claude / codex / dsh |
| `mneme correlate` | Contradictions and duplicate titles already in the ledger, as proposals |
| `mneme cases [--promote <id>]` | What people actually typed when a decision caught them — and the proposal to teach the matcher those words |
| `mneme guard` | Exit 1 if the digest is stale or a decision has no rejected alternative |
| `mneme setup --git-hook` | Install that guard as a git pre-commit hook |
| `mneme setup --check` | Exit 1 if the digest no longer matches the facts |
| `mneme hook session-start` / `pre-tool` | The harness-facing contract: digest on stdout, exit 2 blocks |
| `mneme ready` / `list` / `show` | Task queries |
| `mneme create` / `update` / `close` / `dep` | Task mutations |
| `mneme up` / `down` / `ps` / `restart [dolt\|opencode\|all]` | Manage background servers |
| `mneme run [message]` | Run the agent non-interactively |
| `mneme version` | Print version |

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `MNEME_DOLT_PORT` | `3307` | Port for the shared Dolt server |
| `MNEME_DOLT_DATA_DIR` | `~/.dolt/databases` | Where Dolt databases live |
| `MNEME_OPENCODE_PORT` | `4097` | Port for `opencode serve` |
| `FORCE_COLOR` | — | `1` forces ANSI colors even when stdout is a pipe (CI logs, recordings); `0` disables them |
| `NO_COLOR` | — | Any value disables ANSI colors |

## Project layout after init

```
opencode.json                 OpenCode config (plugin + default model)
AGENTS.md                     Agent rules: what it may and may not do
.ledger/
  facts/                      Long-term facts (human-approved only)
  proposals/                  Pending fact proposals
.beads/                       Task database (git-backed, via bd + Dolt)
.opencode/
  prompt.md                   Session startup prompt
  plugins/mneme.ts            The 12 mneme tools + compaction hook
  oh-my-opencode.jsonc        Agent/model routing
```

## Troubleshooting

**`mneme doctor` says a tool is missing but it is installed**
mneme resolves tools from `PATH`. On Windows, npm-installed CLIs are `.cmd` shims — if you installed with a different Node version manager, reinstall the package in the same shell where you run mneme.

**Port 3307 is already in use**
Another Dolt (or another process) owns the port. Either stop it or run with `MNEME_DOLT_PORT=3308`.

**The task layer is empty after init**
That means Dolt or `bd` was missing at init time. Install one of them, then run `mneme up dolt` followed by `mneme doctor`.

**Agent starts but never reads facts**
Check that `.opencode/plugins/mneme.ts` and `opencode.json` were scaffolded, and that `.opencode/node_modules` exists. Re-run `mneme init` if not.

## Design principles

- **No RAG.** Facts are curated and human-approved, not retrieved by embedding similarity. A wrong fact stays wrong until someone fixes it, and that is the point.
- **Decisions carry their counter-arguments.** A fact stores what was rejected and why, so the next agent inherits the reasoning, not just the verdict.
- **Associations are evidence, never weights.** A fact-to-fact link that gets stronger the more it is used measures an agent's phrasing habits, not the project, and it changes verdicts without a person deciding anything. `mneme correlate` derives its findings from the fact files alone: run it twice, get the same answer, and every finding can be restated to a human.
- **It grows like case law, not like a network.** Every refusal is recorded with the words that were actually used (`.ledger/cases/<fact-id>.md`). `mneme cases` shows which of those phrasings the decision still cannot match, and prints the proposal that would teach it — which a person then approves or rejects. Growth that has to pass through a review is growth you can audit; a weight that updates itself is not.
- **Enforced, not merely available.** `mneme check` returns a non-zero exit code. Guardrails that depend on the agent remembering to look things up are not guardrails.
- **No daemon, no database you have to run yourself.** The only stateful piece is Dolt, and mneme manages it.
- **No dependencies.** One CLI, Node built-ins only, so it works in locked-down environments.
- **Your repository stays yours.** Facts and tasks are plain files and a git-backed DB; you can diff, review and revert them.

## What mneme is not

- Not a model or an agent — it wraps [OpenCode](https://opencode.ai) + [oh-my-opencode](https://github.com/nickarora/oh-my-opencode)
- Not a memory layer — if the problem is recall, a large context window is the better answer, and mneme does not compete with it
- Not a context compressor — mneme never touches your conversation stream; it keeps decisions outside it
- Not a vector store or a RAG pipeline
- Not a framework — there is no SDK to adopt, only a CLI and a directory layout

## Example

See [`examples/basic/`](examples/basic/) for a fully scaffolded project with realistic facts filled in for a hypothetical todo API.

## Docs

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — design of the three layers, data flow, and the platform layer
- [`CHANGELOG.md`](CHANGELOG.md) — release history
- [`AGENTS.md`](AGENTS.md) — the rules agents follow inside a mneme project

## License

MIT
