# Статус исходного ТЗ — 14.11.2026

Текущая ориентировочная оценка Codex — **около83%** после цельных lifecycle/materials/profile/login проверок. Это субъективный ориентир, не измеренный процент приёмки; точность до единиц процентов не подтверждена. Исторические78% не были объективным счётчиком. Пересмотр методики и реальный остаток — [PROGRESS_REVIEW.md](PROGRESS_REVIEW.md). Новые результаты ниже учитываются по исходным критериям, а не числу локальных исправлений.

Это актуальная сверка, а не новый набор этапов. В исходном ТЗ 10 предметных этапов и раздел 11 о порядке выполнения. Полная приёмка всех разделов ещё не завершена; подтверждённые локальные критерии и внешние проверки учитываются отдельно. Контрольные Git-точки не равны этапам ТЗ.

| № | Этап ТЗ | Сделано | Остаток до закрытия |
|---|---|---|---|
| 1 | Изучение проекта | Карта архитектуры и инвентаризация функций | Поддерживать документы по мере изменений |
| 2 | Диагностика | N+1, Base64, дубли polling; SQL fixtures; настоящий двухклиентный HTTP-тест с JWT и 30 замерами | Сопоставимый исходный baseline и браузерная доставка/paint |
| 3 | Frontend | App Shell, Query, сессии, пагинация, отмена загрузок, presence batch, shared visibility observers и no-IO attachment fallback, общий бюджет восстановимого дискового кеша, освобождение one-shot history pages и пустая delta без обхода истории | Сквозная приёмка навигации/данных, профилирование на репрезентативной истории, мобильные устройства |
| 4 | Backend | Batch, транзакции, конкурентные open/send/read/pin; upload lock после шифрования; идемпотентная текстовая отправка; ограниченные PNG/JPEG preview; lazy local crypto provider reuse с измеренным снижением HTTP/CPU | Репрезентативная длительная нагрузка/CPU/RAM и полный реестр API/ошибок; дополнительные технологии только при обосновании |
| 5 | PostgreSQL | PostgreSQL 18.6, конкурентность, EXPLAIN захваченного ORM SQL, dump/restore связанной переписки; отдельный проверенный SQL индекса и30пар read/write/WAL измерений | Завершить проверку существенных SQL-планов и подготовку безопасного применения/отката обоснованных изменений; рабочее применение отдельно |
| 6 | Сообщения и вложения | Отдельный pollCursor без пропусков; cursor/delta; opt-in миниатюры аватаров и вложений PNG/JPEG; in-flight sharing одинаковых preview без постоянного кеша; оригиналы вложений по явному действию с decode/retry; аватары по видимости desktop/mobile и общий32MiB idle Blob-пул, lazy/cancel, scroll, отмена queued loads и защита от отозванных URL; оценка SSE | Остальные форматы/видео, достаточность памяти/CPU под репрезентативной нагрузкой, реальные большие файлы/устройства; SSE-пилот только отдельно |
| 7 | Сохранение функций | Инвентаризация, account lifecycle H2/PG, UI pin/mute/delete/search; real A/B empty/first/unread/read/control persistence/clear/resume/everyone-delete/recreate lifecycle | Подтвердить весь перечень функций, а не только затронутые сценарии |
| 8 | Безопасность и надёжность | Изоляция сессий, отмена, JWT ACL вложений, публичный email, Push logout при 503 и фактический статус подписки; Query purge при head/older403/404/clear, безопасный disk seed без resetState payload и защита older commit после logout | Реальные HTTP offline/reconnect/lost-body retry подтверждены на H2/Chrome; расширенные device-сценарии, реальная Push-доставка/logout/relogin, расширенная конкурентность |
| 9 | Измерения результатов | SQL counts, настоящий HTTP; 30 пар browser baseline/current: chat/settings, JSON, requests, JS heap; размер bundle; PNG/JPEG preview bytes до/после;2серии×30пар HTTP/CPU/heap/GC и8-request bursts | Полная таблица приёмки, реальные устройства/сеть и steady-state CPU/RAM; ограничения в BROWSER_COMPARISON.md и ATTACHMENT_PREVIEWS.md |
| 10 | Тестирование | H2: 84 успешных тестов с opt-in real browser,3skip (PG-only/отдельные opt-in load/list measurement); 45 Node, 70 dev browser, lint/build; синтетический MediaRecorder/play/pause/seek, темы/фон; PostgreSQL 18.6: 29 тестов без ошибок/пропусков | Все 25 сценариев, реальные устройства и Web Push; production browser63passed/7source-inspection skips; real API browser: два JWT context, lost-body retry/real offline/reconnect, сообщения/read/шифрованный PNG preview320→original1600 и четыре категории материалов с пагинацией/clear isolation passed |

## Порядок оставшейся работы

1. Закрыть цельные UI/API сценарии исходной приёмки и полный реестр функций; затем репрезентативные ресурсы/нагрузку, а не добавлять локальные улучшения без подтверждённой проблемы.
2. Завершить backend и проверки PostgreSQL на отдельном стенде без пользовательских данных.
3. Учитывать уже выполненную оценку SSE/WebSocket в SSE_EVALUATION.md; пилот только при отдельном решении, отсутствие SSE не блокирует обязательную функциональность.
4. Закрыть безопасность, PWA/Web Push и все 25 сценариев.
5. Выполнить сравнительные измерения, итоговый отчёт и подготовить проверяемый пакет изменений.

Это пять рабочих блоков остатка, перекрывающих девять незакрытых разделов ТЗ, а не пять новых требований. Деплой в работающий Docker — только после отдельного подтверждения. Полностью закрытый блок должен иметь результат проверок; число тестов не является числом подтверждённых сценариев ТЗ.

Актуальная проверенная область всех25сценариев и её ограничения — [ACCEPTANCE_MATRIX.md](ACCEPTANCE_MATRIX.md). Последний крупный блок — [ATTACHMENT_PREVIEWS.md](ATTACHMENT_PREVIEWS.md), затем исправлено удержание отозванных данных — [QUERY_REVOCATION.md](QUERY_REVOCATION.md). Последние измеренные блоки — [MEDIA_LOAD.md](MEDIA_LOAD.md) и [PREVIEW_FLIGHTS.md](PREVIEW_FLIGHTS.md). Новый frontend блок — [VISIBILITY_POOL.md](VISIBILITY_POOL.md). Цельная новая приёмка — [CHAT_LIFECYCLE.md](CHAT_LIFECYCLE.md). Условный процент не используется как точный счётчик; сообщаются закрытые критерии и доказательства.

Последняя приёмка материалов — [MATERIALS_ACCEPTANCE.md](MATERIALS_ACCEPTANCE.md): четыре категории, files/links50+1, protected bytes, PNG decode/WAV metadata, clear A и сохранность B. Общий backend81tests/79passed/2expected skips;45Node/lint/build прошли. Dev/prod suites и PG в этом тестовом блоке не повторялись.

Единая таблица всех13показателей этапа9 — [MEASUREMENT_MATRIX.md](MEASUREMENT_MATRIX.md). Свежие30пар baseline/current: history p50 608.2→248.1ms, settings441.3→55.1ms на intercepted API; raw/hash проверены. Детали [BROWSER_COMPARISON_CURRENT.md](BROWSER_COMPARISON_CURRENT.md). Полная реальная HTTP/device/steady-state приёмка измерений остаётся открытой.

Приёмка профиля — [PROFILE_ACCEPTANCE.md](PROFILE_ACCEPTANCE.md): edit/save/reload/public privacy и запрет чужих private GET/PATCH; backend82tests/80passed/2expected skips,45Node/lint/build прошли. UI входа/SMTP и устройства остаются открыты.

Настоящий вход/выход/смена аккаунта — [LOGIN_ACCEPTANCE.md](LOGIN_ACCEPTANCE.md).83backend/81passed/2expected skips,45Node/lint/build,Compose config прошли; UI регистрации/SMTP и no-reload shell logout остаются открыты.

Новый цельный блок: [REGISTRATION_ACCEPTANCE.md](REGISTRATION_ACCEPTANCE.md) — UI регистрация/неверный код/verification/первый login на real API с mock mail; [LOGIN_ACCEPTANCE.md](LOGIN_ACCEPTANCE.md) — same-document logout/switch с draft/DOM isolation.84backend/82passed/2expected skips,45Node/lint/build/Compose config прошли. Предыдущие указания UI регистрации и no-reload logout как остатка уточнены; реальная SMTP/Push/device и расширенные resend/expiry/race проверки остаются открыты.

Приёмка закреплений — [PIN_ACCEPTANCE.md](PIN_ACCEPTANCE.md):11chats, exact order, UI limit10 без лишнего PUT, slot reuse/reload/Java persisted order.85backend/83passed/2expected skips,45Node/lint/build/Compose config прошли. Приложение/SQL не менялись. Ориентировочная общая оценка около80% сохраняется: локальная проверка одного критерия не закрывает большой остаток измерений/нагрузки/устройств/Push.

Настоящие HTTP-измерения списка и отдельного server ack — [CHAT_HTTP_MEASUREMENT.md](CHAT_HTTP_MEASUREMENT.md):30пар legacy/compact, сохранённые поля/order, PG JSON530113→6739bytes; split ack11.7051ms p50/current-only. Все6PG/H2 raw reports проверены по статистике/source hash.86backend/84passed/2skip,29disposablePG без skip,45Node/lint/build/Compose прошли. Временный контейнер удалён,3рабочих ID/StartedAt/running сохранены. Ориентировочная оценка теперь около82% после цельной приёмки и заполнения части HTTP-измерений; это субъективный ориентир, не математический счётчик и не закрытие всей таблицы этапа9.

Настоящий browser cold/warm список — [BROWSER_LIST_MEASUREMENT.md](BROWSER_LIST_MEASUREMENT.md):30пар current HTTP/H2, verified disk cache,12rows/order, new document; ready p50/p95 145.4/159.7ms cold и53.1/60.9ms warm,26/30warm до API responseEnd. Это current-mode наблюдение, не историческое улучшение/physical paint. Dedicated1passed; полный87backend/84passed/3expected skips,45Node/lint/build/Compose прошли. Общий экспертный ориентир около83% за заполненную часть браузерных измерений; historical baseline/доставка→paint/minute traffic/steady-state/устройства/Push остаются.
