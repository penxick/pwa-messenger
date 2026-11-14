# Dense owned-history latest validation Implementation Plan

Goal: test grouped latest beyond sparse fixture without changing production query prematurely.
Architecture: transactional HistoryPlanTest, actual ORM SQL/current+historical control, prepared bindings/savepoint5s bounds. Incremental own600→100550→plus100000foreign messages; known seed latest IDs, candidate index only after all baseline cases and rolled back. Owned disposable PostgreSQL only.

- [x] Capture two actual SQL forms and verify current results in three distributions.
- [x] Compare final full row digests before/after candidate and with control wherever it completes; retain cancellations with stage/elapsed.
- [x] PG regression/restore, independent review/raw verification/full checks; no production changes without confirmed defect. Scoped checkpoint: codex/validation-dense-latest.
