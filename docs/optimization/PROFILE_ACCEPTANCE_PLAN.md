# Profile acceptance Implementation Plan

**Goal:** Close the local own/public profile UI/API gap without changing application behaviour.
**Architecture:** Existing opt-in RealBrowserHttpTest, isolated UUID H2 and loopback production dist. Two synthetic JWT contexts; no API mocks or production resources.
**Tech Stack:** Java21/JUnit, Node and existing Playwright/Chrome.

- [x] Add Java synthetic users/child runner and persisted field assertions.
- [x] Add profile UI edit/save/reload and peer public-profile/privacy checks; validate unauthorized private GET/PATCH.
- [x] Run targeted then full backend and frontend checks; record limits and update acceptance evidence.

Files: RealBrowserHttpTest.java owns fixture/cleanup; browser/profile.mjs owns actual browser assertions. Tests/report only unless a reproducible application defect requires correction. Do not test real SMTP, change Docker/DB/Push/SSE or print tokens.
