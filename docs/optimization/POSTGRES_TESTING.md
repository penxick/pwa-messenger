# Изолированный PostgreSQL — 31.10.2026

Подготовлен scripts/Test-Postgres.ps1. Сценарий использует только уже имеющийся образ postgres:18.6, отдельный случайно названный контейнер, tmpfs для данных, случайный порт на 127.0.0.1 и синтетические credentials. URL рабочей БД не принимается. Существующие контейнеры/тома/Compose не изменяются. После тестов удаляется только созданный контейнер.

Требования: доступный Docker Engine, локальный образ, Java 21 в JAVA_HOME. Запуск из PowerShell: ./scripts/Test-Postgres.ps1. Сценарий не запускает Docker Desktop и не скачивает образ автоматически.

Запускаются ChatRegressionTest и MessengerApplicationTests с переопределением H2 datasource на временный PostgreSQL. Профиль test сохраняет синтетические ключи, отключённый Flyway и create-drop: это проверка ORM/SQL на одноразовой базе, НЕ проверка миграций или восстановления production. При ручном запуске убедиться в отчёте Hibernate, что JDBC URL указывает PostgreSQL и database version соответствует стенду. Полная PostgreSQL/конкурентная регрессия и EXPLAIN ещё впереди.

В текущей сессии PostgreSQL-прогон НЕ выполнен: postgres/initdb/pg_ctl/psql не обнаружены в PATH, стандартный каталог PostgreSQL не обнаружен, Docker API недоступен (нет pipe dockerDesktopLinuxEngine). Проверен только синтаксис PowerShell. Рабочая БД не пересобиралась. Не трактовать этот сценарий как подтверждение совместимости с PostgreSQL.
