# Concurrent preview requests Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for implementation and verification.

**Goal:** Avoid duplicate decode/decryption and original fallback for overlapping requests of the same protected preview.
**Architecture:** Only in-flight results share a future keyed by storedName/MIME/size. Each HTTP request retains its controller ACL check. Owner uses existing two-slot/input/output budgets; at most8followers globally wait at most250ms, then use existing original fallback. No persistent cache/files/schema/dependencies.
**Tech Stack:** Existing Java21 concurrency, Spring service, JUnit and HTTP load fixture.
**Spec:** MEDIA_LOAD.md observed8reduced/24original per32same-file burst requests. AGENTS safety and compatibility rules apply.

## Constraints
- No Docker/live DB/uploads/keys/Push/design/SSE changes.
- Remove flights on success/failure; don't retain bytes between sequential requests.
- Runtime authentication/decryption errors propagate to waiting callers; never convert them into cached success.
- Keep CPU2, read8MiB+1/output512KiB bounds; follower limit/timeout/interrupt and unrelated keys need tests.

## Tasks
- [x] RED concurrency, cleanup, failure and follower-budget tests.
- [x] Implement minimal overload, integrate after metadata/MIME validation and existing ACL.
- [x] GREEN; review security/lifetimes; compare real HTTP bursts with previous raw measurement.
- [x] Full backend/frontend checks and disposable PG; docs and separate-index checkpoint. No percentage increase merely for a local improvement.

Validated: duplicate source RED→GREEN; limits/timeouts/interrupt/failure/key separation/no cache; ACL while an owner runs.79backend77passed/2skips,28PG,37Node/lint/build,68dev/61production+7expected skips.2real HTTP runs32reduced/0fallback per format vs previous8reduced/24original. Review no blockers; existing ACL TOCTOU and global active RAM limits remain documented in PREVIEW_FLIGHTS.md.
