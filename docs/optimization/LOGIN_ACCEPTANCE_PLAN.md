# Login acceptance Implementation Plan

Goal: verify actual UI login, wrong password and account switching against the isolated HTTP backend.
Architecture: existing opt-in UUID H2/loopback/production dist, BCrypt synthetic verified users, no seeded JWT/browser API mocks. No SMTP or production resources.

- [x] Seed two verified synthetic users and account-specific messages; child runner receives only synthetic IDs/password.
- [x] Check wrong-password400/no stored session, actual login200, own chat, logout/session purge, B login without A history and A relogin.
- [x] Run targeted/full checks; record evidence/limits and scoped checkpoint. No application changes unless a defect is reproduced.
