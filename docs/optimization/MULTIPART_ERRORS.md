# Missing attachment part — 15.11.2026

RED RequestErrorContractTest:8tests/1failure, authenticated multipart missing file returned500 instead of400. Specific MissingServletRequestPartException was caught by generic500 advice.

Fix: one annotation entry in existing invalid-parameter handler, preserving timestamp/status/error/message with generic parameter message. No blanket MultipartException/IOException mapping, no upload/storage/encryption/Push changes.

Regression: no file/wrong-named part400; missing/invalid bearer401 before parsing; valid file but missing sender400; JSON rather than multipart415. Synthetic request, real security/MockMvc/test H2; parsing rejects before upload service/storage. This is not malformed wire-boundary/container parser/oversized-file coverage or real network/upload concurrency proof. Existing full regressions cover valid encrypted attachments separately.

Repeat from backend with Java21: `.\mvnw.cmd -B -ntp '-Dtest=RequestErrorContractTest' '-DargLine=-Xmx256m' test`. General checks/results — RESULTS.md. No working Docker/DB/data/config changes or deployment. No new measured speedup.

Multipart errors15.11.2026 — MULTIPART_ERRORS.md: REDmissingfile500→GREEN400, wrongpart400, missing sender400, anonymous/invalidJWT401, JSON415. Focused8passed; full112backend/105passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7source-inspection skips passed. Read-only review без блокеров (datasource reviewer не проверял; главный агент использовал test/H2). PG не повторялся: SQL неизменен. One annotation entry only, upload/storage/crypto/Push/workingDocker/DB/data/config не менялись;SSE/deployment отсутствуют. Scoped checkpoint codex/fix-missing-upload-part. Экспертный ориентир около89% сохраняется, не пересчёт tests в процент.
