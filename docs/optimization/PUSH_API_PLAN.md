# Push API regression plan

Goal: verify existing subscription lifecycle without changing application or delivery policy.
Scope: PushApiRegressionTest, real security/service/JPA on transactional test H2, dummy VAPID strings. Spy suppresses sendTest before any request; never invoke notification delivery. No Docker/DB/config/dependency changes.

- [x] Cover all five mappings with missing/malformed bearer401.
- [x] Verify repeat subscribe, two-account counts, existing endpoint transfer, foreign unsubscribe protection, own unsubscribe and idempotent repeat against persisted rows.
- [x] Verify configured/unconfigured key/status responses and test-route delegation with delivery suppressed.
- [x] Full backend/frontend checks, independent review, update evidence and scoped checkpoint. Preserve prior staged work. Autonomous execution already authorized.
