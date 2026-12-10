# bench

Two scripts, one corpus.

```
node bench/run.mjs          # pass/fail against probes.jsonl; exit 1 on any miss
node bench/run.mjs --verbose
node bench/calibrate.mjs    # where the conflict threshold should sit
```

`probes.jsonl` holds sentences an agent might emit in a fresh session, each with
what the ledger *should* say. Probes are written when a real failure is found and
are never edited to make the numbers look better.

## The threshold is not a knob to turn casually

`bench/calibrate.mjs` scores every probe with the threshold at zero and sweeps it.
On the current 35-probe corpus:

| threshold | recall | false positives |
|---|---|---|
| 0.20 | 22/23 (96%) | 1/12 |
| **0.34 (current)** | **21/23 (91%)** | **0/12** |
| 0.55 | 17/23 (74%) | 0/12 |

The interesting part is not the table, it is the two probes closest to the line:

- nearest **false positive**: 0.25 — "cache exchange rates in Redis for 60 seconds"
  against the PostgreSQL-advisory-lock fact. Caching is not re-litigating the lock.
- nearest **miss**: 0.33 — the `.env` vs `dotenv` probe, already documented as a
  data problem (list both spellings in the entry), not a scoring problem.

So 0.34 sits in an 0.08-wide gap. Dropping to 0.26 would catch one more probe and
leave 0.01 of margin above a real false positive — that is not calibration, that
is fitting the corpus. The default stays, and the headroom is the useful number:
**any rule change that inflates scores by more than about 0.08 starts producing
false positives here.**

`MNEME_CONFLICT_THRESHOLD` overrides it for a project whose vocabulary is
different from this corpus. Change it there, not here.

## Caveats this bench cannot escape

- 35 probes is a prior, not a measurement of the world.
- The probes are also what the rules were tuned against, so the frontier is
  optimistic. A clean reading needs probes written *before* a rule change.
- Two probes are recorded as known limits rather than passes: cross-language
  matching, and the `.env` wording. They are counted in recall and reported as
  misses, not hidden.
