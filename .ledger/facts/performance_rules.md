# Performance Rules

## Context Management Efficiency

- id: F-perf01
- status: active
- rationale: Facts are read at every session start, so their size is a permanent tax on every session
- rejected: let facts files grow without a budget — the startup read becomes the largest part of the context
- rejected: keep every closed bead forever — active-bead reads get slower for no information gain

1. **Minimize session startup overhead**
   - Ledger facts files should stay concise; total size should remain manageable
   - Each facts file should be no more than 200 lines
   - Total across all facts files should be no more than 800 lines
   - Goal: token cost of reading all facts at session start stays under control

2. **Beads data should be cleaned up periodically**
   - Completed beads with no remaining reference value can be archived
   - Active bead count should stay below 20
   - Too many beads increases the read overhead at each session start

3. **Information density over thoroughness**
   - Facts files should use concise, structured phrasing
   - Avoid lengthy explanatory text
   - A single fact should be expressible in 1–3 lines

## Compaction Efficiency

- id: F-perf02
- status: active
- rationale: Compaction is predictable, so the state flush can happen before it, not after
- rejected: wait for context overflow before persisting — by then the conclusions being written are already degraded
- rejected: paste logs and code blocks into bead notes — notes are read at session start; that is the opposite of density

4. **Proactively manage compaction cadence**
   - Do not wait until context overflows to act
   - After completing a milestone, proactively persist state
   - Once persistence is done, allow compaction to free context space

5. **Conclusion extraction should be structured**
   - Use concise bullet points when writing to Beads notes
   - Avoid copying large blocks of code or logs into notes
   - Record only key decisions and conclusions, not the derivation process

## Inter-Layer Communication Efficiency

- id: F-perf03
- status: active
- rationale: Every cross-layer read is a subprocess call and every duplicate is a thing that can disagree
- rejected: refresh beads after every operation — batching one update per milestone keeps the same information with a fraction of the calls
- rejected: duplicate the same conclusion in both ledger and beads — the two copies drift, and nobody knows which one is current

6. **Reduce unnecessary cross-layer reads and writes**
   - Do not refresh Beads after every operation (batch updates over frequent updates)
   - Ledger is read once at session start — no repeated reads
   - Only update Beads status when there is substantive progress

7. **Avoid duplicate information storage**
   - The same piece of information should not appear in both Ledger and Beads
   - Ledger stores "what is" — Beads stores "what to do / how far along"
   - If a conclusion appears repeatedly in Beads notes, consider promoting it to a Ledger fact
