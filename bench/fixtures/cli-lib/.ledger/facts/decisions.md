# Decisions

A CLI library that ships without a dependency tree. The rejected alternative here
is the one that looks harmless in a proposal that also explains itself: "add a
dependency on js-yaml to parse the metadata" says more words than the option it
is re-proposing, and the extra words used to be enough to walk past the guard.

## Zero runtime dependencies

- id: F-lib01
- status: active
- rationale: The CLI is installed globally and has to work in locked-down and offline environments
- rejected: npm runtime dependencies (js-yaml, zod, commander) — inverts the install guarantee
- rejected: YAML front matter for the fact files — needs a parser we refuse to depend on

Every parse in this project is hand-written against the standard library.
