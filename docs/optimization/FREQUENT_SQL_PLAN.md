# Frequent repository SQL plan Implementation Plan

Goal: inspect frequent SQL and eliminate confirmed correlated latest selection without requiring schema changes.
Architecture: transactional HistoryPlanTest captures actual ORM SQL and historical control, prepared bindings and bounded5s EXPLAIN/results with savepoints. Sparse fixture600owned/100000foreign messages,20000extra users/5000extra pairs. One repository JPQL changes to grouped max; candidate indexes exist only in rollback tests. No working DB/Docker changes.

- [x] Capture five repository SELECTs and historical control; validate bindings, IDs/digests/unread/read-clear semantics.
- [x] Preserve baseline, reproduce RED sparse latest assertion, minimally rewrite repository JPQL and confirm GREEN without candidate indexes. Record stage/elapsed for cancellation.
- [x] PG30/restore, full backend/Node/lint/build/dev/prod checks and independent review; document warm-fixture/index-cost/production limits and scoped checkpoints.
