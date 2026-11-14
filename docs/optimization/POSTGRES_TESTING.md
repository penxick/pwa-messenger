# Изолированный PostgreSQL — 31.10.2026

## Актуальная in-flight preview регрессия — 14.11.2026

После PreviewFlights:28tests passed/0failures/errors/skips на одноразовом PostgreSQL18.6, включая новый HTTP ACL при активной обработке. Restore1000probe/8tables/100linkedmessages/identity/index/idempotency прошли. Temporary container удалён;3рабочих ID/StartedAt/running точно совпадают со снимком до runner. Лог backend/target/preview-flights-pg.log, детали PREVIEW_FLIGHTS.md. Рабочие БД/volumes не изменялись.

## Актуальная crypto-provider регрессия — 14.11.2026

После lazy local BC provider reuse: runner PostgreSQL18.6,27passed/0failures/errors/skips,BUILD SUCCESS. Restore1000probe,8таблиц,100связанных сообщений/identity, additive index/idempotency/repeat/restore прошли. Временный контейнер удалён; ID/StartedAt/running всех3рабочих контейнеров совпали до/после. Рабочие volumes/БД/сервисы не менялись. Лог backend/target/media-postgres.log; полный отчёт MEDIA_LOAD.md. Это синтетическая ORM/HTTP/crypto регрессия, не production-нагрузка или real Push.

Подготовлен scripts/Test-Postgres.ps1. Сценарий использует только уже имеющийся образ postgres:18.6, отдельный случайно названный контейнер, tmpfs для данных, случайный порт на 127.0.0.1 и синтетические credentials. URL рабочей БД не принимается. Существующие контейнеры/тома/Compose не изменяются. После тестов удаляется только созданный контейнер.

Требования: доступный Docker Engine, локальный образ, Java 21 в JAVA_HOME. Запуск из PowerShell: ./scripts/Test-Postgres.ps1. Сценарий не запускает Docker Desktop и не скачивает образ автоматически.

Запускаются ChatRegressionTest и MessengerApplicationTests с переопределением H2 datasource на временный PostgreSQL. Профиль test сохраняет синтетические ключи, отключённый Flyway и create-drop: это проверка ORM/SQL на одноразовой базе, НЕ проверка миграций или восстановления production. При ручном запуске убедиться в отчёте Hibernate, что JDBC URL указывает PostgreSQL и database version соответствует стенду. Полная PostgreSQL/конкурентная регрессия и EXPLAIN ещё впереди.

В текущей сессии PostgreSQL-прогон НЕ выполнен: postgres/initdb/pg_ctl/psql не обнаружены в PATH, стандартный каталог PostgreSQL не обнаружен, Docker API недоступен (нет pipe dockerDesktopLinuxEngine). Проверен только синтаксис PowerShell. Рабочая БД не пересобиралась. Не трактовать этот сценарий как подтверждение совместимости с PostgreSQL.

## Выполненный прогон — 31.10.2026

После включения Engine выполнен ./scripts/Test-Postgres.ps1 -Image postgres:18 на имеющемся локальном образе. Hibernate подтвердил PgConnection и PostgreSQL 18.6. ChatRegressionTest: 6 тестов; MessengerApplicationTests: 1; всего 7, 0 failures/errors/skips, BUILD SUCCESS. История 120 сообщений: 3 SQL; список 12 чатов: 5 SQL. Контейнер удалён finally; проверка docker ps -a по метке penx.disposable-test=true пуста. Рабочая БД и контейнеры не пересобирались. Это первая SQL/ORM-регрессия на чистой временной схеме; миграции, backup/restore, EXPLAIN и конкурентность пока не подтверждены.

## Текущая схема стенда — 12.11.2026

Runner теперь выполняет ChatRegressionTest, ChatConcurrencyTest, HistoryPlanTest, AuthenticatedChatTest и MessengerApplicationTests. Для сохранения синтетической схемы до pg_dump только в runner используется ddl-auto=create; обычный test-профиль остаётся create-drop. Все URL и credentials задаются для собственного случайного контейнера, рабочие тома не подключаются.

После JVM создаётся связанная fixture: два пользователя, чат, участники и 100 сообщений. Dump/restore сравнивает count/checksum всех public-таблиц, проверяет связи 100 сообщений и следующую identity после восстановления. Отдельная fixture проверяет 1000 строк. Пустые таблицы также сравниваются, но не заменяют проверку связанной переписки. Файлы/ключи/роли рабочего сервера не копируются. Готовность контейнера проверяется через TCP, чтобы не принять промежуточный сокет инициализации за готовый сервер.

## Повторная проверка Docker и PostgreSQL — 13.11.2026

Из процесса Codex в C:/pwa/pwa-messenger подтверждены Docker Engine 29.8.1 и context desktop-linux. Ранее наблюдавшееся отсутствие pipe dockerDesktopLinuxEngine сейчас не воспроизводится; это не свидетельство неисправности Engine в текущем состоянии.

Выполнен scripts/Test-Postgres.ps1 -Image postgres:18 с Java 21 на отдельном временном PostgreSQL 18.6: 20 tests, 0 failures, 0 errors, 0 skipped, BUILD SUCCESS. Включены проверки Push recipient projection, некорректного JSON, конкурентности, JWT HTTP и EXPLAIN. Проверены повторное применение SQL идемпотентности без изменения старых сообщений, concurrent index и повторное применение, dump/restore 8 таблиц, 100 связанных сообщений и следующая identity, готовность/валидность восстановленных индексов.

После завершения список контейнеров с меткой penx.disposable-test=true пуст. Все три исходных контейнера сохранили ID и работают; StartedAt у каждого предшествует снимку перед тестом (16:44:25 UTC), перезапусков во время проверки нет. Рабочие БД, volumes и сервисы не изменялись. Это синтетический стенд, не проверка миграции рабочей БД, реальной Push-доставки или восстановления пользовательских файлов.

## Расширение lifecycle аккаунта — 14.11.2026
Runner включает AccountHttpRegressionTest с transactional fixtures и mock EmailService. PostgreSQL18.6:21tests,0failures/errors/skips,BUILD SUCCESS. Dump/restore8таблиц/100связанных сообщений/identity и проверки индексов/идемпотентности успешны. Временный контейнер удалён, рабочие ID/StartedAt не изменились. Настоящая SMTP-доставка не проверялась.

## PNG/JPEG preview и защита ресурсов — 14.11.2026

В runner добавлен AttachmentPreviewHttpTest (6 тестов) и java.awt.headless=true. Тест использует обычный test profile без фиксированной H2 datasource, поэтому runner действительно подставляет собственный PostgreSQL. PostgreSQL18.6:27tests,0failures/errors/skips,BUILD SUCCESS. Проверены metadata/обычные байты/PNG/JPEG preview, JWT/member/clear ACL, tampered GCM, unsafe/large/fallback и неисправный/wildcard MIME без исчерпания decryption slots. CPU-конкурентность и aspect — отдельные Java unit tests общего прогона; MockMvc не проверяет servlet multipart лимиты.

Fixture restore1000, additive idempotency SQL/repeat, concurrent history index/repeat, dump/restore8таблиц,100связанных сообщений/nextidentity и ready/valid indexes прошли. Измерение цены индекса в этом прогоне не повторялось: SQL не менялся. Docker29.8.1/desktop-linux подтверждён из процесса Codex; после finally список penx.disposable-test=true пуст. ID/StartedAt/running всех трёх исходных контейнеров точно совпали со снимком до прогона. Рабочие БД/тома/сервисы не изменялись. Лог: backend/target/attachment-preview-postgres.log. Это изолированный синтетический стенд, не миграция пользовательской БД, не real Push и не restore пользовательских файлов.
