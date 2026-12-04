# Одновременные preview одного вложения — 14.11.2026

Локальная оптимизация поверх MEDIA_LOAD.md. Постоянного кеша, производных файлов, схемы, зависимостей или новых настроек нет. Рабочие Docker/БД/данные/ключи и Web Push не менялись; SSE не включался. Прогресс остаётся78%±5п.п.: это улучшение уже реализованной области медиа, не закрытие всего этапа.

## Контракт

ChatController по-прежнему отдельно выполняет JWT/member/cleared-history ACL каждого запроса. Затем ChatService читает metadata и проверяет конкретный MIME; только после этого eligible preview обращается к общему flight по storedName/MIME/size. В приложении uploads immutable и storedName уникален; менять этот контракт без версии ключа нельзя. Прав доступа в flight нет и они не кешируются.

Первый запрос вычисляет результат существующим AttachmentPreview.create: CPU2, input≤8MiB+1, output≤512KiB,320px, safe/aspect fallback. Перекрывающиеся запросы того же ключа могут использовать этот результат. Глобально ждут не более8followers, каждый get ограничен250ms; исчерпание бюджета, timeout и interrupt используют прежний original fallback (interrupt flag восстановлен). RuntimeException/Error владельца передаётся ожидающим; ошибка GCM не превращается в успех. Владелец удаляет flight в finally при success/null/failure. После завершения последующий запрос вычисляется заново, это не TTL/cache.

Обычный URL оригинала не изменён. Разные ключи не объединяются. ByteArrayResource читает общий результат без изменения массива; новые результаты в памяти живут только у текущих обработчиков. Общего RAM cap для всех активных ответов/оригиналов нет.

## Проверки

RED воспроизвёл повторное открытие source вторым запросом. GREEN проверяет fan-out исключения без повторного source и очистку для retry; отдельные coordinator tests — общий успешный результат, отсутствие кеша success/null, разделение storedName/MIME/size, лимит followers, timeout без отмены owner, interrupt flag/возврат разрешения. Используются latch и наблюдение состояния потока с ограниченным deadline, без sleep/reflection. Существующие CPU/read/output/close/aspect tests сохранены.

HTTP regression дополнительно держит owner flight открытым и проверяет401, outsider403 и cleared-member403: запрещённые запросы не получают выполняющееся представление. Это MockMvc ACL + direct synthetic owner, не измерение конкурентной настоящей HTTP ACL-гонки. MediaHttpLoadTest отдельно проверяет настоящий loopback HTTP/JWT/decryption/preview.

## Измерения

Две новые серии MEDIA_FLIGHTS_RUN1/2.json используют тот же MediaHttpLoadTest, Java21/Xmx256m,3warmup/30alternating pairs и4×8same-file preview bursts, что и предыдущие MEDIA_HTTP_AFTER1/2.json. Сравнение четырёх burst waves каждого формата:

| Формат | Предыдущие32GET | Новые32GET (обе серии) | Bytes раньше | Bytes теперь | Снижение |
|---|---|---|---:|---:|---:|
| PNG | 8preview/24original | 32preview/0original/0capacity503 | 40 764 488 | 7 370 336 | 81.9% |
| JPEG | 8preview/24original | 32preview/0original/0capacity503 | 8 122 728 | 1 049 280 | 87.1% |

Это объём тел конкретных fixtures, не уменьшение числа HTTP/ACL/metadata запросов (их остаётся32). Реальная экономия вычислений подтверждена unit source-count, а HTTP показывает классификацию/bytes; число owner computations в HTTP не инструментировано. Новые p50 preview PNG63–72ms/JPEG32–33ms и burst CPU записаны в raw, но ускорение latency/CPU не приписывается целиком этой правке: серии выполнены позже, host load/JIT/диск не контролировались. Межсерийная вариативность и пределы CPU/heap из MEDIA_LOAD.md сохраняются.

## Пределы

Остаётся прежнее окно ACL TOCTOU: clear/delete после успешной проверки не отзывает уже выполняющийся запрос; ожидание может расширить окно до250ms. Повторной ACL после ожидания нет, как и гарантии мгновенного отзыва уже начатой отдачи. Timeout/budget fallback всё ещё может повторно расшифровать оригинал и расходовать существующий spool budget; медленные/разные изображения не гарантируют меньший ответ. Нет постоянного кеша или глобального ограничения всех active responses. Настоящие устройства/Push/production throughput и steady-state нагрузка не подтверждены.

Независимое read-only ревью подтверждённых блокеров не нашло. Итог:79backend tests,77passed/2expected skips (PG-only/opt-in load),0failures/errors; отдельные2HTTP load runs passed. PostgreSQL28passed/0skips с dump/restore8таблиц/100linkedmessages/identity/index/idempotency; temporary container удалён,3рабочих ID/StartedAt/running неизменны. Frontend lint/build/37Node,68dev/61production+7expected source-inspection skips passed. Entry index-BOg5S3ya.js без изменений. Контрольная ветка codex/optimization-preview-flights поверх codex/optimization-media-provider, основной индекс и ветка сохранены.
