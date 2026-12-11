/**
 * mneme init — Initialize the decision ledger in the current directory.
 *
 * Steps:
 *   1. Check/install dependencies (git, opencode, dolt, bd)
 *   2. git init (if needed)
 *   3. Scaffold .ledger/facts/, .opencode/prompt.md, AGENTS.md, .gitignore
 *   4. Install opencode plugin dependencies
 *   5. Start dolt server + bd init
 *
 * Dependency installation is opt-in (`--yes`). By default mneme only reports
 * what is missing and how to install it — no sudo, no piped shell scripts
 * running behind the user's back.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IS_LINUX,
  IS_MACOS,
  IS_WINDOWS,
  execTool,
  execToolToFile,
  hasCommand,
  log,
  color,
  platformLabel,
  runLiveTool,
} from "../utils.mjs";
import { upsertDigest } from "./setup.mjs";
import {
  DOLT_DATA_DIR,
  DOLT_PORT,
  findDoltProcess,
  isPortOpen,
  killDoltProcess,
  startDoltServer,
} from "../dolt.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const TEMPLATES_DIR = join(__dirname, "..", "templates");

// Supported locales: "en" (default), "cn" (Chinese)
const SUPPORTED_LOCALES = new Set(["en", "cn"]);

// ── Template scaffolding ────────────────────────────────────────────────────

/**
 * Map of destination path (relative to project root) -> template filename.
 * Templates prefixed with "opencode-" are for the opencode integration layer.
 */
const SCAFFOLD = {
  "AGENTS.md": "AGENTS.md",
  ".opencode/prompt.md": "opencode-prompt.md",
  ".ledger/facts/architecture.md": "facts-architecture.md",
  ".ledger/facts/invariants.md": "facts-invariants.md",
  ".ledger/facts/performance_rules.md": "facts-performance_rules.md",
  ".ledger/facts/pitfalls.md": "facts-pitfalls.md",
  ".gitignore": "gitignore",
  // opencode integration files
  "opencode.json": "opencode-json",
  ".opencode/plugins/mneme.ts": "opencode-plugin-mneme-ts",
  ".opencode/oh-my-opencode.jsonc": "opencode-oh-my-opencode-jsonc",
  ".opencode/package.json": "opencode-package-json",
  ".opencode/.gitignore": "opencode-dotgitignore",
};

// Templates that have locale-specific versions (everything except .gitignore)
const LOCALIZABLE = new Set([
  "AGENTS.md",
  "opencode-prompt.md",
  "facts-architecture.md",
  "facts-invariants.md",
  "facts-performance_rules.md",
  "facts-pitfalls.md",
]);

function scaffoldFiles(locale = "en") {
  let created = 0;
  let skipped = 0;

  for (const [dest, templateName] of Object.entries(SCAFFOLD)) {
    if (existsSync(dest)) {
      log.ok(`${dest} ${color.dim("(already exists)")}`);
      skipped++;
      continue;
    }

    // Ensure parent directory exists
    const dir = dirname(dest);
    if (dir !== "." && !existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const templatePath = LOCALIZABLE.has(templateName)
      ? join(TEMPLATES_DIR, locale, templateName)
      : join(TEMPLATES_DIR, templateName);
    const content = readFileSync(templatePath, "utf-8");

    writeFileSync(dest, content, "utf-8");
    log.ok(`${dest} ${color.dim("(created)")}`);
    created++;
  }

  // If .gitignore already existed, ensure our entries are in it
  if (existsSync(".gitignore") && skipped > 0) {
    const existing = readFileSync(".gitignore", "utf-8");
    const templateContent = readFileSync(join(TEMPLATES_DIR, "gitignore"), "utf-8");

    if (!existing.includes(".beads/dolt/")) {
      appendFileSync(".gitignore", `\n# Added by mneme init\n${templateContent}`);
      log.ok(`.gitignore ${color.dim("(mneme entries appended)")}`);
    }
  }

  return { created, skipped };
}

// ── Dependency checks ───────────────────────────────────────────────────────

/** Read the first version-looking line from a tool's `--version` output. */
function versionOf(cmd, args) {
  const res = execTool(cmd, args, { timeout: 20_000 });
  const text = res.stdout || res.stderr || "";
  return text.split(/\r?\n/)[0] || "unknown";
}

function reportMissing(name, hints) {
  log.warn(`${name} not found`);
  for (const hint of hints) log.info(`  ${color.dim(hint)}`);
}

function checkGit({ auto }) {
  if (hasCommand("git")) {
    log.ok(`git ${color.dim(versionOf("git", ["--version"]))}`);
    return true;
  }

  reportMissing("git", [
    "Windows: winget install --id Git.Git -e",
    "macOS:   xcode-select --install",
    "Linux:   sudo apt install git   (or dnf/pacman equivalent)",
  ]);

  if (!auto) return false;
  if (!AUTO_INSTALL) {
    noAutoInstall();
    return false;
  }

  if (IS_WINDOWS) execTool("winget", ["install", "--id", "Git.Git", "-e", "--accept-package-agreements", "--accept-source-agreements"], { timeout: 300_000 });
  else if (IS_MACOS) runLiveTool("xcode-select", ["--install"]);
  else if (IS_LINUX) {
    if (hasCommand("apt-get")) runLiveTool("sudo", ["apt-get", "install", "-y", "git"]);
    else if (hasCommand("dnf")) runLiveTool("sudo", ["dnf", "install", "-y", "git"]);
    else if (hasCommand("pacman")) runLiveTool("sudo", ["pacman", "-S", "--noconfirm", "git"]);
  }

  return hasCommand("git");
}

function checkOpencode({ auto }) {
  if (hasCommand("opencode")) {
    log.ok(`opencode ${color.dim(versionOf("opencode", ["--version"]))}`);
    return true;
  }

  reportMissing("opencode", ["npm install -g opencode-ai"]);

  if (auto && hasCommand("npm") && AUTO_INSTALL) {
    const code = runLiveTool("npm", ["install", "-g", "opencode-ai"], {
      timeout: 300_000,
    });
    if (code === 0 && hasCommand("opencode")) {
      log.ok("opencode installed");
      return true;
    }
  }
  return false;
}

/**
 * A command on PATH is not an installed tool. A failed npm install can leave a
 * shim in the global bin directory that points at a package that was never
 * created, and `hasCommand` is happy to report it. Run it instead.
 */
function runs(cmd, args = ["version"]) {
  return execTool(cmd, args, { timeout: 20_000 }).ok;
}

function checkDolt({ auto }) {
  if (hasCommand("dolt") && runs("dolt", ["version"])) {
    log.ok(`dolt ${color.dim(versionOf("dolt", ["version"]))}`);
    return true;
  }

  if (hasCommand("dolt")) {
    log.warn("dolt is on PATH but does not run — treating it as missing");
  }

  reportMissing("dolt", [
    "Windows: winget install --id DoltHub.Dolt -e",
    "macOS:   brew install dolt",
    "Linux:   https://docs.dolthub.com/introduction/installation",
  ]);

  if (!auto) return false;
  if (!AUTO_INSTALL) {
    noAutoInstall();
    return false;
  }

  if (IS_WINDOWS && hasCommand("winget")) {
    log.info("  installing dolt via winget — this can take a few minutes");
    execTool(
      "winget",
      [
        "install",
        "--id",
        "DoltHub.Dolt",
        "-e",
        "--accept-package-agreements",
        "--accept-source-agreements",
      ],
      { timeout: 300_000 },
    );
  } else if (IS_MACOS && hasCommand("brew")) {
    runLiveTool("brew", ["install", "dolt"], { timeout: 300_000 });
  }

  return hasCommand("dolt") && runs("dolt", ["version"]);
}

function checkBd({ auto }) {
  if (hasCommand("bd") && runs("bd", ["version"])) {
    log.ok(`bd ${color.dim(versionOf("bd", ["version"]))}`);
    return true;
  }

  if (hasCommand("bd")) {
    // The classic case: npm wrote bd/bd.cmd/bd.ps1 into the global bin dir and
    // then failed the postinstall, so the shim is there and the package is not.
    log.warn("bd is on PATH but does not run — a leftover shim from a failed install");
    log.info(`  ${color.dim("remove it, then reinstall: npm uninstall -g @beads/bd")}`);
  }

  reportMissing("bd (beads)", [
    "npm install -g @beads/bd   (postinstall downloads the binary from GitHub)",
    "or: https://github.com/gastownhall/beads/releases",
  ]);

  if (!auto) return false;
  if (!AUTO_INSTALL) {
    noAutoInstall();
    return false;
  }

  if (hasCommand("npm")) {
    // `@beads/bd` is a wrapper: its postinstall fetches a platform binary from
    // GitHub releases. When that request fails, npm fails the whole install and
    // leaves nothing behind, so "install failed" is all the user sees. Capture
    // the output and name the URL that could not be reached — that is the one
    // piece of information they need to work around it.
    //
    // This runs on the very first command a new user types, so it gets a budget
    // rather than npm's default retry ladder: 274 seconds of silence followed by
    // a failure is how a first run loses someone. 90 seconds is enough for the
    // release asset on a slow line, and failing here is survivable — everything
    // except task tracking runs on plain files.
    log.info("  installing the task layer — up to 90 seconds, or Ctrl-C and rerun with --skip-tasks");
    const res = execToolToFile("npm", ["install", "-g", "@beads/bd"], { timeout: 90_000 });
    if (res.ok && hasCommand("bd") && runs("bd", ["version"])) {
      log.ok("bd installed via npm");
      return true;
    }

    const output = `${res.stderr}\n${res.stdout}`;
    const detail = output
      .split("\n")
      .map((line) => line.trim())
      .find((line) =>
        /Downloading from|Error installing|socket disconnected|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|getaddrinfo|40[34]\b/i.test(
          line,
        ),
      );

    log.info(`  ${color.yellow("[SKIP]")} task layer not installed — the ledger works without it`);
    if (detail) log.info(`  ${detail.replace(/^npm error\s*/, "")}`);
    log.info("  the postinstall downloads a GitHub release asset; it needs github.com");
    log.info("  the ledger does not: check, audit, propose, review all run on files");
    log.info("  ledger-only install: mneme init --skip-tasks");
  }

  if (IS_MACOS && hasCommand("brew")) {
    if (runLiveTool("brew", ["install", "beads"], { timeout: 300_000 }) === 0 && hasCommand("bd")) {
      log.ok("bd installed via brew");
      return true;
    }
  }

  return hasCommand("bd") && runs("bd", ["version"]);
}

// ── Dolt server + bd init ───────────────────────────────────────────────────

async function ensureDoltServer() {
  if (await isPortOpen(DOLT_PORT)) {
    const info = findDoltProcess();

    if (info && info.dataDir === DOLT_DATA_DIR) {
      log.ok(
        `dolt server already running ${color.dim(`(port ${DOLT_PORT}, data-dir ${DOLT_DATA_DIR})`)}`,
      );
      return true;
    }

    if (info) {
      log.warn(`dolt server on port ${DOLT_PORT} uses a different data-dir, restarting...`);
      await killDoltProcess();
    } else {
      log.fail(
        `Port ${DOLT_PORT} is in use by a non-dolt process. Set MNEME_DOLT_PORT to use a different port.`,
      );
      return false;
    }
  }

  log.info(`Starting dolt server (port ${DOLT_PORT}, data-dir ${DOLT_DATA_DIR})...`);
  if (await startDoltServer()) {
    log.ok(`dolt server started ${color.dim(`(port ${DOLT_PORT})`)}`);
    return true;
  }

  log.fail(`dolt server failed to start. Check ${join(DOLT_DATA_DIR, "server.log")}`);
  return false;
}

function initBeads() {
  if (existsSync(".beads/config.yaml")) {
    log.ok(`.beads/ ${color.dim("(already initialized)")}`);
    return true;
  }

  log.info("Initializing beads...");
  const code = runLiveTool("bd", ["init"]);
  if (code === 0) {
    log.ok("beads initialized");
    return true;
  }

  log.fail("bd init failed");
  return false;
}

function initGit() {
  if (existsSync(".git")) {
    log.ok(`.git/ ${color.dim("(already initialized)")}`);
    return true;
  }

  log.info("Initializing git...");
  if (runLiveTool("git", ["init", "-q"]) === 0) {
    log.ok("git initialized");
    return true;
  }

  log.fail("git init failed");
  return false;
}

// ── Opencode plugin dependencies ────────────────────────────────────────────

function installOpencodePlugins() {
  if (!existsSync(".opencode/package.json")) {
    log.warn(".opencode/package.json not found, skipping plugin install");
    return false;
  }

  if (existsSync(".opencode/node_modules")) {
    log.ok(`.opencode/node_modules/ ${color.dim("(already installed)")}`);
    return true;
  }

  log.info("Installing opencode plugin dependencies...");

  const cwd = join(process.cwd(), ".opencode");
  const pkgMgr = hasCommand("bun") ? "bun" : hasCommand("npm") ? "npm" : null;
  if (!pkgMgr) {
    log.warn("Neither bun nor npm found — cannot install plugin dependencies");
    log.info("  Run 'npm install' or 'bun install' in .opencode/ manually");
    return false;
  }

  const args =
    pkgMgr === "npm"
      ? ["install", "--registry=https://registry.npmjs.org"]
      : ["install"];
  const code = runLiveTool(pkgMgr, args, { cwd, timeout: 300_000 });

  if (code === 0) {
    log.ok(`opencode plugins installed via ${pkgMgr}`);
    return true;
  }

  log.warn(`Failed to install opencode plugins (${pkgMgr} exited ${code})`);
  log.info("  Run 'npm install' or 'bun install' in .opencode/ manually");
  return false;
}

// ── Main ────────────────────────────────────────────────────────────────────

/**
 * Whether `init --yes` may install missing tools.
 *
 * Off by default, and that is a lesson rather than a preference: the first run of
 * this command used to call `winget install DoltHub.Dolt` without saying so, spend
 * four minutes doing it, and then continue as if nothing had happened. Nobody
 * watching a fresh install should have to guess whether it is working or stuck,
 * and a system-wide package manager is not something a project scaffolder gets to
 * drive on its own. `--install-deps` is the opt-in.
 */
let AUTO_INSTALL = false;

function noAutoInstall() {
  log.info(`  ${color.dim("not installing it automatically — rerun with --install-deps to let mneme do that")}`);
}

export async function init(args = []) {
  const auto = args.includes("--yes") || args.includes("-y");
  // Ledger-only is a legitimate configuration, not a broken one: check, audit,
  // propose and review all run on plain files. Saying that out loud matters when
  // the task layer cannot be installed (it needs a GitHub download).
  const skipTasks = args.includes("--skip-tasks");
  AUTO_INSTALL = args.includes("--install-deps");
  const positional = args.filter((a) => !a.startsWith("-"));
  const locale =
    positional.length > 0 && SUPPORTED_LOCALES.has(positional[0])
      ? positional[0]
      : "en";

  console.log(`
${color.bold("mneme init")} — Decision ledger and guardrail for AI coding agents${locale !== "en" ? ` (${locale})` : ""}
`);

  log.info(`Platform: ${platformLabel()}`);

  // Step 1: Dependencies
  log.step(1, 5, "Check dependencies");
  const gitOk = checkGit({ auto });
  if (!gitOk) {
    log.fail("git is required. Aborting.");
    process.exitCode = 1;
    return;
  }
  checkOpencode({ auto });
  let doltOk = false;
  let bdOk = false;
  let beadsReady = false;
  if (skipTasks) {
    log.info("  --skip-tasks: not installing dolt or bd; the ledger works without them");
  } else {
    doltOk = checkDolt({ auto });
    bdOk = checkBd({ auto });
  }

  // Step 2: Git init
  log.step(2, 5, "Initialize git");
  initGit();

  // Step 3: Scaffold files
  log.step(3, 5, "Scaffold project structure");
  const { created, skipped } = scaffoldFiles(locale);
  log.info(`  ${created} file(s) created, ${skipped} already existed`);

  // Step 4: Install opencode plugin dependencies
  log.step(4, 5, "Install opencode plugins");
  installOpencodePlugins();

  // Step 5: Dolt + Beads
  log.step(5, 5, "Initialize beads");
  if (doltOk && bdOk) {
    if (await ensureDoltServer()) beadsReady = initBeads();
  } else if (skipTasks) {
    log.info("Skipping beads init (ledger-only install)");
  } else {
    log.warn("Skipping beads init (dolt or bd not installed)");
    const missing = [!doltOk && "dolt", !bdOk && "bd"].filter(Boolean).join(" and ");
    log.warn(`Install ${missing}, then run \`mneme doctor\` to verify.`);
    log.info("  Re-run with --yes to let mneme attempt the install for you.");
  }

  // Give the agent the ledger without waiting for a separate `mneme setup`.
  // The digest is what makes the first session see the facts at all; a scaffold
  // nobody is told about is a scaffold nobody reads.
  const agentsPath = join(process.cwd(), "AGENTS.md");
  if (existsSync(agentsPath)) {
    const before = readFileSync(agentsPath, "utf-8");
    const after = upsertDigest(before, process.cwd());
    if (after !== before) writeFileSync(agentsPath, after, "utf-8");
  }

  // Done — say what actually works, not just that the command finished.
  const taskLayer = skipTasks
    ? color.dim("skipped (--skip-tasks)")
    : doltOk && bdOk && beadsReady
      ? color.green("ready")
      : color.yellow("unavailable — ledger-only");
  console.log(`
${color.bold("===============================")}
  ${color.green("mneme init complete")}
${color.bold("===============================")}

  ${color.bold("Ledger")}      ${color.green("ready")} — ${color.dim("facts are files; check and audit work now")}
  ${color.bold("Tasks")}       ${taskLayer}

${color.bold("See it work:")}
  mneme demo                     # three decisions, two refusals, nothing to install
  mneme check "your plan"        # exit 2 = already rejected
  mneme audit                    # entries that are still claims, not decisions

${color.bold("Next steps:")}
  mneme                          # Start coding with AI agent
${beadsReady ? "  mneme ready                    # Check available tasks\n" : ""}  mneme doctor                   # Verify everything is healthy
`);
}
