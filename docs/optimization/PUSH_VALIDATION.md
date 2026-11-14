# Push client validation — 15.11.2026

RED: PushApiRegressionTest новый сценарий получил500 вместо400 на пустой подписке. Причина — IllegalArgumentException из существующей validation ветки попадал в generic500 advice.

Минимальное исправление: в PushController missing keys и в PushNotificationService существующая invalid subscription ветка бросают BadRequestException. Predicate, limits, ownership transfer, delivery/configuration и generic500 handler не менялись. Нет глобальной переклассификации IllegalArgumentException. Unconfigured subscribe сохраняет прежний server failure.

Регрессия содержит8неверных тел: missing keys/endpoint/p256dh/auth, HTTP URL, endpoint>2048, p256dh>512, auth>256. После отказов flush/clear подтверждают прежние owner/key/auth и один persisted endpoint. Это sequential MockMvc/test H2, общая rollback transaction; не commit/concurrency/PostgreSQL/network/device proof. SendTest подавлен до запросов spy; notify/send не вызываются, dummy VAPID и .invalid endpoints не используются для доставки.

Проверки и checkpoint записываются в RESULTS.md. Повтор: из backend Java21 `.\mvnw.cmd -B -ntp '-Dtest=PushApiRegressionTest' '-DargLine=-Xmx256m' test`. Рабочие Docker/DB/volumes/uploads/ключи не меняются, SSE/deployment отсутствуют. Нового измерения ускорения нет.

Independent read-only review без блокеров в Java/test diff. Review также заметил divergence application.yaml относительно прошлого checkpoint; этот файл агент не редактировал и не включает в текущий scoped checkpoint. Происхождение отличия в этой задаче не установлено; утверждения о неизменности всего грязного дерева не делаются. Рабочие сервисы не изменялись командами этого блока.

Push validation15.11.2026 — PUSH_VALIDATION.md: RED500→GREEN400 для missing keys и уже существующих invalid subscription ограничений;8invalid bodies и сохранность прежней записи. Focused4passed; полный108backend/101passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7expected skips прошли. Read-only review Java/tests без блокеров. PG не повторялся (SQL не менялся). Новых настроек/зависимостей/схемы/доставки нет, рабочиеDocker/DB/data не затрагивались. Scoped checkpoint codex/fix-push-validation исключает application.yaml divergence неизвестного происхождения. Ориентир около89% сохраняется; реальнаяPush/device/longload приёмка открыта.
