# Backend Push API regression — 15.11.2026

PushApiRegressionTest проверяет существующую реализацию без изменений приложения, настроек или схемы. Spring test profile, transactional H2, synthetic users/endpoints и dummy VAPID strings. Реальные security filters, TokenService, controller, subscription service и JPA repository. MockMvc — controller integration, не сетевой HTTP.

## Подтверждённая область

- Все пять Push mappings отклоняют отсутствующий и malformed bearer401 до handler.
- Повтор subscribe одного endpoint оставляет одну подписку; status считает только текущий JWT account.
- B не удаляет endpoint A; подписка B на тот же endpoint переносит owner согласно существующему контракту. После flush/clear owner прочитан из JPA заново.
- После transfer A не удаляет endpoint B; B удаляет свой, повтор удаления безопасен; оба счётчика0, запись отсутствует после flush/clear.
- Configured public-key200/statustrue, simulated unconfigured public-key503/statusfalse.
- POST test возвращает queuedtrue и делегирует текущий JWT ID в sendTest. Spy подавляет sendTest в BeforeEach до любых запросов; реальная доставка, payload encryption и gateway не вызываются.

Dummy VAPID strings намеренно не являются рабочими ключами: проверяется хранение подписок, которое не разбирает эти строки. Send/notify никогда не вызываются реально; `.invalid` endpoint не используется для сетевого запроса. Данные откатываются тестовой транзакцией. Нет SMTP/Push gateway/device proof, конкурентного transfer/subscribe или PostgreSQL-проверки новых тестов. Ошибки invalid/unconfigured subscribe и их существующий500 контракт не меняются этим блоком.

Фокусный запуск:3 tests /0 failures/errors/skips, BUILD SUCCESS. Независимое статическое ревью без блокеров. Общая test transaction не проверяет commit между запросами; configured=false проверен stub, не вторым Spring context с пустыми ключами. Повторение из backend с Java21: `.\mvnw.cmd -B -ntp '-Dtest=PushApiRegressionTest' '-DargLine=-Xmx256m' test`. Полные результаты после общего прогона — RESULTS.md.

Рабочие Docker/БД/volumes/uploads/ключи/Push не изменяются. SSE/deployment отсутствуют. Проверка не даёт нового измеренного ускорения.

Push API regression15.11.2026 — [PUSH_API.md](PUSH_API.md): все5routes401 без/с invalid bearer, repeat subscribe/owner transfer/foreign unsubscribe/own delete/count isolation на test H2; sendTest подавлен spy, реальная доставка не проверяется. Independent review без блокеров. Полный107backend/100passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7expected skips прошли. PostgreSQL не повторялся, production source/config/schema не менялись. Общий ориентир около89% сохраняется: новые тесты не равны реальной Push/device приёмке. Checkpoint codex/test-push-api.
