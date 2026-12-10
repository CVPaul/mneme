# Architecture

## One entry point, no build step

- id: F-arch01
- status: active
- rationale: The tool has to run from a fresh clone with `node` and nothing else, so there can be nothing between the source and the process
- rejected: TypeScript compiled at install time — puts a toolchain inside a zero-dependency install
- rejected: bundling with esbuild — the shipped source stops being the reviewed source
- rejected: bundling with rollup — same trade with a heavier dependency

One decision per heading, and each decision records what was rejected along with
the reason. `mneme audit` lists any entry that is still a claim rather than a
decision.
