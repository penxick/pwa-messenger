# Real materials acceptance Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans and independent review.

**Goal:** Verify original acceptance scenario16 across real categories, pagination and per-user clear.
**Architecture:** Existing RealBrowserHttpTest UUID H2/loopback/production dist; service-seeded encrypted PNG/WAV/51files and51links, two JWT/browser contexts. UI reads/catalog pagination/download/clear; API and Java validate boundaries. No API mocks or production resources.
**Tech Stack:** Existing Java21/JUnit/Node/Playwright/Chrome; no dependencies.
**Spec:** ACCEPTANCE_MATRIX.md scenario16 remaining categories/pagination; original TZ preserving materials and secure attachments.

## Constraints
- No app/Docker/production DB/uploads/keys/Push/SSE changes without a confirmed defect.
- Old media/file fixtures must be outside latest50history; verify cursor pages/unique IDs and actual protected download bytes.
- Links use example.invalid and are never opened. WAV metadata/controls are synthetic, not microphone/device playback proof. Video codecs remain separately unverified.
- Clear A must remove old material access/Blob and leave B's permitted content intact.

## Tasks
- [x] Seed isolated fixtures and implement real UI/API materials flow.
- [x] Verify all four categories,51files/51links over two pages, explicit file download, audio metadata.
- [x] Verify clear isolation/API ACL and peer retention, then meaningful targeted/full checks and review.
- [x] Update scenario16 evidence and remaining limitations without inventing a percentage. Scoped checkpoint: codex/acceptance-materials.
