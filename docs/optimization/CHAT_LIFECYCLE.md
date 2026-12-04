# Сквозная приёмка диалога — 14.11.2026

Этот блок закрывает конкретные пробелы original TZ этапов7/10 вместо дополнительных micro-optimizations. Код приложения, Docker, PostgreSQL, пользовательские данные/ключи, дизайн и Web Push не менялись. Новых зависимостей нет; SSE не включался.

## Стенд и доказательства

Новый метод RealBrowserHttpTest запускается только penx.browser.test=true. Существующий Spring test profile принудительно использует UUID H2, случайный loopback port и synthetic uploads/keys. Новый Node script chat-lifecycle.mjs использует production dist, настоящий API proxy и существующий Chrome/@playwright/test. API mocks отсутствуют. Два JWT account созданы repository fixture, поэтому регистрация/вход/SMTP этим не проверяются. A — desktop1440, B — mobile viewport390; ещё одна вкладка A использует тот же context/session.

Мутации выполняются UI; реальные GET проверяют server state. После завершения Java repositories проверяют отсутствие исходного chat id, наличие нового id и ровно одно новое сообщение с ожидаемым синтетическим текстом. До этого marker успеха сам по себе не считается достаточным. finally закрывает browser/proxy, останавливает незавершённый child и удаляет только fixture-пару; рабочие сервисы не используются.

## Проверенные переходы

1. A ищет B по Public ID и открывает пустой диалог. B reload-ит список; свежий фактический HTTP response не содержит этот id, UI тоже пустой. Это исключает ложный успех от старого локального списка.
2. Первое сообщение появляется в списке B с preview и unread1. Фиолетовый badge сменяется серым после mute и сохраняется после reload; server membership также muted.
3. B открывает сообщение, server unread становится0; после возврата в видимый список badge исчезает. A получает read receipt. Не требуется удалять скрытый мобильный DOM до его следующего refresh — это было ошибкой ранней версии теста.
4. A pin/mute сохраняются после reload в UI и API. Вторая уже открытая вкладка A после focus/poll видит pin и состояние mute. В ней выполняются unpin/unmute; после reload проверяются и API, и кнопки UI/отсутствие pin.
5. Удаление только у A скрывает диалог у A, но B продолжает видеть исходное сообщение. Ответ B возвращает чат A; A видит новый текст, исходный удалённый текст не возвращается.
6. Удаление у обоих скрывает сообщения B и удаляет chat row из обоих списков; после возврата B в список ссылка отсутствует.
7. A через поиск создаёт новый пустой диалог с другим id. Свежий список B снова не содержит пустой id. Новое первое сообщение появляется у B; старый текст не возвращается. Java подтверждает новый chat/message и удаление исходного chat.

Неожиданные pageerror/console/API≥400 проваливают сценарий. Разрешены только403/404 удалённого chat header/history/read после намеренного everyone-delete, с точной границей id. Failure trace содержит лишь method/path/status синтетических запросов, без JWT/headers/response bodies. Ожидание POST и click объединено Promise.all: ошибка локатора не маскируется поздним timeout.

## Результат и пределы

Targeted прогон прошёл1/1, BUILD SUCCESS, marker initial1/recreated2; Java persistence assertions успешны. Наблюдения этого запуска: search-input→empty UI1409.5ms, send-action→recipient-list6162.5ms. Это по одному наблюдению с настоящим polling/focus/UI, не p50/p95, не before/after и не ускорение. Первая метрика включает поиск/debounce; вторая — ожидание recipient polling. Историческое название поля openMs не означает click-only latency.

Проверяется обычная reconciliation pin/mute при focus/poll второй вкладки, не мгновенная cross-tab доставка. Нет конкурентных simultaneous mutations, pin-limit/order10 на UI, физического телефона/PWA/Push, SMTP, PostgreSQL в этом browser-классе или доказательства полного сохранения всех функций. Последовательные delete/resume не заменяют delete/send race под нагрузкой.

Полный прогон80backend tests:78passed/2expected skips (PG-only/opt-in load),0failures/errors,BUILD SUCCESS;45Node,lint/build успешны. В полном прогоне marker initial1/recreated2, search→open988.7ms/delivery6099.0ms — дополнительные единичные наблюдения, не статистическая серия. Старые real API/media/lost-response/offline/reconnect прошли вместе с новым lifecycle. Независимое финальное read-only ревью без блокеров. Frontend app/dev/prod specs не менялись: прежние70dev/63production+7expected skips не выдаются за повторённый сейчас прогон. PostgreSQL не повторялся, server/SQL без изменений; прежние28passed остаются предыдущим результатом. Код приложения и рабочие Docker/БД/данные не изменены. Контрольная ветка codex/acceptance-chat-lifecycle поверх codex/optimization-visibility-pool, основной индекс/main сохраняются.

Процент78% был условным, его арифметика/границы пересмотрены в PROGRESS_REVIEW.md; рост числа тестов сам по себе не увеличивает процент. Локальную приёмку следует учитывать по перечисленным переходам и строкам ACCEPTANCE_MATRIX.md.
