# Пересмотр отчётности по исходному ТЗ — 14.11.2026

78% были средним десяти субъективных оценок, назначенных Codex с одинаковыми весами. Арифметика верна (780/10), но исходное ТЗ не задаёт ни этих весов, ни частичного покрытия75/85/90%. Погрешность±5п.п. также не является статистически рассчитанной. Следовательно, утверждение «осталось22%объёма требований» не подтверждено и удалено. Историческая оценка остаётся ориентиром, не объективным счётчиком или прогнозом сроков.

Последние preview/query/observer исправления полезны и проверены, но повторение одного процента без движения крупных критериев скрыло перекос работы в сторону локальных улучшений. Следующий приоритет — цельные пользовательские сценарии настоящего UI/API, полная таблица измерений и проверка ресурсов, а не бесконечные micro-optimizations.

## Что не является самостоятельным обязательным барьером

- Shared polling между вкладками, durable retry queue, attachment idempotency — варианты решения подтверждённых проблем, не автоматически обязательные технологии исходного ТЗ.
- Жёсткий общий active RAM cap — возможная политика, а не буквальное требование. Необходимо подтвердить разумное потребление памяти репрезентативной нагрузкой.
- SSE/WebSocket — требуется сравнить варианты. SSE_EVALUATION.md уже существует; отсутствие реализации не незавершённость обязательной функции. Автоматическое внедрение запрещено пользователем.
- Полный Flyway baseline и работа на production не безусловное требование. Безопасная SQL-проверка/обоснование, подготовка применения/отката и разрешение на рабочее внедрение учитываются отдельно.

## Реальная оставшаяся приёмка

| Блок | Проверяемый результат | Текущее состояние |
|---|---|---|
| Пустой диалог → первое сообщение | Реальные A/B UI/API, у B скрыт до первой отправки, затем preview/unread/read | Цельный targeted и полный80tests прогон прошли; Java подтверждает персистентность |
| Pin/mute/удаление/возобновление | Persistence после reload, другая вкладка, оба режима удаления, повторное создание | Targeted/full lifecycle пройдены; лимит/order10/slot reuse/reload теперь пройдены real UI/API; concurrent races остаются отдельными |
| Аккаунты/профили/материалы | Полный UI входа/профиля и все существующие категории/пагинация на real API | Материалы: четыре категории, files/links50+1, protected download и clear isolation прошли настоящий UI/API; Профиль edit/save/reload/public view/privacy проверен на real UI/API; UI входа/SMTP и расширенные profile сценарии остаются. Детали MATERIALS_ACCEPTANCE.md и ACCEPTANCE_MATRIX.md |
| Сравнительные измерения | Все исходные показатели этапа9, с указанием baseline/current/mock/HTTP/render | Есть полезные локальные серии; полной сопоставимой таблицы ещё нет |
| Ресурсы и нагрузка | Репрезентативная длительная нагрузка, CPU/RAM/большие файлы/логи | Есть bounded bursts, sampled heap и SQL fixtures; не steady-state приёмка |
| Устройства и внешняя доставка | iPhone/Android PWA, клавиатура, микрофон, SMTP/Push/logout/relogin | Реальные устройства/доставка не подтверждены mocks или viewport Chrome |
| Пакет внедрения | Полный отчёт, риски, безопасные шаги/откат; применение отдельно | Локальные checkpoint есть; рабочий деплой/DDL только по подтверждению |

Далее отчёт должен называть закрытые критерии и доказательства, а также оставшиеся проверки. Число тестов, коммитов или новых документов не является числом завершённых этапов. Устройства — общий уровень проверки, а не новая одинаковая задача в каждом разделе. Точное новое значение процента не назначается для удовлетворения ожидания роста.

По запросу пользователя текущий ориентир — около80% после цельной приёмки lifecycle/materials/profile/login. Это экспертная, не статистическая оценка; рост не выводится из количества тестов. Real UI login на verified account прошёл; UI регистрации/verification/SMTP, no-reload shell logout и реальные устройства остаются открыты.

Уточнение приёмки: регистрация/verification/первый login прошли настоящий UI/API с mock mail transport; account switching усилен до same-document/no-reload с draft/DOM checks. Это не реальная SMTP/Push-доставка, не полное обнуление heap и не проверка всех late-response гонок. Подробности REGISTRATION_ACCEPTANCE.md и LOGIN_ACCEPTANCE.md.

Новый ориентир по запросу пользователя — около82% после real UI сценариев и HTTP списка/split ack на H2/PG. Это субъективная оценка без точности до единиц процентов. Измерительные пробелы API списка/ack частично заполнены current-only/mode сериями; paired UI baseline,minute traffic,нагрузка,RSS,устройства/реальная доставка остаются. Нельзя считать тесты или raw samples процентом закрытого ТЗ.

Ориентир после cold/warm HTTP/H2 браузерной серии — около83%, субъективно. Для списка появились30пар current-only readiness/body timings с actual disk/new-document proof. Это не полное историческое before/after и не основание закрыть весь этап9; разница включает прогрев JS/HTTP/profile/backend.

После current natural-poll delivery/полного60s active trace ориентир около84% (экспертно,не точный процент). Появились30samples send/ack→DOM и80events/minute вместо прежних единичных наблюдений. Нет исторического before/after,server commit→paint,реальной доставки Push,device или steady-state приёмки. SSE_EVALUATION.md дополнен данными,реализация не включалась.

После bounded3min HTTP/H2 нагрузки с отдельным Node и Windows memory sampler ориентир около85% (экспертная оценка,не точный процент). Появились actual JVM CPU/heap и WorkingSet/private-byte samples, recovery и raw verification; это не длительная production/PG/всефункциональная нагрузка и не leak proof.

После guarded PostgreSQL-backed3min workload ориентир около86% (экспертно,не точный процент). Это проверка реального драйвера/DB под ограниченным paced HTTP иJava resource samples,не измерение CPU/RAMвсегоPostgreSQL+Java стека или production capacity. Счётчик тестов не используется как процент этапов.

После отдельного owned DBcontainer metrics sampler ориентир около87% (экспертный). Появились67Docker snapshots иразделениеJVM/DBmemory; это не точный stackRSS,phase CPUintegral,production capacity илиpaired acceleration. Count тестов не преобразуется в процент.

После actual frequent SQL audit илокального latest-query исправления ориентир около88% экспертно. Это не рост за число тестов: устранена воспроизведённая5s sparse-case проблема безсхемы/DDL,пройденыRED/GREEN/семантика/всярегрессия.0.248ms — singlewarm SQLplan,неHTTP/production скорость;большиеowned histories/полныйbefore-after/longload/device/Pushостаются.

Dense-owned проверка DENSE_LATEST.md не повышает ориентир около88%: она расширяет доказательства для ранее исправленного latest query. Три распределения включают 100550 собственных и 100000 чужих сообщений, но один warm SQL run не закрывает HTTP before/after, миллионы сообщений, длительную нагрузку, устройства или реальный Push. Новые тесты не переводятся в проценты ТЗ.

После API_CONTRACT.md ориентир около89% экспертно: сверены34явных application mappings/guards/contracts/пробелы тестов, воспроизведены и устранены MVC404/405/415→500 и null senderId→500, последовательные expiry/resend/replay прошли H2/PG. Это изменение подтверждённых границ backend/error acceptance, не пересчёт количества тестов. Полная endpoint/Push request matrix, реальные SMTP/Push/PWA/device, concurrent verification, длительный load и сопоставимые HTTP измерения остаются открыты.

Push API regression15.11.2026 — [PUSH_API.md](PUSH_API.md): все5routes401 без/с invalid bearer, repeat subscribe/owner transfer/foreign unsubscribe/own delete/count isolation на test H2; sendTest подавлен spy, реальная доставка не проверяется. Independent review без блокеров. Полный107backend/100passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7expected skips прошли. PostgreSQL не повторялся, production source/config/schema не менялись. Общий ориентир около89% сохраняется: новые тесты не равны реальной Push/device приёмке. Checkpoint codex/test-push-api.

Push validation15.11.2026 — PUSH_VALIDATION.md: RED500→GREEN400 для missing keys и уже существующих invalid subscription ограничений;8invalid bodies и сохранность прежней записи. Focused4passed; полный108backend/101passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7expected skips прошли. Read-only review Java/tests без блокеров. PG не повторялся (SQL не менялся). Новых настроек/зависимостей/схемы/доставки нет, рабочиеDocker/DB/data не затрагивались. Scoped checkpoint codex/fix-push-validation исключает application.yaml divergence неизвестного происхождения. Ориентир около89% сохраняется; реальнаяPush/device/longload приёмка открыта.

Public ID acceptance15.11.2026 — PUBLIC_ID.md: dedicated PATCH нормализация/login/JWT/history continuity иотказы401/403/400/409 с сохранностью persisted ID; приложение не менялось. Focused5passed; полный110backend/103passed/7expected skips,35disposablePG/0skips+restore,45Node/lint/build/Compose,70dev/63production+7source-inspection skips прошли. Independent review без блокеров.3workingID/StartedAt/running snapshots совпали, temporarycontainer удалён. Это MockMvc/service fixture, не новый UI/network/concurrency/commit proof. Общий ориентир около89% сохраняется: закрыт отдельный API-критерий, не реальнаяPush/PWA/device/longload приёмка. Scoped checkpoint codex/test-public-id.

Multipart errors15.11.2026 — MULTIPART_ERRORS.md: REDmissingfile500→GREEN400, wrongpart400, missing sender400, anonymous/invalidJWT401, JSON415. Focused8passed; full112backend/105passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7source-inspection skips passed. Read-only review без блокеров (datasource reviewer не проверял; главный агент использовал test/H2). PG не повторялся: SQL неизменен. One annotation entry only, upload/storage/crypto/Push/workingDocker/DB/data/config не менялись;SSE/deployment отсутствуют. Scoped checkpoint codex/fix-missing-upload-part. Экспертный ориентир около89% сохраняется, не пересчёт tests в процент.

API bearer matrix15.11.2026 — AUTH_MATRIX.md: runtime manifest34explicit mappings совпал;30protected×missing/malformed/signed-expired401 и4public anonymous malformed400/invalid+expired401,102requests в2tests. Это не102сценарияТЗ и не полнаяownership/business acceptance. Focused2passed; full114backend/107passed/7expected skips,45Node/lint/build/Compose,70dev/63production+7source-inspection skips passed. Review без блокеров; methodless future RequestMapping/точнаяdecoder reason диагностика остаются ограничениям. PG не повторялся, приложения/SQL/config/workingDocker/DB/data/Push не менялись,SSE/deployment отсутствуют. Scoped checkpoint codex/test-api-bearer-matrix. Экспертный общий ориентир около90% после полного current explicit API bearer барьера и ранее закрытых API ошибок; не математический счётчик. Device/PWA/реальнаяPush/SMTP/longload/pairedHTTP/полнаяACLматрица остаются.
