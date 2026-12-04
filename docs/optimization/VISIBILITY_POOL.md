# Общие observers видимости — 14.11.2026

Frontend-only блок поверх PREVIEW_FLIGHTS.md. Backend/API/SQL, дизайн, CSS, размеры и существующие функции не изменялись; Docker/пользовательские БД/uploads/ключи/Push/SSE не затрагивались. Изменены ProtectedImage/DeferredMedia и новый visibilityPool; зависимости не добавлялись.

## Подтверждённая причина

ProtectedImage создавал отдельный IntersectionObserver на каждый аватар. DeferredMedia создавал один observer загрузки и ещё один для освобождения изображений вне экрана. На100синтетических аватарах browser RED показал100активных observers одного root/margin. Без IntersectionObserver DeferredMedia выбрасывал TypeError и обрушивал чат; fallback был только у аватаров.

Теперь один native observer обслуживает подписки одинакового root/rootMargin с прежним threshold0. Сохранены150px для загрузки и1000px для освобождения image lease; one-shot медиа прекращает подписку после первого появления. Отсутствие IO включает прежний по смыслу eager avatar/attachment fallback, без нового scroll listener или полифила. Вложения продолжают использовать прежние canAutoLoad limits и явную загрузку остальных файлов.

## Lifetime и поздние события

У каждого target независимые подписки; удаление одной не снимает другую. Последняя подписка удаляет target, последний target disconnect-ит observer, последний margin удаляет root из registry. Constructor/observe failure не оставляют пустого root или poisoned target; ошибки повторно бросаются, не маскируются.

Новая подписка на уже наблюдаемый target получает последнее состояние в cancellable microtask. Native batch заранее привязывается к identity target record, поэтому замена подписки внутри callback не получает старые записи. При последнем unsubscribe target вызывается takeRecords: записи удаляемого элемента отбрасываются, остальные доставляются microtask только всё ещё тем же record. Это не теряет события других targets. Поздние события/microtasks закрытого pool игнорируются. Timestamp-фильтр не используется, чтобы не смешивать native timestamps с управляемыми тестовыми часами.

Семантика общей подписки и очищаемой очереди takeRecords сверена с [рабочим черновиком W3C Intersection Observer](https://w3c.github.io/IntersectionObserver/#dom-intersectionobserver-takerecords), версия09.11.2026; это evolving draft. Приложение использует только root/rootMargin/threshold0: новые параметры требуют расширения ключа pool.

## Проверки и пределы

Два browser теста сначала падали: отсутствовал image после TypeError без IO; max observers одного root/margin был100 вместо1. После изменения оба проходят: image в чате/материалах доступен без IO и без pageerror;100targets обслуживаются одним native observer одного root/margin. Это уменьшение количества observer instances100→1, не уменьшение числа DOM targets/подписок или измеренный выигрыш CPU/heap.

Восемь Node tests проверяют100targets/root/margin, independent subscribers и routing entries, cached/cancelled callback, late disconnected pool, no-IO fallback, constructor/observe rollback, queued old record при replacement без потери другого target и reentrant replacement внутри batch. Последние три сценария были RED до исправления. Независимое read-only review финального кода подтвердило отсутствие блокеров; сервисы reviewer не запускал.

Нет общего active media/decoded pixels/Query RAM cap. В отсутствие IO используется eager fallback: на длинной истории это может загрузить больше медиа, чем обычное viewport поведение; работоспособность восстановлена, экономия памяти в этом режиме не заявляется. Target records остаются пропорциональны mounted elements; скрытый App Shell может сохранять подписки существующих mounted roots. Mount/unmount и render cost отдельно не измерялись. Физические устройства/PWA/Push не подтверждены.

Итоговые проверки:45Node,lint/build;70dev Playwright и63production passed/7expected dev-only source-inspection skips. Backend79tests:77passed/2expected skips (PG-only/opt-in load),0failures/errors,BUILD SUCCESS; настоящие HTTP/JWT/chats/media catalog/lost-response/offline/reconnect также прошли с новой dist. Entry index-C5fKdjSk.js373.55kB/gzip111.19kB против прежних372.36/110.72kB — стоимость общего helper; ускорение загрузки страницы не измерялось. PostgreSQL не повторялся: backend/SQL не менялись, предыдущие28passed остаются историческим результатом. Docker не использовался. Логи backend/target/visibility-{node,dev,production,backend}.log. Контрольная ветка codex/optimization-visibility-pool поверх codex/optimization-preview-flights, main/staging сохраняются. Экспертный прогресс оставлен78%±5п.п.; количество тестов/observers не равно закрытым этапам ТЗ.
