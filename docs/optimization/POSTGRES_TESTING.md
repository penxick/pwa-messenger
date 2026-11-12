# Изолированный PostgreSQL — 31.10.2026

Подготовлен scripts/Test-Postgres.ps1. Сценарий использует только уже имеющийся образ postgres:18.6, отдельный случайно названный контейнер, tmpfs для данных, случайный порт на 127.0.0.1 и синтетические credentials. URL рабочей БД не принимается. Существующие контейнеры/тома/Compose не изменяются. После тестов удаляется только созданный контейнер.

Требования: доступный Docker Engine, локальный образ, Java 21 в JAVA_HOME. Запуск из PowerShell: ./scripts/Test-Postgres.ps1. Сценарий не запускает Docker Desktop и не скачивает образ автоматически.

Запускаются ChatRegressionTest и MessengerApplicationTests с переопределением H2 datasource на временный PostgreSQL. Профиль test сохраняет синтетические ключи, отключённый Flyway и create-drop: это проверка ORM/SQL на одноразовой базе, НЕ проверка миграций или восстановления production. При ручном запуске убедиться в отчёте Hibernate, что JDBC URL указывает PostgreSQL и database version соответствует стенду. Полная PostgreSQL/конкурентная регрессия и EXPLAIN ещё впереди.

В текущей сессии PostgreSQL-прогон НЕ выполнен: postgres/initdb/pg_ctl/psql не обнаружены в PATH, стандартный каталог PostgreSQL не обнаружен, Docker API недоступен (нет pipe dockerDesktopLinuxEngine). Проверен только синтаксис PowerShell. Рабочая БД не пересобиралась. Не трактовать этот сценарий как подтверждение совместимости с PostgreSQL.

## Выполненный прогон — 31.10.2026

После включения Engine выполнен ./scripts/Test-Postgres.ps1 -Image postgres:18 на имеющемся локальном образе. Hibernate подтвердил PgConnection и PostgreSQL 18.6. ChatRegressionTest: 6 тестов; MessengerApplicationTests: 1; всего 7, 0 failures/errors/skips, BUILD SUCCESS. История 120 сообщений: 3 SQL; список 12 чатов: 5 SQL. Контейнер удалён finally; проверка docker ps -a по метке penx.disposable-test=true пуста. Рабочая БД и контейнеры не пересобирались. Это первая SQL/ORM-регрессия на чистой временной схеме; миграции, backup/restore, EXPLAIN и конкурентность пока не подтверждены.

## Текущая схема стенда — 12.11.2026

Runner теперь выполняет ChatRegressionTest, ChatConcurrencyTest, HistoryPlanTest, AuthenticatedChatTest и MessengerApplicationTests. Для сохранения синтетической схемы до pg_dump только в runner используется ddl-auto=create; обычный test-профиль остаётся create-drop. Все URL и credentials задаются для собственного случайного контейнера, рабочие тома не подключаются.

После JVM создаётся связанная fixture: два пользователя, чат, участники и 100 сообщений. Dump/restore сравнивает count/checksum всех public-таблиц, проверяет связи 100 сообщений и следующую identity после восстановления. Отдельная fixture проверяет 1000 строк. Пустые таблицы также сравниваются, но не заменяют проверку связанной переписки. Файлы/ключи/роли рабочего сервера не копируются. Готовность контейнера проверяется через TCP, чтобы не принять промежуточный сокет инициализации за готовый сервер.
