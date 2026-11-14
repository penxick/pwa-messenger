# Статус исходного ТЗ — 14.11.2026

Общий прогресс: **около 78% (±5 п.п.)**. Методика и оценки этапов — [PROGRESS.md](PROGRESS.md). Это экспертная оценка покрытия требований, не процент тестов.

Это актуальная сверка, а не новый набор этапов. В исходном ТЗ 10 предметных этапов и раздел 11 о порядке выполнения. Полностью закрыт этап 1; этапы 2–10 ещё не закрыты по всем критериям. Контрольные Git-точки не равны этапам ТЗ.

| № | Этап ТЗ | Сделано | Остаток до закрытия |
|---|---|---|---|
| 1 | Изучение проекта | Карта архитектуры и инвентаризация функций | Поддерживать документы по мере изменений |
| 2 | Диагностика | N+1, Base64, дубли polling; SQL fixtures; настоящий двухклиентный HTTP-тест с JWT и 30 замерами | Сопоставимый исходный baseline и браузерная доставка/paint |
| 3 | Frontend | App Shell, Query, сессии, пагинация, отмена загрузок, presence batch, shared visibility observers и no-IO attachment fallback, общий бюджет восстановимого дискового кеша, освобождение one-shot history pages и пустая delta без обхода истории | Межвкладочный shared polling, общий бюджет памяти, профилирование и реальные мобильные проверки |
| 4 | Backend | Batch, транзакции, конкурентные open/send/read/pin; upload lock после шифрования; идемпотентная текстовая отправка; ограниченные PNG/JPEG preview; lazy local crypto provider reuse с измеренным снижением HTTP/CPU | Расширенная нагрузка/CPU, идемпотентность вложений и персистентная очередь повторов |
| 5 | PostgreSQL | PostgreSQL 18.6, конкурентность, EXPLAIN захваченного ORM SQL, dump/restore связанной переписки; отдельный проверенный SQL индекса и30пар read/write/WAL измерений | Полный baseline миграций и production-планы (synthetic executor/WAL стоимость индекса измерена); согласованное восстановление БД и файлов |
| 6 | Сообщения и вложения | Отдельный pollCursor без пропусков; cursor/delta; opt-in миниатюры аватаров и вложений PNG/JPEG; in-flight sharing одинаковых preview без постоянного кеша; оригиналы вложений по явному действию с decode/retry; аватары по видимости desktop/mobile и общий32MiB idle Blob-пул, lazy/cancel, scroll, отмена queued loads и защита от отозванных URL; оценка SSE | Остальные форматы/видео, общий бюджет активных медиа, CPU под нагрузкой, реальные большие файлы/устройства; SSE-пилот только отдельно |
| 7 | Сохранение функций | Инвентаризация, account lifecycle H2/PG, UI pin/mute/delete/search и ошибки/повторное удаление и частичная регрессия | Подтвердить весь перечень функций, а не только затронутые сценарии |
| 8 | Безопасность и надёжность | Изоляция сессий, отмена, JWT ACL вложений, публичный email, Push logout при 503 и фактический статус подписки; Query purge при head/older403/404/clear, безопасный disk seed без resetState payload и защита older commit после logout | Реальные HTTP offline/reconnect/lost-body retry подтверждены на H2/Chrome; расширенные device-сценарии, реальная Push-доставка/logout/relogin, расширенная конкурентность |
| 9 | Измерения результатов | SQL counts, настоящий HTTP; 30 пар browser baseline/current: chat/settings, JSON, requests, JS heap; размер bundle; PNG/JPEG preview bytes до/после;2серии×30пар HTTP/CPU/heap/GC и8-request bursts | Полная таблица приёмки, реальные устройства/сеть и steady-state CPU/RAM; ограничения в BROWSER_COMPARISON.md и ATTACHMENT_PREVIEWS.md |
| 10 | Тестирование | H2: 77 успешных тестов с opt-in real browser,2skip (PG-only/отдельный opt-in load); 45 Node, 70 dev browser, lint/build; синтетический MediaRecorder/play/pause/seek, темы/фон; PostgreSQL 18.6: 28 тестов без ошибок/пропусков | Все 25 сценариев, реальные устройства и Web Push; production browser63passed/7source-inspection skips; real API browser: два JWT context, lost-body retry/real offline/reconnect, сообщения/read/шифрованный PNG preview320→original1600 и media-каталог passed |

## Порядок оставшейся работы

1. Завершить медиа и общий слой данных: bounded memory, тяжёлые ответы, presence.
2. Завершить backend и проверки PostgreSQL на отдельном стенде без пользовательских данных.
3. Оценить SSE по задержке, нагрузке и восстановлению; реализацию автоматически не включать. После оценки представить конкретное решение.
4. Закрыть безопасность, PWA/Web Push и все 25 сценариев.
5. Выполнить сравнительные измерения, итоговый отчёт и подготовить проверяемый пакет изменений.

Это пять рабочих блоков остатка, перекрывающих девять незакрытых разделов ТЗ, а не пять новых требований. Деплой в работающий Docker — только после отдельного подтверждения. Полностью закрытый блок должен иметь результат проверок; число тестов не является числом подтверждённых сценариев ТЗ.

Актуальная проверенная область всех25сценариев и её ограничения — [ACCEPTANCE_MATRIX.md](ACCEPTANCE_MATRIX.md). Последний крупный блок — [ATTACHMENT_PREVIEWS.md](ATTACHMENT_PREVIEWS.md), затем исправлено удержание отозванных данных — [QUERY_REVOCATION.md](QUERY_REVOCATION.md). Последние измеренные блоки — [MEDIA_LOAD.md](MEDIA_LOAD.md) и [PREVIEW_FLIGHTS.md](PREVIEW_FLIGHTS.md). Новый frontend блок — [VISIBILITY_POOL.md](VISIBILITY_POOL.md). Новый процент отражает расширение подтверждённых требований, не число тестов.
