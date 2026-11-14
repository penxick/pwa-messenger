# Frequent repository SQL plan Implementation Plan

Goal: extend PostgreSQL plan evidence beyond history to memberships/latest/unread/Public ID exact/prefix lookup.
Architecture: existing transactional HistoryPlanTest StatementInspector captures actual ORM SQL on small fixtures before scaling; prepared synthetic bindings, bounded5s EXPLAIN/results using savepoints. Scale to600owner messages/100000foreign,20000extra users/5000extra private pairs. Candidate indexes only inside rollback transaction on disposable runner; no application/working DB changes.

- [ ] Capture five actual repository SELECTs and validate binding shapes/expected results.
- [ ] Record bounded JSON plans before/after candidate indexes; compare result hashes where baseline completes and assert expected IDs/counts after. Timeout is evidence, not a hidden pass.
- [ ] Disposable PG regression/restore, independent review and full checks; report fixture limits/no production DDL and checkpoint.
