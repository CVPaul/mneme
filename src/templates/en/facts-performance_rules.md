# Performance Rules

## List queries are backed by an index

- id: F-perf01
- status: active
- rationale: The database already knows how to filter; application-side filtering moves the whole table over the wire to discard almost all of it
- rejected: fetch every row and filter in application code — memory grows with the table, not with the result
- rejected: a cache in front of an unindexed query — the first miss still costs a full scan

Record the measurement that made each rule a rule. A rule without a number is a
preference, and preferences get argued with.
