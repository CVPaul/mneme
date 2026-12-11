/**
 * mneme setup — wire the guardrail into a harness.
 *
 * Two channels, because the harnesses disagree about what they offer:
 *
 *   context — a budgeted digest of the ledger, written into AGENTS.md between
 *             markers. Every harness we support (and most we have not heard of)
 *             loads AGENTS.md, so this is the one channel that always works.
 *   gate    — a hook that runs `mneme hook pre-tool` before a tool call, for
 *             harnesses that have such an event. Three of five do.
 *
 * Nothing is written unless --write is passed; the default prints what would
 * change. A setup command that silently edits five files is how a tool loses its
 * users' trust.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, chmodSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { listFacts } from "../ledger.mjs";
import { execTool } from "../platform.mjs";
import { color } from "../utils.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATES = join(HERE, "..", "templates");
const VERSION = JSON.parse(readFileSync(join(HERE, "..", "..", "package.json"), "utf-8").replace(/^\uFEFF/, "")).version;

const BEGIN = "<!-- mneme:begin";
const END = "<!-- mneme:end -->";

const HOOK_BEGIN = "# --- BEGIN MNEME GUARD ---";
const HOOK_END = "# --- END MNEME GUARD ---";

const HOOK_BODY = `${HOOK_BEGIN}
# Added by \`mneme setup --git-hook\`. Runs before every commit.
# The guard checks the ledger itself, not your code: a digest that went stale
# after a release, and decisions recorded without the alternatives they rejected.
_mneme_find() {
  if command -v mneme >/dev/null 2>&1; then
    echo "mneme guard"
  elif [ -f node_modules/@xqli02/mneme/bin/mneme.mjs ]; then
    echo "node node_modules/@xqli02/mneme/bin/mneme.mjs guard"
  elif [ -f bin/mneme.mjs ]; then
    echo "node bin/mneme.mjs guard"
  fi
}
_mneme_cmd="$(_mneme_find)"
if [ -n "$_mneme_cmd" ]; then
  if ! $_mneme_cmd; then
    echo >&2 ""
    echo >&2 "mneme guard: the ledger is inconsistent, so this commit is refused."
    echo >&2 "  fix it, or skip once with: git commit --no-verify"
    exit 1
  fi
fi
${HOOK_END}`;

const HOOK_CMD = "mneme hook";

const HARNESSES = {
  pi: {
    gate: "Pi extension event `tool_call`",
    gateFile: ".pi/extensions/mneme.ts",
    verified: true,
    note: "Pi loads AGENTS.md from ~/.pi/agent/, parent dirs and the project, so the digest below reaches it at startup.",
  },
  opencode: {
    gate: "OpenCode plugin tools",
    gateFile: ".opencode/plugin/mneme.ts",
    verified: true,
    note: "The plugin exposes mneme_check / mneme_facts as tools; the digest below covers turns where it is not called.",
  },
  claude: {
    gate: "Claude Code `PreToolUse` hook",
    gateFile: ".claude/settings.json",
    verified: false,
    note: "Hook JSON shape taken from Claude Code's hook docs; verify with `claude --debug` after writing.",
  },
  codex: {
    gate: null,
    gateFile: null,
    verified: false,
    note: "Codex has no pre-tool hook, so this is context only: the digest in AGENTS.md, plus `mneme check` in the instructions.",
  },
  dsh: {
    gate: "DSH plugin `tools/pre-execute` (mneme-guard)",
    gateFile: "~/.dsh/plugins/mneme-guard/index.js",
    verified: false,
    note: "DSH injects AGENTS.md at session start, so the digest is live from the first message. The gate is a profile plugin: DSH restarts load it, so a session already running keeps its old behaviour.",
  },
};

/**
 * What the digest has to be: a *pointer* the agent can act on, not a catalogue.
 *
 * The first version listed every fact id and title — 1316 bytes, 23 lines, 10%
 * of the injected AGENTS.md, and it still could not answer "is my plan allowed",
 * because the rejected alternatives were not in it. Reading it told the agent
 * that a ledger exists. `mneme check` is what answers the question. So the block
 * now carries four things: how much is in the ledger, whether it is current, where
 * to look, and the one command that can actually refuse.
 */
function ledgerState(root) {
  const factsDir = join(root, ".ledger", "facts");
  const facts = existsSync(factsDir) ? listFacts(factsDir) : [];
  const decisions = facts.filter((f) => f.kind !== "note");
  const notes = facts.filter((f) => f.kind === "note");
  const enforceable = decisions.filter((f) => (f.meta.rejected || []).length > 0);

  const hash = createHash("sha256");
  const areas = [];
  if (existsSync(factsDir)) {
    for (const name of readdirSync(factsDir).filter((f) => f.endsWith(".md")).sort()) {
      hash.update(readFileSync(join(factsDir, name)));
      areas.push(name.replace(/\.md$/, ""));
    }
  }

  return {
    decisions: decisions.length,
    enforceable: enforceable.length,
    notes: notes.length,
    areas,
    sha: hash.digest("hex").slice(0, 8),
    missing: !existsSync(factsDir) || facts.length === 0,
  };
}

function digestBlock(root) {
  const state = ledgerState(root);
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  return [
    `${BEGIN} · generated ${stamp} · ${state.decisions} decisions · sha ${state.sha} · mneme ${VERSION} -->`,
    `Ledger: ${state.decisions} decision(s), ${state.enforceable} enforceable` +
      (state.notes ? `, ${state.notes} note(s)` : "") +
      (state.areas.length ? ` · areas: ${state.areas.join(", ")}` : ""),
    `Before a non-trivial decision: mneme check "<your plan>" — exit 2 means it was already rejected`,
    END,
  ].join("\n");
}

function readTemplate(name) {
  return readFileSync(join(TEMPLATES, name), "utf-8");
}

// ── DSH ─────────────────────────────────────────────────────────────────────
//
// DSH loads plugins as profile bundles: a package named in the profile's
// package.json `dsh.profile.bundles`, resolved through pnpm. So the gate is
// installed as a real plugin package rather than a file dropped into the project,
// and `dsh plugin --profile <name> add <dir>` is the sanctioned way to link it.
//
// Everything here is reversible by one file: the profile's package.json is backed
// up before the bundles list is edited, because a profile that cannot resolve a
// bundle does not boot at all.

const DSH_PLUGIN = "mneme-guard";

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), ".dsh");
}

function dshProfile() {
  if (process.env.DSH_PROFILE) return process.env.DSH_PROFILE;
  for (const name of ["web", "tui", "headless", "acp"]) {
    if (existsSync(join(dshHome(), "profiles", name, "package.json"))) return name;
  }
  return "web";
}

function dshPluginDir() {
  return join(dshHome(), "plugins", DSH_PLUGIN);
}

function dshPluginFiles() {
  return {
    "package.json": `${JSON.stringify(
      {
        name: DSH_PLUGIN,
        version: VERSION,
        private: true,
        type: "module",
        main: "index.js",
        exports: { ".": "./index.js", "./package.json": "./package.json" },
        files: ["index.js", "cordis.patch.yml"],
        description: "mneme guard: denies a DSH tool call that re-litigates a decided question",
        // A profile bundle is a patch layer, not just a module: without this
        // field DSH prints "declares no dsh.bundle" and skips it.
        dsh: { bundle: { patch: "./cordis.patch.yml" } },
      },
      null,
      2,
    )}\n`,
    "index.js": readTemplate("dsh-plugin-mjs"),
    "cordis.patch.yml": `- insert:\n    - id: ${DSH_PLUGIN}\n      name: ${DSH_PLUGIN}\n      config:\n        enabled: true\n`,
  };
}

/** Add the bundle to the profile's package.json, keeping a backup. */
function registerDshBundle(write) {
  const profile = dshProfile();
  const file = join(dshHome(), "profiles", profile, "package.json");
  if (!existsSync(file)) return { ok: false, profile, message: `profile "${profile}" has no package.json` };

  const raw = readFileSync(file, "utf-8");
  let pkg;
  try {
    pkg = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    return { ok: false, profile, message: `cannot parse ${file}: ${error.message}` };
  }

  const bundles = pkg.dsh?.profile?.bundles;
  if (!Array.isArray(bundles)) {
    return { ok: false, profile, message: `${file} has no dsh.profile.bundles list to add to` };
  }
  if (bundles.includes(DSH_PLUGIN)) return { ok: true, profile, file, changed: false };

  if (write) {
    copyFileSync(file, `${file}.mneme-bak`);
    pkg.dsh.profile.bundles = [...bundles, DSH_PLUGIN];
    pkg.dependencies = { ...(pkg.dependencies || {}), [DSH_PLUGIN]: `file:${dshPluginDir().replace(/\\/g, "/")}` };
    writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`, "utf-8");
  }

  return { ok: true, profile, file, changed: true };
}

function installDshGate(write) {
  const dir = dshPluginDir();
  const files = dshPluginFiles();
  const wrote = [];

  if (write) {
    mkdirSync(dir, { recursive: true });
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content, "utf-8");
      wrote.push(name);
    }
  }

  if (!write) {
    const target = dshProfile();
    console.log(`  ${color.green("gate")}     ${"dsh".padEnd(9)} ${dir}`);
    console.log(`           would write ${Object.keys(files).join(", ")}`);
    console.log(`           would add to ${join(dshHome(), "profiles", target, "package.json")}  ${color.dim(`bundles += ${DSH_PLUGIN}`)}`);
    return;
  }

  console.log(`  ${color.green("gate")}     ${"dsh".padEnd(9)} ${dir}`);
  console.log(`           wrote ${wrote.join(", ")}`);

  // Order matters: `dsh plugin add` runs pnpm, which rewrites the profile's
  // package.json. Patching `bundles` first means pnpm overwrites the patch with
  // the version it read a moment earlier — the dependency lands, the bundle does
  // not, and the gate silently never loads.
  const linked = execTool("dsh", ["plugin", "--profile", dshProfile(), "add", dir], { timeout: 120_000 });
  console.log(
    linked.ok
      ? `           ${color.dim("linked with dsh plugin add")}`
      : `           ${color.yellow("link manually")} dsh plugin --profile ${dshProfile()} add "${dir}"`,
  );

  const registered = registerDshBundle(true);
  if (!registered.ok) {
    console.log(`           ${color.red("!")} ${registered.message}`);
    return;
  }

  console.log(
    `           ${registered.changed ? "added to" : "already in"} ${registered.file}  ${color.dim(`bundles += ${DSH_PLUGIN}`)}`,
  );
  console.log(`           ${color.yellow("restart dsh")} — a running session keeps its old behaviour until it does`);
  console.log(`           ${color.dim(`undo: restore ${registered.file}.mneme-bak and delete ${dir}`)}`);
}

function claudeSettings() {
  return {
    hooks: {
      SessionStart: [
        { hooks: [{ type: "command", command: `${HOOK_CMD} session-start` }] },
      ],
      PreToolUse: [
        {
          matcher: "Write|Edit|MultiEdit|Bash",
          hooks: [{ type: "command", command: `${HOOK_CMD} pre-tool` }],
        },
      ],
    },
  };
}

function upsertDigest(text, root) {
  const block = digestBlock(root);
  const start = text.indexOf(BEGIN);
  if (start !== -1) {
    const end = text.indexOf(END, start);
    if (end === -1) return text.replace(BEGIN, block);
    return text.slice(0, start) + block + text.slice(end + END.length);
  }
  const trimmed = text.replace(/\s*$/, "");
  return `${trimmed}\n\n${block}\n`;
}

/**
 * Is the published digest still describing the facts on disk?
 *
 * Without this the block drifts silently: facts change, the injected copy keeps
 * saying "18 decisions", and the agent has no way to notice. Staleness that
 * cannot be detected is worse than no digest, because it looks authoritative.
 */
function digestStatus(root) {
  const agentsPath = join(root, "AGENTS.md");
  if (!existsSync(agentsPath)) return { state: "missing", detail: "AGENTS.md not found" };

  const text = readFileSync(agentsPath, "utf-8");
  const start = text.indexOf(BEGIN);
  if (start === -1) return { state: "missing", detail: "no digest block in AGENTS.md" };

  const end = text.indexOf(END, start);
  const block = text.slice(start, end === -1 ? undefined : end + END.length);
  const status = ledgerState(root);

  // Compare the whole block, not only the facts hash. The block also carries the
  // version and the wording, and both change without a fact changing: after a
  // release the digest still said "mneme 0.4.1" while the facts hash matched, so
  // --check reported it current. Only the timestamp is allowed to differ.
  // Line endings are not part of the contract: the file is checked out with the
  // platform's endings, and the generated block always uses "\n".
  const normalize = (s) =>
    s.replace(/\r\n/g, "\n").replace(/generated [^·]+·/, "generated <timestamp> ·");
  if (normalize(block) !== normalize(digestBlock(root))) {
    const recorded = block.match(/sha ([0-9a-f]{8})/)?.[1];
    const why = recorded && recorded !== status.sha
      ? `facts changed since the block was written (block ${recorded}, facts ${status.sha})`
      : "the block is stale (mneme version or wording changed, facts did not)";
    return { state: "stale", detail: why };
  }
  return { state: "current", detail: `sha ${status.sha}` };
}

function mergeJson(file, additions) {
  let existing = {};
  if (existsSync(file)) {
    try {
      existing = JSON.parse(readFileSync(file, "utf-8"));
    } catch {
      return { ok: false, error: `${file} is not valid JSON — not touching it` };
    }
  }
  const merged = { ...existing, ...additions };
  return { ok: true, content: JSON.stringify(merged, null, 2) + "\n", existed: existsSync(file) };
}

/**
 * Install the guard into git's pre-commit hook.
 *
 * Appends rather than replaces: repositories that already have a hook (beads
 * writes its own into .beads/hooks on install) must keep it, and a tool that
 * overwrites somebody else's hook gets uninstalled. Idempotent — a second run
 * rewrites only the marked section.
 */
function installGitHook(root) {
  const configured = execTool("git", ["config", "core.hooksPath"], { cwd: root });
  const raw = configured.ok ? configured.stdout.trim() : "";
  const dir = raw ? (isAbsolute(raw) ? raw : join(root, raw)) : join(root, ".git", "hooks");

  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      return { ok: false, detail: `cannot create ${dir}` };
    }
  }

  const file = join(dir, "pre-commit");
  let text = existsSync(file) ? readFileSync(file, "utf-8") : "#!/bin/sh\n";
  const start = text.indexOf(HOOK_BEGIN);

  if (start !== -1) {
    const end = text.indexOf(HOOK_END, start);
    text = text.slice(0, start) + HOOK_BODY + (end === -1 ? "" : text.slice(end + HOOK_END.length));
  } else {
    text = `${text.replace(/\s*$/, "")}\n\n${HOOK_BODY}\n`;
  }

  writeFileSync(file, text, "utf-8");
  if (process.platform !== "win32") {
    try {
      chmodSync(file, 0o755);
    } catch {
      /* the file may be on a filesystem without modes; git only needs the shebang */
    }
  }
  return { ok: true, detail: file };
}

export async function setupCommand(args) {
  const write = args.includes("--write");
  const noDigest = args.includes("--no-digest");
  const checkOnly = args.includes("--check");
  const gitHook = args.includes("--git-hook");
  const dirFlag = args.find((a) => a.startsWith("--dir="));
  const root = dirFlag ? dirFlag.slice("--dir=".length) : process.cwd();
  const requested = args.filter((a) => !a.startsWith("-") && !a.startsWith("--dir="));

  if (gitHook) {
    const install = installGitHook(root);
    if (!install.ok) {
      console.error(`mneme setup --git-hook: ${install.detail}`);
      return 1;
    }
    console.log(`guard    pre-commit hook ${existsSync(install.detail) ? "written" : "written"} — ${install.detail}`);
    if (requested.length === 0) {
      console.log(`         the hook runs \`mneme guard\` before every commit; skip once with --no-verify`);
      return 0;
    }
  }

  if (checkOnly) {
    const status = digestStatus(root);
    if (status.state === "current") {
      console.log(`mneme setup --check: current (${status.detail})`);
      return 0;
    }
    console.error(`mneme setup --check: ${status.state} — ${status.detail}`);
    console.error(`  fix: mneme setup --write`);
    return 1;
  }

  const targets = requested.length === 0 || requested.includes("all")
    ? Object.keys(HARNESSES)
    : requested;

  const unknown = targets.filter((t) => !HARNESSES[t]);
  if (unknown.length > 0) {
    console.error(`mneme setup: unknown harness${unknown.length > 1 ? "es" : ""}: ${unknown.join(", ")}`);
    console.error(`  known: ${Object.keys(HARNESSES).join(", ")}, all`);
    return 1;
  }

  console.log("");
  console.log(color.bold("mneme setup") + color.dim(`  ${root}`) + (write ? "" : color.dim("  (dry run — add --write)")));
  console.log("");

  const plan = [];

  if (!noDigest) {
    const agentsPath = join(root, "AGENTS.md");
    const before = existsSync(agentsPath) ? readFileSync(agentsPath, "utf-8") : "# AGENTS.md\n";
    const after = upsertDigest(before, root);
    plan.push({ kind: "digest", file: agentsPath, before, after, changed: before !== after });
  }

  for (const target of targets) {
    const spec = HARNESSES[target];
    if (!spec.gate || !spec.gateFile) continue;

    const path = join(root, spec.gateFile);
    if (target === "claude") {
      const merged = mergeJson(path, claudeSettings());
      if (!merged.ok) {
        plan.push({ kind: "error", target, message: merged.error });
        continue;
      }
      plan.push({ kind: "gate", target, file: path, content: merged.content, existed: merged.existed, spec });
    } else if (target === "pi") {
      plan.push({ kind: "gate", target, file: path, content: readTemplate("harness-pi-ts"), existed: existsSync(path), spec });
    } else if (target === "opencode") {
      plan.push({
        kind: "gate",
        target,
        file: path,
        content: readTemplate("opencode-plugin-mneme-ts"),
        existed: existsSync(path),
        spec,
      });
    } else if (target === "dsh") {
      plan.push({ kind: "dsh-gate", target, spec });
    }
  }

  for (const item of plan) {
    if (item.kind === "error") {
      console.log(`  ${color.red("!")} ${item.message}`);
      continue;
    }
    if (item.kind === "digest") {
      const state = item.changed ? (write ? "updated" : "would update") : "already current";
      console.log(`  ${color.dim("context")}  AGENTS.md digest — ${state}`);
      if (!write && item.changed) {
        for (const line of digestBlock(root).split("\n")) console.log(`           ${color.dim(line)}`);
      }
      continue;
    }
    if (item.kind === "dsh-gate") {
      installDshGate(write);
      continue;
    }

    const spec = item.spec;
    const verb = item.existed ? (write ? "overwrote" : "would overwrite") : write ? "wrote" : "would write";
    console.log(`  ${color.green("gate")}     ${item.target.padEnd(9)} ${spec.gateFile} — ${verb}`);
    if (!spec.verified) console.log(`           ${color.yellow("unverified")} ${color.dim(spec.note)}`);
  }

  const noGate = targets.filter((t) => HARNESSES[t] && !HARNESSES[t].gate);
  for (const target of noGate) {
    console.log(`  ${color.dim("context")}  ${target.padEnd(9)} ${color.dim(HARNESSES[target].note)}`);
  }

  if (write) {
    for (const item of plan) {
      if (item.kind === "error") continue;
      if (item.kind === "digest" && !item.changed) continue;
      // The DSH gate is a directory of files plus a profile edit; it wrote itself
      // above and has no single `file` for this generic path.
      if (item.kind === "dsh-gate") continue;
      const content = item.kind === "digest" ? item.after : item.content;
      mkdirSync(dirname(item.file), { recursive: true });
      writeFileSync(item.file, content, "utf-8");
    }
    console.log("");
    console.log(`  ${color.green("✓")} written. Re-run after adding facts to refresh the digest.`);
    console.log(`  ${color.dim("Check it: mneme hook session-start")}`);
  } else {
    console.log("");
    console.log(`  ${color.dim("Nothing written. Re-run with --write.")}`);
  }

  console.log("");
  return 0;
}

export { HARNESSES, digestBlock, upsertDigest, digestStatus, installGitHook };
