# Session shell acceptance Implementation Plan

Goal: strengthen real login acceptance to switch accounts without document reload, with an active draft/history.
Architecture: extend existing login.mjs / RealBrowserHttpTest with document marker, SPA navigation and draft/history isolation. No new dependencies or application changes absent a reproduced defect.

- [x] Keep a document marker across all UI navigation/login/logout and assert it survives.
- [x] Enter A/B drafts; navigate via UI, verify the original composer survives Settings transition, logout and verify private DOM/storage cleared; verify next account has neither previous history nor draft.
- [x] Run targeted/full checks, review scoped diff and record proof/limits. Preserve working Docker/DB/Push/SSE and user staging.
