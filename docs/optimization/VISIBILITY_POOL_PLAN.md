# Shared media visibility Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation and verification.

**Goal:** Avoid per-image IntersectionObserver instances and fix attachment rendering when the API is unavailable.
**Architecture:** Share one observer per scroll root/margin, with per-target subscribers and cleanup after last unsubscribe. Keep150px load and1000px release margins and existing one-shot/eviction behavior; no-IO renders children like avatar fallback. No UI/API/dependency/data changes.
**Tech Stack:** Existing React19/Vite, native IntersectionObserver, Node and Playwright.
**Spec:** STATUS.md stages3/6 memory/lifetimes; ProtectedImage currently creates one observer per avatar and DeferredMedia one/two per attachment, unconditionally.

## Constraints
- Preserve scroll anchors, image dimensions, native controls, Blob leases/session cleanup, Push and design.
- Disconnect/unobserve last subscriber, ignore removed target/late disconnected-pool callbacks; do not retain roots/targets after unmount.
- No Docker/DB/uploads/keys/SSE/deployment changes.
- Count native observers/targets, do not equate counts to measured heap or CPU acceleration.

## Tasks
- [x] RED browser fallback and many-avatar observer-count tests; unit subscription lifecycle tests.
- [x] Implement shared visibility helper and integrate two existing components.
- [x] GREEN and independent lifecycle review, full Node/lint/build/dev/prod and real HTTP regression.
- [x] Record evidence/limitations and scoped Git checkpoint; no automatic percentage increase for one local fix.

Ruling: rollback constructor/observe errors and drain old queued records with target identity snapshots — three additional Node RED cases exposed retained/poisoned targets and delivery to a replacement.8unit+2browser GREEN, final45Node/lint/build/70dev/63production+7expected skips and77backend passed/2expected skips. Review no blockers. No PG repeat for frontend-only changes. Evidence VISIBILITY_POOL.md; checkpoint codex/optimization-visibility-pool.
