# Multipart error contract plan

- [x] Reproduce missing file/wrong part as400 rather than500; anonymous/invalid JWT401 precedes parsing, missing sender400 and nonmultipart415 stay unchanged.
- [x] If confirmed, register only MissingServletRequestPartException in existing invalid-parameter handler. No blanket MultipartException mapping or changes to upload/encryption/storage/Push.
- [x] Focused/full backend/frontend checks, read-only review and scoped checkpoint. Test/H2/synthetic request only; no working Docker/DB/data/config changes.
