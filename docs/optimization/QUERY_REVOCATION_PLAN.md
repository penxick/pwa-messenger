# Query cache revocation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement and verify this approved bugfix scope.

**Goal:** Release revoked history/materials payloads from Query without changing normal caches or user data.

**Architecture:** Use the existing denyCachedChat for history HTTP 403/404 from a separate stable effect. On advanced clearedThrough, cancel and remove only older materials keys for the same account/chat before publishing the new history; keep current/future keys and unrelated caches.

**Tech Stack:** Existing React19/Vite8/TanStack Query5, Node tests and Playwright. No dependencies.

**Spec:** Existing STATUS.md stages3/6/8 and AGENTS.md preservation/isolated testing rules; read-only investigation found cached items retained after remote denial and old clear-cursor materials retained for ten minutes.

## Global Constraints

- Preserve features, design, API and Web Push; no Docker/database/uploads/keys/deployment changes, no SSE.
- Do not clear all Query data or remove ordinary category caching.
- Cancellation must prevent late loaders from restoring removed cache entries.
- Other account/chat data and current/future clear cursors stay intact.

## Steps

- [x] Reproduce history403/404 and advanced-clear retention with real Query cache inside the Vite browser; no application test hooks.
- [x] Implement the smallest stable denial effect and targeted older-materials purge.
- [x] Check active/in-flight cancellation, late resolution, cache scope and retry recovery.
- [x] Run Node/lint/build and full dev/production browser regression. Source-module cache inspection runs in dev; production UI behavior remains covered by existing clear/denied scenarios.
- [x] Independent review, documentation, scoped Git checkpoint. Keep progress77% for this local correction.

Ruling: seed the cache before useQuery instead of initialData — review and browser RED found disk payload retained in resetState; public setQueryData keeps warm/offline behavior without that snapshot. Cost: seeded isFetched becomes true, unused by this UI.

Ruling: cleanup before final current merge — a cancellation microtask can complete a send; RED/GREEN keeps that message.

Ruling: apply the same clear/denial contract to loadOlder and guard its imperative commit — older can discover clear first, and logout can happen during cancellation. All paths reproduced RED then seven targeted browser scenarios GREEN; two seed Node tests pass. Older-first fixture controls head responses, avoiding timer races. Final:37Node,68dev/61production+7expected skips,lint/build and71Java passed/1PG-onlyskip. Review no blockers; checkpoint codex/optimization-query-revocation prepared through a separate index.
