# Длительная работа с аватарами — 14.11.2026

Цель: убрать отдельное удержание Base64 аватаров в Query и использовать существующий общий Blob-пул с idle-бюджетом32MiB. Все видимые потребители остаются доступны; общий лимит active RAM этим не обещается.

Решение: ProtectedImage сохраняет viewport observer и прежний img/layout. Только рядом с viewport монтируется AvatarImage, который использует useProtectedFile с проверенным avatar loader. Вне viewport AvatarImage размонтируется и освобождает lease; маленькие ресурсы остаются в общем bounded idle pool. Legacy dataURL и обычные img URL не меняются. Account switch отзывает все Blob URL прежним механизмом session clear.

Контракт API: отдельный downloadProtectedAvatar принимает только прежний строгий avatar URL; downloadProtectedFile остаётся file-only. Общий hook получает необязательный четвёртый loader, существующие вызовы совместимы. Оригинальные backend/API ответы не меняются.

Владельцы: root — ProtectedImage, browser avatar regressions, blobPool tests/профилирование, документы и интеграция; avatar_blob_api — api.js/mediaPolicy/useProtectedFile и Node checks; controls_failure_checks — только chat-controls.spec.mjs (ошибки удаления, duplicate click, pin limit).

- [x] Воспроизвести удержание просмотров/ссылок на прежней схеме и проверить bounded idle pool.
- [x] Реализовать AvatarImage/loader, JWT/session guards и shared lifetime.
- [x] Проверить viewport desktop/mobile, no-IO fallback, cache reuse/eviction, несколько потребителей и session logout.
- [x] Проверить отказы/повторные действия controls, исправить подтверждённые дефекты.
- [x] Независимое ревью; Node/lint/build, dev/production browser и настоящий browser/API; зафиксировать измерения и ограничения.

Данные: только синтетические fixtures. Рабочие Docker, БД, uploads, ключи и Web Push не меняются. Не устанавливать инструменты/зависимости. Процент сообщать после всего блока.
