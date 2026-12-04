# API contract and verification boundaries Implementation Plan

**Goal:** finish the current controller inventory and reproduce protocol-error handling without changing successful API contracts.

**Architecture:** existing Spring MVC advice, real security filter chain with synthetic JWT, isolated test profile; transactional account fixtures and mocked mail transport. No new dependencies, services, schema or deployment.

**Spec:** AGENTS.md, STATUS.md stages 4/7/8/10, ACCEPTANCE_MATRIX.md scenario 1.

- [x] Reproduce unsupported method/media type and missing resource responses in RequestErrorContractTest; preserve authentication precedence and existing error envelope. Expected 405 + Allow, 415 + Accept, 404; genuine internal exceptions remain 500. If RED confirms catch-all interception, handle only the confirmed MVC exceptions and preserve framework headers.
- [x] Add deterministic expiry/resend/consumed-code checks to AccountHttpRegressionTest using stored synthetic codes and mail capture, no sleeps or real SMTP. Verify no state mutation on rejection; explicit ownership/auth limitations remain documented.
- [x] Reproduce nullable sender/current-user IDs before controller guard. Reject confirmed missing senderId as400 locally in ChatController; retain anonymous401 and spoofed-ID403. No blanket NullPointerException-to-400 mapping.
- [x] Integrate read-only controller mapping/ACL/error/test inventory into API_CONTRACT.md, including untested and historical behavior. No API redesign or speculative fixes.
- [x] Run focused RED/GREEN, complete backend/frontend checks and disposable PG regression/restore; independent review, scoped diff/checkpoint codex/fix-api-errors, report actual acceptance progress.

Ruling: continue in the authorized dirty workspace with separate-index scoped checkpoints, preserving all previous changes. Prior permission to execute autonomously supersedes repeated skill handoff questions. This is a protocol defect investigation and acceptance work, not authorization to alter account security policy or working services.

Ruling: RED found senderId null unboxing →500, but open currentUserId is primitive long and already rejects absent/null as403. Correct the initially overbroad test expectation, preserve that existing403 and the CurrentUser helper; fix only nullable sender input in ChatController. No new authentication policy.
