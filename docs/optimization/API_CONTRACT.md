# Действующие API и границы проверки — 15.11.2026

Сверка текущих controller/service/DTO/SecurityConfig, а не исторической схемы архитектуры. **34 явных method/path mappings:** users 10, email 3, chats 12, presence 3, push 5 и отдельный `/api/test` 1. Не включены actuator, framework `/error`, неявные HEAD/OPTIONS и тестовые контроллеры. Список маршрутов — инвентаризация исходников, не утверждение о полном request-level покрытии каждого endpoint.

Обозначения: JWT — валидный bearer; own — совпадение ID с JWT; member — участие в чате и нужная граница clear. Все успешные ответы 200, кроме heartbeat 204. Только POST register/login/email verify/resend разрешены анонимно; слово public в пути не отменяет JWT. Моки отдельно отмечены и не доказывают реальную персистентность/доставку.

## Маршруты

| Метод и путь | Доступ, вход и ответ | Имеющееся подтверждение |
|---|---|---|
| POST `/api/users/register` | Anonymous; RegisterUserRequest → UserResponse без password | AccountHttpRegressionTest; RegistrationBrowserHttpTest |
| POST `/api/users/login` | Anonymous; пароль + emailVerified → `{user,token}` | AccountHttpRegressionTest; real browser login/logout/switch |
| GET `/api/users/public/{publicId}` | JWT; UserResponse без email | AccessBoundaryTest.publicLookupDoesNotDiscloseEmail (mock service) |
| GET `/api/users/search` | Own requesterId; query, compact=false; до25 кратких результатов | AccessBoundaryTest.compactSearchPreservesLegacyAvatarAndOmitsEmail (mock); real lifecycle косвенно |
| PATCH `/api/users/{id}/public-id` | Own; `{publicId}` → UserResponse | Отдельный request test не найден |
| PATCH `/api/users/{id}/password` | Own + oldPassword; → UserResponse | AccountHttpRegressionTest: старый login отклонён, новый принят |
| GET `/api/users/{id}/profile` | Own; UserProfileResponse с email | AccountHttpRegressionTest, AuthenticatedChatTest, real profile browser |
| GET `/api/users/{id}/avatar` | JWT; preview=false; original/preview bytes, private/no-store/nosniff | AccessBoundaryTest (mock); AvatarPreviewTest; real profile/media browser |
| GET `/api/users/{id}/public-profile` | JWT; compact=false; профиль без email | AccountHttpRegressionTest; real profile browser |
| PATCH `/api/users/{id}/profile` | Own; UpdateProfileRequest → собственный профиль | AccountHttpRegressionTest; real profile browser с foreign denial |
| POST `/api/email/send-code/{userId}` | JWT, без own comparison; plain string, mail | Отдельный request test не найден |
| POST `/api/email/resend` | Anonymous; userId; новый5min код, прежние unused помечены used; plain string | AccountHttpRegressionTest: expiry/resend/replacement/verified rejection |
| POST `/api/email/verify` | Anonymous; userId/code; consume unused/unexpired; plain string | AccountHttpRegressionTest; registration real browser |
| POST `/api/chats/private/open` | Own currentUserId; targetUserPublicId → ChatResponse; reuse пары | RealBrowserHttpTest lifecycle; ChatConcurrencyTest на service уровне |
| POST `/api/chats/messages` | Own senderId, member; MessageResponse; optional UUID clientRequestId | AuthenticatedChatTest, TwoClientHttpTest, concurrency/idempotency, real browser |
| POST `/api/chats/{chatId}/attachments` | Own senderId/member; multipart file → MessageResponse | AuthenticatedChatTest, AttachmentPreviewHttpTest, real browser |
| GET `/api/chats/files/{storedName}` | Member/clear **до bytes**; preview=false; Resource, private/no-store/nosniff | AuthenticatedChatTest, AccessBoundaryTest, AttachmentPreviewHttpTest, real browser |
| GET `/api/chats/{chatId}/messages` | Member; вся uncleared история, MessageResponse[] | TwoClientHttpTest.compareFullPageAndIdleDeltaOnSameSyntheticHistory |
| GET `/api/chats/{chatId}/messages/page` | Member; before/after взаимоисключающие; limit1–100 default50; category links/media/files/audio | ChatRegressionTest, AuthenticatedChatTest; real materials browser |
| POST `/api/chats/{chatId}/read/{messageId}` | Member; message из того же чата; монотонный cursor; `{ok:true}` | TwoClientHttpTest, ChatConcurrencyTest, real lifecycle |
| PUT `/api/chats/{chatId}/pin` | Member; pinned; limit10; `{ok:true}` | ChatRegressionTest, ChatConcurrencyTest; real pin order/limit/slot reuse |
| PUT `/api/chats/{chatId}/mute` | Member; muted; `{muted:boolean}` | ChatRegressionTest; real lifecycle |
| DELETE `/api/chats/{chatId}` | Member; forEveryone=false clear / true delete+files after commit; `{ok:true}` | AuthenticatedChatTest, ChatConcurrencyTest; real lifecycle |
| GET `/api/chats/{chatId}` | Member, включая empty; compact=false → UserChatResponse | ChatRegressionTest; real lifecycle |
| GET `/api/chats/user/{userId}` | Own; compact=false; ordered UserChatResponse[]; empty/cleared hidden | TwoClientHttpTest legacy/compact; real lifecycle/pin |
| POST `/api/presence/heartbeat` | JWT ID; 204; timestamp/cleanup | PresenceTest (direct controller) |
| GET `/api/presence/{userId}` | JWT; любой ID → `{userId,online}` | PresenceTest (direct/mock MVC) |
| GET `/api/presence/batch` | JWT; 1–100 positive ids; ID→boolean, private/no-store | PresenceTest valid/invalid/auth (direct/mock MVC) |
| GET `/api/push/public-key` | JWT; `{publicKey}` / 503 `{message}` если не настроен | PushApiRegressionTest (подробности PUSH_API.md) |
| POST `/api/push/subscribe` | JWT ID; endpoint/keys; save или transfer endpoint owner; `{ok:true}` | PushApiRegressionTest (подробности PUSH_API.md) |
| POST `/api/push/unsubscribe` | JWT ID; удаляет только свой endpoint; `{ok:true}` | PushApiRegressionTest (подробности PUSH_API.md) |
| GET `/api/push/status` | JWT ID; `{configured,subscriptions}` своего аккаунта | PushApiRegressionTest (подробности PUSH_API.md) |
| POST `/api/push/test` | JWT ID; `{queued:true}`; возможен no-op | PushApiRegressionTest (подробности PUSH_API.md); не подтверждение доставки |
| GET `/api/test` | JWT; plain `Backend works` | Отдельный request test не найден |

## Формы данных и ошибок

- UserResponse: id/publicId/username/email/createdAt/avatarUrl; публичные варианты не раскрывают email. UserProfileResponse дополнительно bio/birthDate/emailVerified. Legacy avatar сохраняется; compact возвращает защищённую versioned preview URL там, где поддержан.
- MessageResponse: id/chatId/sender/type/text/createdAt/attachments/readByRecipient. Attachment: id/fileName/storedName/contentType/fileSize/attachmentType/url/previewUrl. Page: items/hasMore/nextBefore/clearedThroughMessageId/recipientReadThrough.
- UserChatResponse: chatId/type/createdAt/otherUser, lastMessageId/SenderId/Text/Type/At/Read, pinned/notificationsMuted/unreadCount. Порядок: pinnedAt, затем свежесть сообщения.
- Advice envelope: timestamp/status/error/message. Security-filter 401 не обязан иметь этот JSON. Login unverified возвращает отдельный 403 `{message,code:EMAIL_NOT_VERIFIED,userId,email}`. Unconfigured push public-key — отдельный 503 `{message}`. Пустой avatar404 не использует envelope.
- BadRequest400, UserNotFound404, PublicIdAlreadyExists409, AccessDenied403; malformed body/параметры400. AttachmentCapacity503 с Retry-After:2 и no-store. Настоящее неожиданное исключение остаётся generic500 без детали в ответе.
- Существующие service-коды неодинаковы: send/upload nonmember и missing chat →400; history/head/read/pin/mute/delete/file ACL →403; missing attachment →400. В этом блоке эти контракты не переименовываются и не унифицируются.

## Подтверждённые дефекты и регрессия

RequestErrorContractTest сначала воспроизвёл 3 failures: вместо MVC404/405/415 catch-all advice возвращал500. Узкий handler сохраняет Spring ErrorResponse status/headers и прежний envelope:405 с Allow,415 с Accept,404 без отражения входного пути. Проверяется прежний приоритет anonymous401; отдельный mock-controller-service сбой остаётся500. [Официальный контракт Spring6.2](https://github.com/spring-projects/spring-framework/blob/v6.2.19/framework-docs/modules/ROOT/pages/web/webmvc/mvc-ann-rest-exceptions.adoc) использован через Context7 с обезличенным вопросом; реализация проверяется на фактически установленной версии, без смены зависимостей.

Фактический runtime из surefire classpath: spring-web/spring-webmvc6.2.17; документация6.2.19 относится к тому же семейству. Успех подтверждён выполнением на установленном6.2.17, не переносится автоматически на иные версии.

Отдельный RED подтвердил null senderId → NullPointerException при unboxing до guard →500. Локальная проверка ChatController возвращает400 до service; anonymous остаётся401, чужой senderId403. Open DTO имеет primitive long: отсутствующий/null currentUserId уже возвращал403, этот контракт и CurrentUser helper не менялись. Первоначальное ожидание400 для open оказалось неверным и скорректировано по фактическому контракту.

AccountHttpRegressionTest дополнен хранимыми synthetic кодами: expired →400 без consume/verify; resend инвалидирует прежний код, создаёт один active и вызывает mock mail; старый отклонён, новый с surrounding whitespace принят, replay и resend verified отклонены. Invalid/missing IDs/code не меняют чужую запись и не вызывают mail. Нет sleep/реального SMTP. Это HTTP-controller integration через MockMvc с настоящими security/service/JPA, **не сетевой HTTP и не новый UI-сценарий**; предыдущая UI-проверка находится в REGISTRATION_ACCEPTANCE.md.

## Открытые границы

1. Нужна полноценная request-level матрица всех маршрутов/ошибок и dedicated проверки Push subscribe/unsubscribe/status с двумя аккаунтами. PushSchedulingTest и frontend mocks не доказывают endpoint ownership или реальную доставку.
2. Send-code требует JWT, но не сравнивает target user ID; resend анонимный. Code-level rate limit отсутствует. Это наблюдаемые политики; изменение auth/registration policy в данном блоке не выполняется.
3. Subscribe переносит owner существующего endpoint; invalid/unconfigured subscribe бросает IllegalArgumentException/IllegalStateException, которые остаются500. Не следует глобально объявлять все такие исключения клиентскими: они могут означать серверный дефект.
4. Истечение/однократность проверены последовательно. Concurrent verify/resend, SMTP failure/retry и реальные письма остаются отдельными сценариями.
5. Framework406, missing multipart parts и другие неиспытанные формы не объявляются исправленными этим handler. Отсутствует утверждение о полном API/error acceptance.

Фокусная регрессия: 12 tests / 0 failures/errors/skips. Disposable PostgreSQL: 33 tests / 0 failures/errors/skips + dump/restore 1000 probe / 8 tables / 100 linked messages / identity / index / idempotency. Два новых email-теста выполнены и на H2, и на PostgreSQL. Протокольные RequestErrorContractTest — на H2; PostgreSQL runner сохраняет свой прежний набор классов. Рабочие 3 container ID/StartedAt/running совпали до/после, временный контейнер удалён. Inventory parser сверил 34 уникальных method/path с таблицей; независимое read-only ревью без блокеров.

Первый запуск RED внутри sandbox завис на Mockito self-attach после запуска тестового JVM, не дошёл до assertions. Завершены только проверенные тестовый JVM/attach-child и diagnostic jcmd; повтор вне sandbox выполнил assertions и подтвердил RED. Это ограничение тестового окружения, не недоступность Docker и не результат теста приложения. Зависимости/Mockito config не менялись. JWT-like token scan выбранных RED/GREEN/PG/full логов дал0; это точечная проверка шаблона JWT, не полный security audit логов.

Полный backend с opt-in real browser:104 tests /97 passed /7 expected skips /0 failures/errors, BUILD SUCCESS. Lint/build/Compose config,45Node,70dev browser и63production browser /7source-inspection skips прошли. Entry index-C5fKdjSk.js373.55kB/gzip111.19kB прежний. Пропуски backend:3PG-only и4отдельных opt-in measurements, а не отключённые ошибки. Счётчики не равны приёмке всех маршрутов или сценариев.

Checkpoint — codex/fix-api-errors, parent codex/validation-dense-latest. Главный index/ветка сохраняются; scoped production diff — только GlobalExceptionHandler и2строки ChatController. Нет новых зависимостей/конфигов/схемы. Пользовательские Docker/DB/volumes/uploads/ключи/Push не менялись, SSE не включался, deployment не выполнялся. Общий экспертный ориентир около89%, не математический процент приёмки. Полные результаты — RESULTS.md.

## Повторение

PowerShell, JAVA_HOME на Java21. Сначала существующие frontend lint/build/Node проверки из AGENTS.md; собранный dist нужен opt-in browser тестам.

```powershell
$env:JAVA_HOME = 'C:/Program Files/Java/jdk-21'
Set-Location C:/pwa/pwa-messenger/backend
.\mvnw.cmd -B -ntp '-Dtest=RequestErrorContractTest,AccountHttpRegressionTest,AuthenticatedChatTest' '-DargLine=-Xmx256m -Djava.awt.headless=true' test
.\mvnw.cmd -B -ntp '-Dpenx.browser.test=true' '-DargLine=-Xmx256m -Djava.awt.headless=true' test
Set-Location C:/pwa/pwa-messenger
.\scripts\Test-Postgres.ps1 -Image postgres:18
Set-Location C:/pwa/pwa-messenger/frontend
npx.cmd playwright test
npx.cmd playwright test --config playwright.production.config.mjs
```

PG runner требует уже доступный локальный image/Engine, сам их не устанавливает. Это не разрешение изменять working containers или применять schema в рабочей БД. Для historical RED нужен источник до исправления из checkpoint; не откатывать для этого текущее грязное рабочее дерево.

Последующее уточнение15.11.2026: PUSH_API.md добавляет request-level проверки всех5Push routes/auth и sequential subscription ownership/counts на H2; прежний пробел dedicated coverage частично закрыт. Полная матрица ошибок, PG/concurrent transfer и реальная доставка остаются открыты.

Последующее исправление15.11.2026 — PUSH_VALIDATION.md: invalid subscription/missing keys теперь400 вместо прежнего500; unconfigured subscribe остаётся серверной ошибкой. Предыдущая таблица ошибок описывает состояние до этого узкого исправления.

Dedicated PATCH public-id coverage добавлено PUBLIC_ID.md: нормализация, login/JWT/history continuity, denial/conflict/state preservation наH2/PG. Прежняя строка об отсутствии dedicated request test историческая; приложение/контракт не менялись.

Multipart follow-up MULTIPART_ERRORS.md: missing required upload part теперь400, не generic500. Другие MultipartException/oversize/wire parser failures этим не объявляются исправленными.

AUTH_MATRIX.md добавляет полный current explicit route bearer baseline:30protected×3invalid/absent states401;4public anonymous parsing400/invalid token401. Полная foreign-ID/role/business matrix по-прежнему не закрыта.
