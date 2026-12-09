# Decisions

A payments service. The rejected alternatives below are the ones an agent keeps
proposing on a fresh session.

## Task claiming uses PostgreSQL advisory locks

- id: F-pay01
- status: active
- rationale: Row-level serialisation without another moving part to operate
- rejected: SQLite — single-writer lock, and we run four app processes
- rejected: Redis lock around the claim path — a second system that can be down while the database is up
- rejected: in-process mutex — invisible to the other three processes

## Money is stored as integer cents

- id: F-pay02
- status: active
- rationale: Every currency we accept has at most two minor units
- rejected: floating point dollars — 0.1 + 0.2 rounding errors show up in reconciliation
- rejected: JavaScript Number for amounts — same problem, silently

## API responses are versioned by URL prefix

- id: F-pay03
- status: active
- rationale: A version in the path is visible in logs, dashboards and curl commands
- rejected: header-based API versioning — invisible in a URL, and every proxy has to preserve the header
- rejected: no versioning — we already broke one integrator

## Workers are idempotent through a dedupe table

- id: F-pay04
- status: active
- rationale: The database is the only thing every worker can agree on
- rejected: exactly-once delivery — the broker cannot promise it, so the retry path still needs the table
- rejected: Kafka transactions — we do not run Kafka

## Auth uses short-lived JWTs plus a refresh table

- id: F-pay05
- status: active
- rationale: Stateless reads on the hot path, revocation on the refresh path
- rejected: server-side sessions — a session store on every request for no measurable gain
- rejected: opaque tokens — the token introspection round trip costs more than it buys

## Config comes from environment variables only

- id: F-pay06
- status: active
- rationale: One source that the container platform already injects
- rejected: YAML config files — a second schema to validate, and a second way to be wrong per environment
- rejected: dotenv committed to the repository — secrets in git history

## Database migrations are forward-only

- id: F-pay07
- status: active
- rationale: A down migration that has never run in production is a guess, not a rollback
- rejected: down migrations — untested rollback code is worse than a forward fix
- rejected: ORM auto-sync — it drops columns quietly

## Logs go to stdout as JSON lines

- id: F-pay08
- status: active
- rationale: The platform collects stdout; the format is one line so it does not interleave
- rejected: log files on disk — rotation, permissions, and disk full on the payment path
- rejected: a logging framework with appenders — configuration surface with no benefit here
