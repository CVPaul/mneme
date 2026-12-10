# Invariants

## Secrets never enter the repository

- id: F-inv01
- status: active
- rationale: A clone is permanent and public in practice; a key that lands in history stays in every fork
- rejected: committing `.env` for convenience — one clone leaks every key
- rejected: keeping secrets in the database — they end up in dumps and backups

Replace this example with your project's own hard rules. Each one needs the
alternative it forbids: an invariant with no rejected option cannot stop anyone
from re-deciding it.
