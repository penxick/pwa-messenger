# Real UI/API chat acceptance Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline validation; do not pause between authorized steps.

**Goal:** Close concrete acceptance gaps for empty chat, first message, unread/read, controls and deletion/resumption across real clients.
**Architecture:** Existing opt-in RealBrowserHttpTest UUID H2/loopback/synthetic users and production frontend; additional browser script, no API mocks or production services. UI performs mutations, real GET and Java repository assertions verify persistence.
**Tech Stack:** Existing Java21, JUnit, Node/@playwright/test/Chrome. No dependencies.
**Spec:** Original TZ stages7/10 and scenarios5/6/8/10/11/12/13/24/25; PROGRESS percentage audit is documented separately.

## Constraints
- No app/Docker/production DB/uploads/keys/Push/SSE/deployment changes unless a confirmed regression requires a scoped fix.
- Two JWT accounts, a second tab of A, desktop A/mobile-viewport B; no claim of real phone/PWA/Push validation.
- Capture unexpected API/console/page errors safely; allow only exact expected old-chat denial after everyone-delete.
- Current timing samples are observations, not baseline speedup or p50/p95.

## Tasks
- [x] UI search→empty chat hidden at B→first send/list/unread/read.
- [x] UI pin/mute/unpin/unmute persistence, reload and second-tab reconciliation.
- [x] Per-user clear preserves B; B send restores A without old history; everyone-delete clears both; recreate uses new id and first message appears at B.
- [x] Run isolated targeted and full regression; update acceptance evidence and replace misleading exact-percentage reporting. Independent review and scoped checkpoint.

Rulings: inspect unread on server/visible list after back, not a stale hidden mobile DOM; scope search-result button away from chat header; pair click/response in Promise.all; fresh recipient GET required to prove empty chat hidden. All corrected before final targeted1passed and full80tests78passed/2expected skips,45Node/lint/build. No application change needed; independent review no blockers. Historical78% is no longer treated as a measured remainder. Checkpoint codex/acceptance-chat-lifecycle via isolated index.
