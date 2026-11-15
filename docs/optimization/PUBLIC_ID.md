# Dedicated Public ID API acceptance — 15.11.2026

Test-only блок: AccountHttpRegressionTest проверяет ранее не покрытый dedicated PATCH public-id, не меняет приложение или политику идентификаторов.

Настоящие security/service/JPA/BCrypt на synthetic test account, MockMvc integration, transaction rollback и mock mail. Имя с пробелами/uppercase нормализуется; новый login успешен, прежний404; исходный JWT продолжает получать профиль по internal ID. Публичные lookup/search не раскрывают email/password. Существующая история через GET page содержит прежний message ID и новый sender publicId; open по новому имени возвращает прежний chat ID. Чат/сообщение созданы напрямую через service как fixture, не через новый browser/network сценарий.

Anonymous401, чужой JWT403, missing/null/blank/недопустимый ID400, занятый и тот же ID409. После flush/clear оба persisted ID неизменны при отказах. Same-ID409 сохранён как текущий контракт; это не новая идемпотентная семантика. Новых UI/SMTP/device/concurrent/commit-between-requests доказательств нет.

Фокусный H2:5tests/0failures/errors/skips, BUILD SUCCESS. Независимое static review без блокеров; reviewer тесты не запускал. Общие результаты — RESULTS.md. Повтор: Java21 из backend `.\mvnw.cmd -B -ntp '-Dtest=AccountHttpRegressionTest' '-DargLine=-Xmx256m' test`; PG — существующий Test-Postgres.ps1 только с disposable DB.

Рабочие Docker/БД/данные/keys/uploads/Push не изменяются, SSE/deployment отсутствуют. Нового измеренного ускорения нет. Процент общей приёмки не вычисляется из числа assertions.

Public ID acceptance15.11.2026 — PUBLIC_ID.md: dedicated PATCH нормализация/login/JWT/history continuity иотказы401/403/400/409 с сохранностью persisted ID; приложение не менялось. Focused5passed; полный110backend/103passed/7expected skips,35disposablePG/0skips+restore,45Node/lint/build/Compose,70dev/63production+7source-inspection skips прошли. Independent review без блокеров.3workingID/StartedAt/running snapshots совпали, temporarycontainer удалён. Это MockMvc/service fixture, не новый UI/network/concurrency/commit proof. Общий ориентир около89% сохраняется: закрыт отдельный API-критерий, не реальнаяPush/PWA/device/longload приёмка. Scoped checkpoint codex/test-public-id.
