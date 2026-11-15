# API bearer matrix plan

- [x] Explicit manifest of34method/path application mappings, compare against actual Spring /api mappings so new routes require acceptance update.
- [x] All30protected routes: missing/malformed/validly signed expired JWT401. Four public POST routes: no-token malformed body400, invalid/expired token401. No handler side effects.
- [x] Real security/test H2, printing disabled, no production credentials or changes. Focused/full backend/frontend checks, independent review, scoped checkpoint. Ownership/valid-token/business acceptance remains separate.
