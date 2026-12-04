# Owned disposable PostgreSQL chat load Implementation Plan

Goal: repeat existing bounded3minute HTTP/JVM resource workload with PostgreSQL backing, without exposing working databases to test DDL.
Architecture: optional MeasureChatLoad in existing Test-Postgres.ps1, after all restore checks. Before datasource/JPA init test verifies allowed URL/user/generated password, owned name/nonce and Docker read-only label/running/loopback port facts. Default remains forced UUID H2. No production/compose/volume/source changes.

- [x] Add pure guard tests rejecting unowned/mismatched targets; runtime Docker verification before registration of PG datasource.
- [x] Extend opt-in runner and neutral datasource wording; independent safety review before run.
- [x] Dedicated guard tests, disposable PG regression+load/snapshot cleanup, raw verification and full normal regression; document JVM-only CPU/RSS/PG limits and checkpoint.
