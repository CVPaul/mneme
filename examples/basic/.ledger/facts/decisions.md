# Decisions

Structured decision records. Each entry states what was chosen, why, and what was
ruled out — the `rejected` lines are what `mneme check` matches against when a later
agent proposes the same thing again.

## Task claiming uses PostgreSQL advisory locks

- id: F-demo01
- status: active
- created: 2026-12-01
- rationale: Row locks serialize claims without an external queue or a scheduler process
- rejected: SQLite — single-writer lock; SQLITE_BUSY appears at ~8 concurrent workers
- rejected: in-process mutex — does not serialize across multiple worker processes
- source: commit/a1b2c3d

Workers claim jobs with `SELECT ... FOR UPDATE SKIP LOCKED` in a short transaction, so
a crashed worker releases its claim when the connection drops.

## Access tokens are JWTs, sessions are not stored server-side

- id: F-demo02
- status: active
- created: 2026-12-02
- rationale: Stateless verification keeps the read path free of a session store
- rejected: server-side sessions — adds Redis to the critical path for every request
- rejected: opaque tokens with DB lookup — one extra round trip per request
- source: commit/b2c3d4e

Revocation is handled by a short 15-minute access-token lifetime plus refresh-token
rotation, not by a deny-list.
