# Pitfalls — Known Traps and Lessons

## Agent Behavior Pitfalls

- id: F-pit01
- status: active
- rationale: Each of these failures was observed, not imagined; the trap is that they all look reasonable in the moment
- rejected: re-analyse a settled decision because the fact was not read first — the conclusion is identical, minus the two hours
- rejected: reconstruct task progress from conversation history — the history is lossy, and a plausible story is worse than "unknown"
- rejected: advance several tasks in one session — context grows faster than work completes

1. **Re-analyzing already-confirmed conclusions**
   - Symptom: Agent re-analyzes architecture decisions in a new session, potentially overturning prior conclusions
   - Cause: Did not read Ledger facts, or did not give them sufficient priority after reading
   - Fix: Force facts reading at session start; make facts priority explicit in the prompt

2. **Recovering state from conversation history**
   - Symptom: Agent tries to reconstruct task progress from earlier conversation turns
   - Cause: Not using Beads; relying on information within the context window
   - Fix: Prohibit state recovery from conversation history; always read from Beads

3. **Trying to do too much in one session**
   - Symptom: Agent advances multiple tasks simultaneously, causing rapid context bloat
   - Cause: Not following the single-focus principle
   - Fix: Each session picks exactly one bead as focus

## Information Management Pitfalls

- id: F-pit02
- status: active
- rationale: The damage is deferred — a bad entry passes review today and misleads every session after it
- rejected: write an unverified conclusion to the ledger — it will be quoted as established fact in a week
- rejected: create a bead so large that progress cannot be judged — "done?" has no answer, so the bead never closes
- rejected: skip the pre-compaction persistence routine — the conclusions are cheapest to write while still in context

4. **Writing temporary conclusions to Ledger**
   - Symptom: Unverified hypotheses get written to facts; future sessions treat them as confirmed
   - Cause: Blurred boundary between "speculation" and "fact"
   - Fix: Ledger only accepts verified information; writing requires human approval

5. **Beads task granularity gets out of control**
   - Symptom: A single bead is too large (e.g. "complete the entire module"), making accurate progress tracking impossible
   - Cause: Insufficient task decomposition
   - Fix: A bead should be completable within 1–3 sessions

6. **Forgetting to persist before compaction**
   - Symptom: Key conclusions lost after context compaction; next session must re-derive them
   - Cause: Did not perform the pre-compaction persistence routine
   - Fix: When context approaches its limit, proactively run the persistence workflow

## Architecture Evolution Pitfalls

- id: F-pit03
- status: active
- rationale: The ledger degrades by accretion, not by any single bad decision
- rejected: only append to facts and never review — the startup read grows until reading it costs more than it saves
- rejected: keep the same information in both beads and facts — two copies, two truths, one stale

7. **Facts files growing without bounds**
   - Symptom: Facts files become increasingly long, raising read overhead
   - Cause: Only adding, never removing; no periodic review
   - Fix: Periodically review facts files; mark outdated content for deletion or archiving

8. **Duplicate information in Beads and facts**
   - Symptom: The same information exists in both Beads notes and Ledger facts
   - Cause: Unclear boundary between "what to do" and "what is"
   - Fix: Clear division — Ledger stores facts, Beads stores progress
