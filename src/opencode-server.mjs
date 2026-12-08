/**
 * Shared opencode server utilities.
 *
 * Used by both `mneme auto` and `mneme server`.
 * Mirrors the pattern in dolt.mjs — find, start, stop, status.
 */

import {
  findPidOnPort,
  hasCommand,
  isProcessAlive,
  killProcess,
  processName,
  sleep,
  spawnTool,
} from "./utils.mjs";
import { createClient } from "./opencode-client.mjs";

/** Default port for opencode serve (override with MNEME_OPENCODE_PORT). */
export const OPENCODE_DEFAULT_PORT = parseInt(
  process.env.MNEME_OPENCODE_PORT || "4097",
  10,
);

/**
 * Parse "provider/model" string into { providerID, modelID }.
 * E.g. "github-copilot/gpt-5.2" → { providerID: "github-copilot", modelID: "gpt-5.2" }
 */
export function parseModelSpec(spec) {
  if (!spec) return null;
  const slash = spec.indexOf("/");
  if (slash < 0) return { providerID: "", modelID: spec };
  return { providerID: spec.slice(0, slash), modelID: spec.slice(slash + 1) };
}

/**
 * Find a running opencode serve process.
 * Returns { pid, port, proc } or null.
 *
 * Identification is by listening port plus process name — `ps aux` does not
 * exist on Windows and cannot be used to match command lines portably.
 */
export function findOpencodeProcess(port = null) {
  const targetPort = port ?? OPENCODE_DEFAULT_PORT;
  const pid = findPidOnPort(targetPort);
  if (!pid) return null;

  const name = processName(pid);
  // opencode runs as its own binary, or as node when installed from npm.
  if (name && !name.includes("opencode") && !name.includes("node")) {
    return null;
  }

  return { pid, port: targetPort, proc: name || String(pid) };
}

/**
 * Check if an opencode server is reachable at the given URL.
 * Returns health info { healthy, version } or null.
 */
export async function checkOpencodeHealth(baseUrl) {
  try {
    const client = createClient(baseUrl);
    const health = await client.health();
    if (health && health.healthy) return health;
  } catch {
    // not reachable
  }
  return null;
}

/**
 * Start opencode serve as a background child process.
 * Returns { client, serverProcess, url, port } or throws.
 *
 * @param {object} opts
 * @param {number} [opts.port=OPENCODE_DEFAULT_PORT]
 * @param {number} [opts.timeout=30000] - Max ms to wait for server ready
 * @param {boolean} [opts.detached=false] - If true, the process survives parent exit
 */
export async function startOpencodeServer(opts = {}) {
  const port = opts.port || OPENCODE_DEFAULT_PORT;
  const timeout = opts.timeout || 30_000;
  const detached = opts.detached ?? false;

  if (!hasCommand("opencode")) {
    throw new Error(
      "opencode is not installed. Install it with:\n  npm install -g opencode-ai\n" +
        "Then re-run `mneme doctor` to verify.",
    );
  }

  // Check if already running on this port
  const url = `http://127.0.0.1:${port}`;
  const existing = await checkOpencodeHealth(url);
  if (existing) {
    return {
      client: createClient(url),
      serverProcess: null, // not ours to kill
      url,
      port,
      alreadyRunning: true,
      version: existing.version,
    };
  }

  // When detached, use "ignore" for all stdio so parent can exit cleanly.
  // When attached (e.g. auto mode), pipe stdout/stderr for error reporting.
  const stdio = detached
    ? ["ignore", "ignore", "ignore"]
    : ["ignore", "pipe", "pipe"];

  const serverProcess = spawnTool(
    "opencode",
    ["serve", "--port", String(port)],
    { stdio, detached },
  );

  // If detached, unref so parent can exit
  if (detached) {
    serverProcess.unref();
  }

  // Capture output for error reporting (only when piped)
  let serverOutput = "";
  if (!detached) {
    serverProcess.stdout.on("data", (d) => {
      serverOutput += d.toString();
    });
    serverProcess.stderr.on("data", (d) => {
      serverOutput += d.toString();
    });
  }

  // Handle early death
  let died = false;
  serverProcess.on("exit", (code) => {
    if (!died) {
      died = true;
      serverOutput += `\n[process exited with code ${code}]`;
    }
  });

  const client = createClient(url);

  // Poll health until ready
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (died) break;
    try {
      const health = await client.health();
      if (health && health.healthy) {
        return {
          client,
          serverProcess,
          url,
          port,
          alreadyRunning: false,
          version: health.version,
        };
      }
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  // Failed to start
  serverProcess.kill();
  throw new Error(
    `opencode server failed to start within ${timeout / 1000}s on port ${port}.\n${serverOutput}`,
  );
}

/**
 * Stop an opencode serve process by port or PID.
 * Returns true if successfully stopped.
 */
export async function stopOpencodeServer(port = null) {
  const info = findOpencodeProcess(port);
  if (!info) return true;

  await killProcess(info.pid);
  for (let i = 0; i < 20; i++) {
    if (!isProcessAlive(info.pid)) return true;
    await sleep(100);
  }
  return !isProcessAlive(info.pid);
}

/**
 * Attach to an existing opencode server.
 * Returns { client, url } or throws.
 */
export async function attachOpencodeServer(baseUrl) {
  const health = await checkOpencodeHealth(baseUrl);
  if (!health) {
    throw new Error(`Cannot connect to opencode server at ${baseUrl}`);
  }
  return {
    client: createClient(baseUrl),
    serverProcess: null,
    url: baseUrl,
    alreadyRunning: true,
    version: health.version,
  };
}
