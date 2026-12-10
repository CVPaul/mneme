/**
 * mneme guard for Pi — blocks a tool call that re-litigates a decided question.
 *
 * Install: `mneme setup pi --write` (writes this file to .pi/extensions/mneme.ts)
 *
 * The ledger digest itself arrives through AGENTS.md, which Pi loads at startup.
 * This extension only adds the gate, because Pi's `tool_call` event is the one
 * place that can stop a call before it happens.
 */
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";

type HookResult = { code: number; reason: string; fact?: string };

function runHook(event: string, payload: unknown, cwd: string): HookResult {
  const res = spawnSync("mneme", ["hook", event, "--json"], {
    input: JSON.stringify(payload),
    encoding: "utf-8",
    cwd,
    timeout: 20_000,
  });

  const code = typeof res.status === "number" ? res.status : 0;
  let reason = (res.stdout || "").trim();
  let fact: string | undefined;

  if (code === 2) {
    try {
      const parsed = JSON.parse(reason);
      reason = parsed.reason || reason;
      fact = parsed.fact;
    } catch {
      reason = (res.stderr || reason).trim();
    }
  }

  return { code, reason, fact };
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    const name = String((event as any).tool ?? (event as any).name ?? "tool");
    // mneme's own CLI is how the guardrail gets consulted; blocking it would
    // make the ledger unreachable.
    if (name.includes("mneme")) return;

    const result = runHook("pre-tool", event, ctx.cwd);
    if (result.code === 2) {
      return {
        block: true,
        reason:
          `mneme: this was already decided.\n\n${result.reason}\n\n` +
          `If the decision is genuinely outdated, say so and propose a replacement ` +
          `(mneme propose --supersedes=${result.fact ?? "<id>"}).`,
      };
    }
  });
}
