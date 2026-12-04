# Закрепления: порядок, лимит10 и освобождение места — 14.11.2026

Сценарий10 исходного ТЗ расширен настоящим UI/API/H2 flow. Existing RealBrowserHttpTest использует UUID H2/test profile, synthetic users и loopback backend/production dist. Владелец и11собеседников имеют11сообщений; первые9закреплений подготовлены сервисом. API не подменяется.

Проверено:
- исходный API/DOM порядок:9закреплений по времени закрепления, затем2обычных диалога по свежести сообщения;
- десятое закрепление через UI: точный порядок,10UI pin markers и10API flags; сохранность после fresh list response/reload;
- попытка одиннадцатого показывает лимит, не меняет порядок/состояние и не отправляет дополнительный PUT;
- открепление первого освобождает место; обычные диалоги сохраняют порядок по message id;
- закрепление другого диалога занимает свободное место в конце pinned group; точный API/DOM порядок и10flags снова сохраняются после reload;
- ровно3успешных PUT; Java дополнительно проверяет persisted финальный порядок всех11chat IDs.

Unexpected page/console/API errors проваливают сценарий. JWT/credentials не выводятся. Child/browser/fixture закрываются в finally; удаляются только собственные синтетические чаты и пользователи. Рабочие Docker/БД/uploads/ключи/Push не используются, SSE не включается.

Первый targeted упал из-за неверного предположения нового теста об HTML anchor: существующие строки имеют role=link. Локатор исправлен под реальную разметку без изменения приложения. Повтор1passed/0failures/errors, BUILD SUCCESS. Read-only ревью без блокеров; финальный полный backend85tests/83passed/2expected skips,0failures/errors, BUILD SUCCESS.45Node/lint/build, node --check pins.mjs и Compose config --quiet прошли. Dev/prod browser suites и PostgreSQL не повторялись: исходники приложения/SQL не менялись; прежние результаты не являются свежими прогонами.

Ограничения: desktop Chrome,9pins seeded service-side; UI guard не доказывает прямой серверный отказ одиннадцатого PUT. Не проверены concurrent pins, несколько вкладок, одинаковые pinnedAt и порядок при новых сообщениях. Не измерены latency/новое ускорение; приложение/дизайн/SQL/зависимости не менялись.
