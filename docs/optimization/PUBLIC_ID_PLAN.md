# Public ID API acceptance

Goal: cover previously untested dedicated PATCH public-id and continuity of login/chat identity.
- [x] AccountHttpRegressionTest: rename/normalization, new login/old rejection, existing JWT and chat/history continuity; no password/email exposure in public lookup/search.
- [x] Anonymous/foreign/missing/invalid/conflict requests preserve stored ID; retain existing same-ID409 contract rather than redesign it.
- [x] Focused H2, disposable PG/restore, full backend/frontend checks, independent review and scoped checkpoint; no working service/DB/config changes.

Test-only unless confirmed defect. Existing transaction/test profile/mock mail; suppress MockMvc printing to prevent JWT output on failure. Prior autonomous execution authorization applies.
