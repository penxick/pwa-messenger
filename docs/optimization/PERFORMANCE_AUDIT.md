# Аудит производительности и надёжности

28.10.2026. Исходники текущего дерева + безопасные измерения локального работающего сервиса. Рефакторинг не начинался. «После» и процент ускорения пока неприменимы. Ниже явно различаются измерения, выводы по коду и гипотезы.

## Подтверждённые проблемы

| ID / приоритет | Доказательство | Последствие |
|---|---|---|
| A01 P1 | App.jsx: PersistentSections всегда монтирует SettingsPage; SettingsPage не принимает isActive, загружает profile/list и на ПК создаёт embedded ChatPage; ChatPage проверяет видимость документа, а не родителя при polling | Скрытая история опрашивается и скачивает вложения. На маршруте чата возможны два ChatPage; собственный профиль и список запрашиваются повторно |
| A02 P1 | ChatService.getUserChats/toUserChatResponse: latest message в filter и повторно в DTO, members и count unread отдельно для каждого чата | Явные вызовы растут как 2 + C + 3V, где C memberships, V видимых чатов; при C=V это 2+4C плюс lazy SQL. Это модель вызовов, не измеренный SQL count |
| A03 P1 | ChatService.getChatMessages/toMessageResponse, MessageRepository | Полная история каждые 5 с; отдельный attachment query на каждое сообщение, включая текстовое; удалённые для пользователя записи фильтруются после построения DTO |
| A04 P1 | User.avatarUrl TEXT, ProfilePage.readAsDataURL, ChatService.toUserResponse | Аватары включены в chat/profile/search JSON. В БД измерены строки до 3 225 979 байт; диск-кеш урезает avatar, но сетевой ответ не урезан |
| A05 P1 | ChatPage.AttachmentView и ContactInfoPanel.FilePreview → downloadProtectedFile → response.blob | Полные файлы всех смонтированных сообщений скачиваются сразу. loading=lazy у готового blob в панели не откладывает fetch. Повторное открытие панели запускает отдельные download; отмены fetch нет |
| A06 P1 | openPrivateChat/findExistingPrivateChat/createPrivateChat без общей транзакции; unique только membership | Линейный обход чатов и риск двух приватных диалогов/частичного создания при конкуренции. Гонка установлена по структуре, ещё не воспроизведена |
| A07 P0 | SettingsPage.logout удаляет только user/token; clearSessionCache не вызывается; ChatPage удерживает user в state, authFetch читает token заново | При смене аккаунта в другой вкладке UI и bearer могут относиться к разным аккаунтам. Серверные проверки сохраняются, но старые данные остаются на экране/диске. Push subscription не снимается при logout |
| A08 P0 | uploadAttachment сохраняет файл, message, attachment отдельными операциями | Сбой способен оставить сообщение без вложения/файл без записи. У send нет idempotency key: потерянный ответ и повторная отправка могут дать дубль |
| A09 P2 | ChatsPage presence: Promise.all по каждому id каждые 15 с; зависимость [chats]; setInterval без busy guard | N запросов за проход, перезапуск при изменении списка, возможное перекрытие медленных проходов. Presence Map не очищает старые id |
| A10 P2 | cacheChats вызывается дважды при изменившемся snapshot; JSON.stringify всей истории/списка; localStorage синхронен | Работа main thread растёт с данными, storage churn. Нет реактивной инвалидизации после send/profile/mute из другой панели |
| A11 P2 | App routes и SettingsPage.selectedChatId независимы | При переходе в настройки активная маршрутная переписка не сохраняется в общем shell. В нескольких страницах theme зафиксирована useState initializer и не подписана на изменения |
| A12 P2 | sw.js только push/click; manifest отсутствует; Nginx без специальных asset cache/gzip правил | Offline shell не обеспечен исходниками; оптимизация HTTP cache требует отдельного измерения и безопасной политики приватных данных |
| A13 P2 | PushNotificationService.runAsync без executor, новый HTTP-клиент на подписку, много INFO | Сетевой push уже НЕ блокирует send, но common pool/нет устойчивой очереди; lookup получателей синхронен и его ошибка может вернуть ошибку после сохранённого message |
| A14 P2 | markRead read-compare-save без version/atomic greatest; pin count затем save | При нескольких вкладках возможны откат read cursor, lost update между mute/pin/read и превышение 10 pins. Требует конкурентного теста |
| A15 P0 | UserController.getUserByPublicId → toResponse включает email; GlobalExceptionHandler ловит Exception как 500 | Legacy lookup раскрывает email авторизованному другому пользователю; AccessDeniedException сервиса рискует стать 500 вместо 403. Не считать защиту отсутствующей: доступ всё равно отклоняется |
| A16 P2 | EmailVerificationService Random, нет лимита попыток/cooldown на backend; send-code/{userId} без CurrentUser.require | Отдельная задача укрепления проверки email, без вывода кодов/SMTP секретов. Отправка email синхронная, может задерживать регистрацию/resend |
| A17 P2 | ChatPage.queueMicrotask reset; send/upload callbacks без проверки поколения запроса; poll заменяет messages целиком | Смена чата во время операции и старый snapshot могут дать временно неверное состояние. Таймером это не исправлять; нужен ключ аккаунт/чат + generation/cancel |

## Что уже сделано и не требует повторного «исправления»

Новый чат открывается через один open API, без ожидания общего списка (ChatsPage: openResult). Заголовок и история загружаются независимо. Есть account-scoped кеш, initial scroll к последним сообщениям, последовательный timeout polling истории/списка с cleanup, DTO истории без sender-avatar, проверки членства и границы очищенной истории для файлов. Push gateway вызывается асинхронно. Эти механизмы сохранить и объединить, не заменять упрощёнными версиями.

## Исходные измерения

| Показатель | До | Метод / ограничения | После / улучшение |
|---|---|---|---|
| ESLint | 0 ошибок, 0 предупреждений | npm.cmd run lint, текущий frontend | Не применимо |
| Production build | Успех, 632ms отчёт Vite | npm.cmd run build, 41 модуль; не browser render | Не применимо |
| JS bundle | 321.24 kB; gzip 95.17 kB | Vite output, один entry JS | Не применимо |
| CSS | 0.57 kB; gzip 0.28 kB | Vite output | Не применимо |
| Java compile | BUILD SUCCESS, 55 файлов, release 21; Maven 15.585s | JAVA_HOME указывает JDK 21; mvnw.cmd -DskipTests compile; приложение не запускалось | Не применимо |
| GET / local | HTTP 200, TTFB 5.338ms, total 5.612ms, 471 bytes | Один curl, loopback 127.0.0.1:8088, без proxy; это HTML, НЕ готовность UI | Не применимо |
| Защищённый API без JWT | HTTP 401, 176.209ms | Один GET /api/chats/user/1 без авторизации; не latency успешного списка | Не применимо |
| CPU/RAM backend | 0.27%; 549.6 MiB | Один docker stats --no-stream, без нагрузочного теста | Не применимо |
| CPU/RAM database | 0.00%; 60.87 MiB | Тот же снимок, лимит среды 7.462 GiB | Не применимо |
| CPU/RAM frontend | 0.00%; 11.97 MiB | Nginx, не память браузера | Не применимо |
| Размеры avatar_url | 3 непустые записи; max 3 225 979 B; sum 5 445 925 B | SELECT count/max/sum octet_length, без содержимого | Не применимо |
| SQL история | Execution 0.675ms; Planning 1.217ms; shared hit 10 | SELECT id с sort created_at и подзапросом выбора самого большого чата; 58 результатов | Не применимо |
| SQL attachment | Execution 0.135ms; Planning 0.726ms; shared hit 2 | SELECT id WHERE message_id=(SELECT max(message_id)); 1 результат | Не применимо |
| SQL memberships | Execution 0.115ms; Planning 0.422ms; shared hit 2 | SELECT id для пользователя с max memberships через подзапрос; 11 результатов | Не применимо |

EXPLAIN (ANALYZE, BUFFERS) выполнен для SELECT внутри BEGIN READ ONLY с statement_timeout=5s. Это формы запросов с безопасной проекцией id, не точные SQL Hibernate и не полное время API. План включает подзапрос выбора параметра; его нельзя исключать из приведённой длительности. Все три плана используют seq scan. На таких малых таблицах это разумно и не доказывает проблему дискового I/O.

pg_stat_user_tables на момент снимка: users ~13, chats ~14, members ~28, messages ~127, attachments ~10. Это оценки live rows. Для attachments накоплено 40420 seq_scan, messages 10486, members 11362. Период накопления не определялся: это НЕ запросы в минуту. shared_preload_libraries пуст, pg_stat_statements не использовался.

Реальные индексы: PK всех таблиц, unique users(email/public_id), members(chat_id,user_id), attachments(stored_name), push(endpoint), push(user_id), Flyway history. Нет индексов messages(chat_id,id), attachments(message_id), members(user_id,...). Добавление кандидатов обсуждать после теста на реалистичном объёме и проверки backup/rollback; сами по себе миллисекундные SELECT не оправдывают обещание заметного ускорения.

## Модель polling (не сетевое измерение)

При пренебрежимо малой длительности ответа и видимой вкладке: список примерно 10 GET/мин; история 12 GET/мин; heartbeat 3 POST/мин; presence 4 GET/мин на собеседника. Реальный цикл истории равен 5с + время запроса, списка — 6с + время запроса.

Мобильный список с N собеседниками: около 13+4N запросов/мин. Desktop список со скрытым embedded чатом: около 29+4N. Desktop маршрутная переписка плюс скрытая: около 35/мин до read/upload/profile запросов. Это стационарные ориентиры без стартовых запросов и перезапусков presence; быстрые изменения списка увеличивают частоту. При равномерном приходе сообщения ожидание следующего poll около 2.5с в среднем/до 5с при быстром сервере; это модель, не измерение доставки.

## Неизмеренное и следующий протокол

Не измерены: готовность UI при первом/повторном запуске, authenticated API latency, открытие старого/нового чата, send acknowledgement и доставка B, профиль, переключение настроек, реальный req/min, React commits/heap, нагрузочный SQL count. Не выполнялись операции с пользовательскими данными, браузерный login, push test, запись микрофона, тесты устройств и public tunnel.

Для каждого сценария получить исходный baseline ДО правок на отдельном стенде: одинаковые fixtures (10/100 чатов, 100/10000 сообщений, mixed attachments), отдельные A/B browser contexts; production build, cold/warm cache; сеть loopback и фиксированный профиль задержки/полосы. Не менее 30 повторов, p50/p95, 5 минут steady state для req/min и CPU/RAM. Browser Performance marks от клика до paint, Network без секретов, React profiler, backend request timer и SQL counter. Сохранять параметры стенда и сырые обезличенные результаты. После изменений повторить те же условия; delta=(до-после)/до. Текущие числа не заменяют этот baseline.

## Проверки и ограничения

Frontend lint/build, Java 21 compile и Compose config прошли. Maven сначала был заблокирован правами на пользовательский кеш; повтор с разрешённым доступом завершился BUILD SUCCESS. Есть только SpringBootTest contextLoads, без изолированного test profile; он не запускался. Его нельзя запускать на рабочей БД с ddl-auto:update и production секретами. Frontend test script и интеграционные тесты API не обнаружены. Никакая интерактивная регрессия из FEATURE_INVENTORY пока не помечается успешной. Полные логи с потенциальными данными пользователей не выгружались.
