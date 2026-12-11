# Changelog

## v0.5.10 — The gate DSH did not have

Asked directly whether I had installed mneme into myself, the honest answer was:
the digest, yes — it arrives in my instructions every session. The gate, no.
`setup.mjs` said `gate: null` for DSH, with a note blaming the missing MCP client.

That note was wrong about the cause. DSH has no MCP client, but it has
`tools/pre-execute` — a waterfall that can return `{ kind: "deny", reason }`
before a call runs. mneme did not need MCP; it needed a profile plugin.

So `mneme setup dsh --write` now installs one:

- `<DSH_HOME>/plugins/mneme-guard/` — `index.js`, `package.json`, `cordis.patch.yml`
- registers it in the profile's `dsh.profile.bundles` and links it with
  `dsh plugin --profile <name> add <dir>`
- backs up the profile's `package.json` first, because a profile that cannot
  resolve a bundle is a profile that does not boot

The plugin forwards `{tool, arguments}` to `mneme hook pre-tool --json` and denies
on exit 2. Three things it refuses to do: gate reads and searches (they cannot
enact a decision, and spawning on every call would cost more than the gate saves),
block mneme's own calls (that would make the ledger unreachable), and fail closed
(no ledger, no answer, allow the call).

Two installer bugs found while installing it into my own harness, both worth
recording because both were silent:

- `bundles` was patched *before* `dsh plugin add`, and pnpm rewrote `package.json`
  afterwards, dropping the patch. The dependency landed, the bundle did not, and
  the gate would have never loaded.
- The generated plugin package had no `dsh.bundle` field, so DSH printed
  `declares no dsh.bundle` and skipped it — a skip, not a crash, which is exactly
  how a gate can look installed and never fire.

60 tests, including five that exercise the plugin's refusals with a fake registry.

## v0.5.9 — The first run is 15 seconds, not 274

Before posting this anywhere, I did the thing a stranger would do: `mneme init` in
an empty directory on a clean-ish machine. It took **274 seconds** and then printed
`[FAIL]`.

Two separate causes, both worth naming:

- **`init --yes` was running `winget install DoltHub.Dolt` without saying so.** Four
  silent minutes on the very first command. Auto-installing is now opt-in
  (`--install-deps`); the default is to print the command and move on. A project
  scaffolder should not drive a system package manager on its own initiative.
- **`spawnSync`'s timeout does not bound an install.** It kills the process it
  started, but npm's postinstall child kept the pipe open, so the call blocked well
  past its budget. `execToolToFile` redirects output to a file descriptor instead,
  which cannot be held open — a 90-second budget now lands at 90 seconds.

The honest version of the old user experience: wait four minutes, see a failure,
leave. Which also means the ledger's first instruction to a new user was the one
place it looked broken.

Also: the bd failure now reports `[SKIP]` and says the ledger works without it,
rather than `[FAIL]` above a list of what still works.

Timing after the fix, empty directory: `init --yes` 15.4s (mostly tool version
checks), `init --yes --skip-tasks` 10.9s, `npx @xqli02/mneme demo` 1.9s with no
files left behind.

55 tests, including a regression test that a timed-out command returns near its
budget rather than when its children finally exit.

## v0.5.8 — Case law instead of weights

Every refusal now records the words that were actually proposed, in
`.ledger/cases/<fact-id>.md`. A rejected option is written once, by one person, in
one phrasing; the next session invents its own words for the same idea, and those
words are the most valuable thing in the run.

Two kinds of entry:

- `refused (1.00)` — the ledger stopped it. Useful as a record, already implied by
  the rejected list.
- `hint (0.24)` — the ledger noticed the similarity and let it through. This is
  the interesting one: the phrasing scored below the threshold and the fact is
  missing exactly those words.

`mneme cases` lists what is not yet covered; `mneme cases --promote <id>` prints
the `mneme propose --action=replace` command that would add the phrasing to the
fact's rejected list. It prints it rather than running it — extending a rejected
list is a decision, and the command says so by requiring a person to edit the
wording into its general form first.

Recording changes no verdict, no score and no threshold: a case is a document,
and a document can be diffed, reviewed and revoked. Set `MNEME_NO_CASES=1` to
keep a run out of the record (the bench sets it so fixtures stay clean).

Also in this release: the CLI tagline finally says "decision ledger and
guardrail" instead of "three-layer memory architecture".

52 tests.

## v0.5.7 — Associations are evidence, never weights

The idea worth taking seriously: a ledger where facts that keep appearing together
grow thicker links, so the system gets better as it is used. The mechanism is
wrong. Co-occurrence measures the agent's phrasing habits rather than the
project's structure, and a self-thickening link changes `check`'s verdicts without
any person deciding anything — which is the one thing this tool cannot do.

`mneme correlate` is the honest version: a pure function of the fact files that
reports contradictions (`F-a rejects X` while `F-b` is titled `X`) and duplicate
titles, as proposals for a person. Run it twice, get the same answer, and every
finding can be restated to somebody who is about to have their commit refused.

Two checks were written and then deleted rather than tuned:

- **restated-rule** — flagging rejected options that restate their own rule
  instead of naming an alternative. The signal is real, but every heuristic for
  it flagged twelve of eighteen facts, including good options, because an option
  about `bd edit` naturally shares `bd` and `edit` with the fact discussing it.
  A checker that cries wolf twelve times is worse than no checker.
- **duplicate bodies** — comparing full bodies reported facts written from
  different angles. Titles only now, which is crisp: the highest unrelated title
  overlap in this repository is 0.50 and the bar is 0.70.

The design constraint is proposed as a decision (`p-12i53126`) so a future session
does not helpfully add the weights back.

## v0.5.6 — Where the threshold belongs, and why it does not move

`bench/calibrate.mjs` scores every probe with the threshold at zero and sweeps it,
so the 0.34 in the matcher stops being a number somebody picked.

The result is not a better threshold. On the current corpus the nearest false
positive scores 0.25 and the nearest miss 0.33, so the block line sits in an
0.08-wide gap. Dropping to 0.26 would catch one more probe and leave 0.01 of
margin above a real false positive — that is fitting the corpus, not calibrating
it. The default stays, and the headroom becomes the documented number: any rule
change that inflates scores by more than about 0.08 starts producing false
positives here.

`MNEME_CONFLICT_THRESHOLD` overrides it for a project whose vocabulary is nothing
like the corpus, and `bench/README.md` records the frontier and the two caveats
this bench cannot escape.

## v0.5.5 — A guardrail, not a memory layer

The README sold recall, and recall is the one thing a very large context window
now does better. Whether mneme is a memory layer or a control mechanism is not a
wording preference: a memory can be read and ignored, which is exactly what
happened in the session that built 0.5.4 — the ledger sat in the agent's context
for hours and `check` was called on purpose zero times.

The intro now states the three reasons a larger window does not replace a ledger:
a window cannot contain a record nobody wrote, being shown a rule is not being
bound by it (a window has no exit code), and a window is a pile rather than a
hierarchy. It also says plainly that for recall, the window is the better answer
and mneme does not compete for it.

`package.json` drops the `memory` and `context-management` keywords and gains
`guardrail`, `decision-log`, `compliance`, `agent-safety`, `pre-commit` — so it
is filed where it belongs instead of next to vector stores.

## v0.5.4 — The guard that does not need to be remembered

Running `mneme check` five times in one session returned `0` every time, including
for "add a dependency on js-yaml", which re-proposes the rejected option in
`F-dec01`. Two things were wrong.

**`dependency` and `dependencies` were different words.** `-ies` folded to `-y`
on one side only, so `introduce a runtime dependency` scored 0.27 against the
option `npm runtime dependencies`. Stems now converge, and a trailing `-y` comes
off both sides.

**A longer sentence diluted the score.** Coverage measures how much of the
proposal the option explains, so explaining yourself was a way past the guard:
`add a dependency on js-yaml to parse fact metadata` scored 0.33 against a
threshold of 0.34. Identifiers that name exactly one thing (`js-yaml`, `zod`,
`@scope/pkg`, `node:fs`) now count as anchors once two tokens are shared.

Measured on the same bench, with five new probes taken from the session that
found this: **19/23 → 21/23 caught, 0/12 false positives → 0/12**. The two
remaining misses are the documented limits (cross-language, and `.env` vs
`dotenv`), not regressions.

A guard only helps if something runs it, and nothing ran it. `mneme guard` checks
the ledger itself — digest current, every decision carrying a rejection — and
`mneme setup --git-hook` wires it into `pre-commit` without replacing an existing
hook (beads installs its own). `--check` now compares the whole block instead of
just the facts hash, which immediately caught this repository's own digest
claiming `mneme 0.5.1` while the code was on 0.5.3.

## v0.5.3 — A face, and the colour to render it

`docs/demo.gif` is now the first thing in the README: `mneme demo` typed out one
line at a time, with the refusals in red. `docs/make-demo-gif.py` regenerates it
by running the real command and keeping its real ANSI colours — nothing in that
image was arranged by hand.

Producing it found a genuine bug. `FORCE_COLOR=1` did not force anything:
colour was gated on `process.stdout.isTTY` and `FORCE_COLOR` could only switch it
off. So the same command looked different in a terminal and in the log someone
was trying to read, and every capture tool had to lie. `FORCE_COLOR` now means
what the convention says (force colour through a pipe), `0`/`false` disables it,
and `NO_COLOR` is honoured.

## v0.5.2 — A command on PATH is not an installed tool

0.5.1 said "npm could not install the bd binary" and then reported `Tasks ready`
in the same run. A failed `npm install -g @beads/bd` leaves `bd`, `bd.cmd` and
`bd.ps1` in the global bin directory, pointing at a package that was never
created; `hasCommand` sees the shim and believes it.

- `checkDolt` and `checkBd` run the tool (`dolt version`, `bd version`) instead
  of trusting its existence, and call out a leftover shim by name with the fix
  (`npm uninstall -g @beads/bd`).
- The final summary requires `bd init` to have actually succeeded, so
  `Tasks ready` can no longer be printed by an install that never initialised.
- When it cannot be installed, the summary reads `unavailable — ledger-only`.

## v0.5.1 — The task layer cannot always be installed, and that is now allowed

`mneme init --yes` tried `npm install -g @beads/bd`, and `@beads/bd` is a wrapper
whose postinstall downloads `beads_<version>_<platform>.zip` from GitHub
releases. When that request fails, npm fails the whole install and leaves no
binary and no wrapper behind — so the user saw a generic failure and no idea
which URL to open.

- `checkBd` now captures the install output and prints the failing line, names
  the network dependency, and says the ledger does not share it.
- `mneme init --skip-tasks` is a first-class install: no dolt, no bd, no network.
  The summary reports `Tasks skipped (--skip-tasks)` instead of implying success.
- `mneme doctor` separates the two layers: `Ledger ready` with the task layer
  missing exits `0` and says so. Calling a working ledger-only project "failed"
  teaches people to ignore the command.
- The stale `steveyegge/beads` links point at `gastownhall/beads`.

Also a real matcher fix, found by checking whether the new template examples
could block their own rejected options. They could not, twice:

- `committing` stems to `committ` and never met `commit`, so "commit the .env"
  walked past the entry that rejects it. A doubled final consonant left over
  from `-ing`/`-ed` is now collapsed.
- A rejected option phrased with "or" ("bundling with esbuild or rollup") splits
  into three tokens; a proposal naming two of them scored 0.32, under the 0.34
  threshold. The templates now use one alternative per bullet, and the split
  into esbuild/rollup bullets blocks both.

## v0.5.0 — The first sixty seconds

Every previous release improved the ledger. None of them improved the moment a
stranger meets it, and that moment was the problem: `mneme init` scaffolded four
facts with no rejected alternatives, so `mneme audit` started at `0/4` and
`mneme check` allowed everything. The first impression of a guardrail was a
guardrail that never fires.

**`mneme demo`** — three decisions, three proposals, two refusals. Needs no dolt,
no bd, no git, no network; nothing but Node. It asserts the refusals itself and
exits 1 if the matcher ever stops producing them.

**The templates are decisions now.** Each scaffolded facts file ships one
complete entry with `rationale` and `rejected`, so a fresh ledger is `4/4
enforceable` and `mneme check` can refuse something on day zero. Placeholder
comments became prose that says what a decision needs to contain.

**The digest is a pointer, not a catalogue.** It used to list every fact id and
title: 1316 bytes, 23 lines, 10.1% of the injected `AGENTS.md` — and it still
could not answer "is my plan allowed", because the rejected alternatives were not
in it. It is now four lines: counts, areas, a hash of the fact files, and the one
command that can refuse. Reading it tells you a ledger exists and is current;
`mneme check` is what actually answers the question.

**`mneme setup --check`** — exits 1 when the digest no longer matches the facts on
disk. Detection of staleness is the point: an injected block that has drifted is
worse than none, because it keeps looking authoritative.

**`mneme init` says what works.** It now injects the digest itself, and closes
with `Ledger ready` / `Tasks unavailable (dolt/bd missing)` instead of implying
everything succeeded. It still exits 0 in that case — a ledger with no task layer
is a legitimate install — but it no longer hides which half you got.

## v0.4.1 — The block message quotes what was about to happen

The guard printed the rejected option twice: once as `rejected earlier`, once as
`this proposal`. A guard that misquotes the action it just stopped is worse than
one that says nothing, because the model then argues with the wrong text. It now
prints `you were about to: <the actual proposal>`.

Also: `bin/mneme.mjs` strips a BOM before parsing `package.json`. That is not
hypothetical — a PowerShell `Set-Content -Encoding utf8` put one there during
this release, and `mneme --version` died with `SyntaxError: Unexpected token
'\ufeff'` on the first command anyone runs.

## v0.4.0 — Every harness, not just OpenCode

The guardrail only worked inside OpenCode: a plugin, an event, a tool. That made
"mneme works" mean "mneme works if you already chose OpenCode", which is the
wrong restriction for a project whose whole point is that the *ledger* is a file.

The integration is now two channels that do not care which harness you use:

- **context** — `mneme setup` writes a budgeted digest of the ledger into
  `AGENTS.md` between markers. Pi, OpenCode, Claude Code, Codex and DSH all load
  that file, so this channel works on all five, and on harnesses that do not
  exist yet.
- **gate** — `mneme hook pre-tool` reads whatever JSON the harness sends, finds
  the proposal in it, and exits `2` when it re-litigates a decision. Shims:
  `mneme setup pi|opencode|claude --write`. Codex and DSH have no pre-tool event
  in their current builds, so they get context only — stated in the table rather
  than papered over.

The hook is deliberately tolerant: it looks for the proposal under known keys
(`command`, `content`, `new_string`, `code`, …), falls back to walking the
object, and **allows** when it finds nothing. A guard that blocks on an
unrecognised schema breaks the first harness whose format it has never seen.

Two matching bugs surfaced while building it:

- **A BOM on stdin was fatal.** `JSON.parse` threw, the hook fell back to
  treating the raw envelope as the proposal, and `{"tool_name":"Bash", …}`
  blocked `npm run build` because the envelope contains the word "Bash".
- **Naming a technology was enough to block.** The proper-noun floor treated
  "not JSON at all" as re-proposing a JSON metadata block. Naming a technology
  is now a hint; a conflict needs the option's surrounding words too
  (`sharedCount >= 2`, or an option that *is* the name).

`test/hook.test.mjs` and `test/setup.test.mjs` cover both: 33 tests total.

## v0.3.1 — Migrating a ledger that predates decisions

Published to npm as `@xqli02/mneme@0.3.1` (39 files, 58.9 kB). Verified by
installing it into an empty project and running the shipped binary: `check`
exits `2` on a rejected alternative, `audit` exits `0` on an enforceable ledger.

The v0.3.0 schema only helps facts written after v0.3.0. Real ledgers are full of
numbered lists from before it, with no ids and no rejected alternatives — which
makes `mneme check` inert exactly where it matters most: on the project's own facts.

- **`mneme propose --from <file>`** — read the proposal content from a file instead
  of `--content`. Command lines are capped at ~8K on Windows, and quoting a whole
  facts file through a shell argument is how encoding damage happens.
- **`--action=replace`** — rewrite a facts file wholesale (migration, restructure,
  repairing a bad merge), still through `propose` + human `review --approve`.
  `--action=create` now writes the file verbatim too, instead of wrapping it in a
  generated heading.
- **Scoring handles long options and technology names** — a proposal now also scores
  by how much of *it* is about the rejected option, so a list-shaped option no
  longer dilutes the match. Naming a technology that appears in a rejected option
  (`YAML`, `SQLite`) is decisive on its own.
- **`mneme doctor` stops requiring a shared Dolt server** — bd 1.x owns its Dolt
  instance, so health means "bd can read its database", not "port 3307 is open".
  `doctor` was reporting the task layer broken while `bd` worked fine.
- **The repo's own ledger is migrated** — `.ledger/facts/decisions.md` records the
  seven decisions mneme has actually made (zero dependencies, approval-gated facts,
  the platform layer, bd-owned Dolt, Markdown metadata, exit-code enforcement,
  coverage scoring) with their rejected alternatives, and `architecture.md` entries
  carry stable ids.
- **`mneme audit`** — every entry now reports whether it can actually stop a
  re-litigation: rejected alternatives, rationale, id. Exit `1` when a decision has
  none, so migrating a legacy ledger is a list rather than an archaeology project.
- **`kind: note`** — entries that describe the system instead of forbidding
  something are tagged, and excluded from `check` and from the audit count.
- **Only a rejected alternative can produce a conflict** — a match against a
  fact's rationale or body is now a hint. Agreeing with a decision was being
  reported as re-litigating it: "read the facts at session start" conflicted with
  the fact that says to read them. Tiers are capped below the conflict threshold.
- **The whole ledger is migrated** — `invariants`, `performance_rules` and
  `pitfalls` were numbered lists that forbade things and never recorded what was
  ruled out. All 11 sections are now decision entries with ids, rationale and
  rejected alternatives; `mneme audit` reports 18/18 enforceable on this repo.
- **`stem()` collapses inflections properly** — `coding` landed on `coding` (its
  length kept it out of the `-ing` branch) while `code` stayed `code`, so a
  rejection written as `code-first workflow` could not match the proposal that
  re-proposed it. Plurals are stripped before verb endings now, and the trailing
  `e` strip happens at every length, so `coding`/`code` meet at `cod` and
  `strings`/`string` at `str`.
- **`npm test`** — 17 cases over `node:test`, no dependencies: the matching rules
  (stemming, CJK bigrams, option extraction, rejected-vs-rationale tiers) and the
  CLI surface, which spawns the real binary against throwaway projects and asserts
  exit codes, `--json` shape, and that a proposal is not written before review.
  The unit tests immediately caught a `stem()` bug that the README had already
  claimed fixed.
- **Guidance on phrasing rejections** — the `--rejected` option must be written the
  way the next agent would *propose* it, not the way you explain it afterwards.
  `check` matches the text before the dash against real proposals.
- **A probe corpus, and a number instead of a claim** — `bench/` holds 30 probes
  over two fixture ledgers (English payments, Chinese frontend) and reports what
  the guardrail catches: 18/20 re-litigations, 0/10 unrelated proposals blocked.
  `npm run bench` is also a regression gate. The two misses are documented as
  limits (cross-language, option wording) rather than tuned away.
- **Naming a technology no longer means "conflict" on its own** — a mention earns
  a conflict only when the option is essentially that name, when the rest of the
  option comes along, or when the proposal is about the same subject. Caching
  exchange rates *in Redis* is not re-litigating a decision about a *Redis lock*.

## v0.3.0 — Decisions, not just facts

mneme's Ledger stored conclusions. A conclusion cannot stop anyone from deciding the
same thing again, so agents kept re-proposing approaches the team had already ruled
out. This release makes the Ledger a decision record and enforces it.

- **Facts carry provenance and counter-arguments** — each entry may now hold
  `id`, `status`, `rationale`, `rejected[]`, `source`, `supersedes`. Still plain
  Markdown, still diffable, no YAML parser and no new dependency:
  ```markdown
  ## Task claiming uses PostgreSQL advisory locks
  - id: F-7f2c21
  - rationale: Row locks serialize claims without an external queue
  - rejected: SQLite — single-writer lock; SQLITE_BUSY under concurrent agents
  - source: commit/da2ec3c
  ```
- **`mneme check "<decision>"`** — compares a proposed decision against every active
  fact and reports contradictions. Exit code `2` on conflict, so it works in scripts
  and in the agent loop. Matching is asymmetric on purpose: it asks how much of a
  *rejected alternative* the proposal mentions, rather than how similar two blobs of
  text are. Handles CJK by bigram, and light English stemming (`claim`/`claiming`).
- **`mneme facts --ids` / `mneme facts --why <id>`** — list entries with ids, and show
  why a fact exists: rationale, rejected alternatives, source, supersede chain.
- **`mneme propose` accepts `--rationale`, `--rejected` (repeatable), `--supersedes`**,
  and generates the fact id up front. `mneme review --approve` writes the structured
  entry and records the commit hash as source.
- **The agent plugin grew to 13 tools** — new `mneme_check`, and `mneme_propose_fact`
  now runs the conflict check itself: a proposal that contradicts an existing fact is
  refused with the matching fact id instead of being queued.
- **AGENTS.md templates (en + cn)** — startup sequence gains a `mneme check` step,
  a new "never re-litigate a decided question" rule, and a section on recording
  decisions with the alternatives that were ruled out.
- Legacy facts without metadata keep working: they are parsed as file-level entries
  and can be migrated one at a time.

## v0.2.0 — Windows support

The Unix assumptions that made mneme unusable on Windows are gone. Everything
that touches the OS now goes through a single platform layer.

- **New `src/platform.mjs`** — the only module allowed to talk to the OS:
  - `which()` resolves executables across `PATH` and `PATHEXT`, replacing `command -v` (which does not exist in `cmd.exe` and made every dependency check fail on Windows)
  - `execTool` / `runLiveTool` / `spawnTool` take `(cmd, args[])` instead of shell strings; npm `.cmd` shims are launched through `cmd.exe` with correct quoting for paths containing spaces
  - `isPortOpen()` uses `node:net` instead of `bash -c 'echo > /dev/tcp/...'`
  - `findPidOnPort()` uses `netstat -ano` on Windows, `lsof`/`ss` elsewhere, replacing `ps aux` parsing
  - `killProcess()` uses `taskkill /T` on Windows, signals elsewhere
  - `homeDir()` uses `os.homedir()` — `process.env.HOME` is undefined on Windows
- **`mneme doctor` now reports the truth** — previously every dependency showed as missing on Windows; it now also prints the platform and Node version, and distinguishes "dolt not installed" from "dolt installed but server not running"
- **Dolt server management rewritten** — background start via detached `spawn` writing to `server.log`, PID tracked in `~/.mneme/run/dolt.json` (no more `nohup`/`ps aux`/`kill`), port checks are async
- **opencode server management rewritten** — PID discovered by listening port + process name; `MNEME_OPENCODE_PORT` is honoured consistently by start/status/stop
- **`mneme init` no longer runs `sudo` or piped shell scripts by default** — dependency installation is opt-in via `--yes`; otherwise it prints per-platform install hints (`winget` / `brew` / `apt`) and continues scaffolding
- **Fixed `mneme auto --headless` crash** — referenced a non-existent `color.cyan`
- **Fixed `git` calls** — `compact`/`status` pass arguments directly instead of `2>&1` shell strings
- **Docs** — README rewritten around install, platform support, troubleshooting and design principles; added `LICENSE`; `ARCHITECTURE.md` documents the platform layer

## v0.1.15

- **`mneme init` now scaffolds full opencode integration** — running `mneme init` in any project now generates all files needed for the oh-my-opencode multi-agent system:
  - `opencode.json` — OpenCode config with plugin declaration and default model (claude-opus-4.6)
  - `.opencode/plugins/mneme.ts` — mneme plugin exposing 12 tools + compaction hook
  - `.opencode/oh-my-opencode.jsonc` — agent/model routing for GitHub Copilot plan
  - `.opencode/package.json` — plugin dependencies (@opencode-ai/plugin, oh-my-opencode)
  - `.opencode/.gitignore` — ignores node_modules and lock files
  - Automatically runs `npm install` (or `bun install`) in `.opencode/` to install plugin dependencies
  - Uses `--registry=https://registry.npmjs.org` for npm to avoid issues with local mirrors
- **Updated all templates** — `opencode-prompt.md` (en/cn) now uses tool-based instructions (`mneme_facts`, `mneme_ready`, etc.) instead of CLI commands
- **Updated documentation for new architecture**:
  - README.md — new project structure, agent orchestration section, updated CLI reference
  - ARCHITECTURE.md — added oh-my-opencode multi-agent details, mneme plugin, compaction hook, updated file layout and technical dependencies
  - `.ledger/facts/architecture.md` — added agent orchestration layer, updated directory structure
  - `examples/basic/` — added opencode.json, oh-my-opencode.jsonc, package.json, plugin placeholder; updated prompt.md and README.md

## v0.1.14

- **Architecture: oh-my-opencode + mneme plugin** — replaced the custom daemon+TUI agent orchestration with oh-my-opencode's built-in multi-agent system
  - Installed `oh-my-opencode` (v3.9.0) as opencode plugin for agent orchestration (Sisyphus, Hephaestus, Prometheus, Atlas, etc.)
  - Created **mneme plugin** (`.opencode/plugins/mneme.ts`) exposing 11 custom tools:
    - Beads: `mneme_ready`, `mneme_list`, `mneme_show`, `mneme_create`, `mneme_update`, `mneme_close`, `mneme_blocked`, `mneme_dep`
    - Ledger: `mneme_facts`, `mneme_propose_fact`
    - Status: `mneme_status`, `mneme_doctor`
  - Added **compaction hook** — injects mneme task state and facts overview into session compaction context
  - Created `opencode.json` with oh-my-opencode plugin reference
  - Created `.opencode/oh-my-opencode.jsonc` with model routing for GitHub Copilot plan (claude-opus-4.6, gpt-4.1, claude-sonnet-4.6, gemini-2.5-pro)
- **Simplified `mneme auto`** — reduced from ~2050 lines to ~155 lines
  - TUI mode: launches `opencode` directly (oh-my-opencode handles agent orchestration)
  - Headless mode (`--headless`): runs `opencode run <goal>`
  - Ensures Dolt is running before launch
  - Removed daemon process, SSE monitoring, planner/executor dual-agent loop, goal discussion flows (all replaced by oh-my-opencode's Ralph Loop, todo enforcer, etc.)
- **Updated `.opencode/prompt.md`** — rewrote to reference mneme tools instead of CLI commands, streamlined session startup instructions

## v0.1.13

- **Fix: process hangs after completion** — SSE event streams were not properly closed when the supervisor loop finished, preventing Node.js from exiting
  - Added `AbortController` support to SSE `subscribeEvents()` in opencode-client
  - Both `createEventDisplay` (headless) and `createDaemonEventMonitor` (daemon) now abort their SSE fetch on `stop()`
  - `AbortError` is silently ignored (not treated as a reconnect-worthy error)
  - Headless mode explicitly calls `process.exit(0)` after cleanup as a safety net

## v0.1.12

- **Goal discussion feature** — when `mneme auto` is run without a goal:
  - **Headless mode**: asks user to choose "pick from beads" or "discuss with Planner"; if no beads exist only the discuss option is shown
  - **Daemon+TUI mode**: always enters goal discussion — Planner presents current beads and suggestions, user discusses in TUI, types `/go` to start execution
  - `buildPlannerDiscoveryPrompt()`: gathers beads state and asks Planner to suggest goals
  - `buildPlannerFinalizeGoalPrompt()`: sent after `/go`, Planner summarizes the agreed goal and produces first executor instruction
  - `goalDiscussionHeadless()` / `goalDiscussionDaemon()`: full interactive discussion loops for both modes
- **Daemon+TUI architecture** (`mneme auto` default mode):
  - `mneme auto` now forks a background daemon (prompt driver) and opens the opencode TUI in foreground
  - Daemon connects via `--_daemon` internal flag, monitors SSE silently, logs to `.mneme-auto.log`
  - Daemon detects user messages in TUI and pauses auto loop while user interacts
  - Daemon exits when parent (TUI) exits (polls ppid + SIGHUP)
- **Fix: `onUserMessage` getter** in `createDaemonEventMonitor` — `goalDiscussionDaemon` can now correctly save/restore the previous handler
- Updated help text with `/go` command and goal discussion behavior

## v0.1.11

- **Fix: SSE event parsing** — opencode serve sends `{type, properties}` inside the `data:` JSON, not as separate SSE `event:` lines; parser now correctly extracts event type from JSON payload
- **Fix: streaming text display** — handle `message.part.delta` events for real-time text output (was only handling `message.part.updated` which fires once at the end)
- **Fix: turn completion detection** — listen for `session.status` events (busy→idle) instead of relying solely on `session.updated` which doesn't carry status
- Added `message.updated` finish detection as backup for turn completion

## v0.1.10

- **Fix: model validation uses real API probe** — `opencode models` lists theoretical models but the provider (e.g. GitHub Copilot) may reject them at runtime; now sends a real test prompt at startup and fails immediately if the model is unsupported
- **Fix: detect model errors during turns** — after `promptAsync`, polls session status after 2s to catch instant model rejections instead of waiting for the 120s silence timeout
- Default planner changed from `gpt-5.2` to `gpt-4.1` (gpt-5.x unavailable on current Copilot plan)
- `mneme auto` reliability improvements:
  - Heartbeat: prints elapsed time every 15s when no SSE output is flowing
  - No-output timeout: warns at 30s of silence, auto-aborts the turn at 120s (replaces the old 600s safety timeout)
  - SSE connection tracking: exposes `lastOutputTime`, `connected`, `hasReceivedAny` from event display for stall detection
  - SSE auto-reconnect on stream error with 2s backoff
  - Prints "Sending prompt to Planner/Executor..." before each turn
- `mneme restart [TARGET]` promoted to top-level alias (was `mneme server restart`)

## v0.1.8

- Dual-agent `mneme auto`: planner (gpt-5.2) breaks down tasks and reviews, executor (claude-opus-4.6) implements — both alternate in the same session via per-message model switching
  - `--planner MODEL` and `--executor MODEL` flags to override defaults
  - Planner signals `TASK_DONE` when a task is complete, then auto picks the next bead
- `mneme server` now manages both dolt AND opencode serve (was dolt-only)
  - `mneme server start/stop/status/restart [dolt|opencode|all]`
  - New `MNEME_OPENCODE_PORT` env var (default: 4097)
- Short aliases: `mneme up`, `mneme down`, `mneme ps` for server start/stop/status
- New shared `src/opencode-server.mjs` — opencode serve process management (find, start, stop, health check)
- Clean up auto.mjs: remove `_pushBack` hack, fix safety timeout dead code, proper `pushBack()` on input queue

## v0.1.7

- Fix user-facing references: `bd ready` → `mneme ready` in init output, `bd update` → `mneme update` in compact hint

## v0.1.6

- Add `mneme server` command with `start`, `stop`, `status`, `restart` subcommands for managing the dolt SQL server
- Extract shared dolt utilities into `src/dolt.mjs` (port check, process detection, start/stop) — eliminates duplication between `init` and `server`
- `mneme server status` shows port, PID, and data-dir with mismatch warnings

## v0.1.5

- Fix dolt server detection in `mneme init`: replace `bd list` probe with TCP port check (`/dev/tcp`), preventing false-negative when initializing a new project where `bd list` always fails
- Correctly identify running dolt processes by inspecting `ps aux` for data-dir match; kill and restart if data-dir mismatches, error with guidance if port is occupied by non-dolt process
- Use PID extraction from `ps aux` instead of `lsof` (which may not be installed) for portable process management

## v0.1.4

- Move English templates to `en/` subdirectory for consistent locale structure (`src/templates/en/`, `src/templates/cn/`)

## v0.1.3

- Rename Layer 1 from "OpenClaw" to "Ledger" (`.openclaw/` -> `.ledger/`) across all code, templates, and documentation
- Add Chinese locale support: `mneme init cn` scaffolds Chinese templates for AGENTS.md, prompt, and facts files
- Add tagline to README

## v0.1.2

- Fix multi-workspace Dolt isolation: use shared `$HOME/.dolt/databases` as data-dir with per-project database names (`beads_<project>`), preventing cross-project data leakage when multiple projects run on the same port
- Support `MNEME_DOLT_DATA_DIR` and `MNEME_DOLT_PORT` environment variable overrides
- `mneme doctor` now displays which database the current project uses

## v0.1.1

- Translate all template files (`mneme init` scaffolding) from Chinese to English
- Translate session startup prompt (`.opencode/prompt.md` template) to English
- Add `examples/basic/` with a realistic todo-api scenario
- Add `CHANGELOG.md`

## v0.1.0 — Initial Release

First public release of mneme, a three-layer memory architecture for AI coding agents.

### What's included

**Three-layer memory architecture**
- **Ledger** (long-term facts): `.ledger/facts/` stores verified architecture decisions, constraints, performance rules, and pitfalls. Facts persist across the entire project lifetime and require human approval to modify.
- **Beads** (task state): Dependency-aware task tracking backed by [Dolt](https://www.dolthub.com/) and [bd](https://github.com/steveyegge/beads). Tasks survive across agent sessions with full status, notes, and dependency graphs.
- **OpenCode** (execution): Wraps [OpenCode](https://opencode.ai) as the agent runtime. Context is ephemeral — disposable by design.

**Unified CLI**
- `mneme init` — one-command setup: installs dependencies (Dolt, bd), scaffolds project structure, starts the task database.
- `mneme` — launches the agent TUI with memory-aware startup prompt.
- `mneme auto [goal]` — autonomous supervisor loop that picks tasks and drives the agent continuously.
- `mneme doctor` — health check for all dependencies and project state.
- `mneme status` — three-layer memory dashboard.

**Fact management with human-in-the-loop**
- `mneme propose` — agents propose new facts with justification.
- `mneme review` — humans approve or reject proposals before they become permanent.
- `mneme facts` — view current facts with optional stats.

**Task management (promoted from bd)**
- `mneme ready`, `list`, `show`, `create`, `update`, `close`, `blocked`, `dep add` — all bd commands available as top-level mneme commands.

**Agent rules**
- `AGENTS.md` template with context priority chain, allowed/prohibited actions, session lifecycle, and information routing decision tree.
- `.opencode/prompt.md` template with mandatory startup sequence.

**Zero npm dependencies** — uses only Node.js built-ins.

### Install

```bash
npm install -g @xqli02/mneme
```

### Quick start

```bash
cd your-project
mneme init
mneme
```
