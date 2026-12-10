# Pitfalls

## Time is stored as UTC and formatted at the edge

- id: F-pit01
- status: active
- rationale: Two rows that differ by an hour must never compare equal, and local time makes that happen twice a year
- rejected: local time in the database — DST makes distinct instants collide
- rejected: mixing stored offsets per row — every comparison needs to know which convention it is looking at

Each entry here should name the failure mode, not just the rule. The next agent
needs to recognise the trap when it is about to fall into it.
