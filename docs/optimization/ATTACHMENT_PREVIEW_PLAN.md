# Миниатюры вложений — 14.11.2026

Цель: сократить загрузку и декодирование PNG/JPEG в чате/материалах, сохраняя исходные файлы и доступ к оригиналу. Пользователь уже разрешил реализацию оптимизации; рабочий деплой/БД не затрагиваются.

Контракт: AttachmentResponse.previewUrl nullable, только IMAGE PNG/JPEG128KiB..8MiB; оригинальный url и constructor совместимы. GET files/name?preview=true opt-in; без параметра исходные bytes. Сначала JWT/member/clear ACL, затем authenticated decryption. Existing AvatarPreview320 безопасно сохраняет анимацию/профили/EXIF через fallback. Max input8MiB (+1 для проверки),2concurrent decode; reduced output≤512KiB. Busy/unsupported/no reduction используют прежний streaming original, не большую ByteArray fallback. Без derived files/миграций/новых библиотек.

Frontend использует shared PreviewAttachmentImage только при точном canonical previewUrl. Старый backend/metadata без previewUrl продолжают работать. Сохраняются размеры/alt/aspect; невидимая по оформлению button даёт явную keyboard/click загрузку оригинала. Пока original загружается, миниатюра остаётся; ошибки допускают retry. Общий Blob-pool и session lifecycle сохраняются.

Владельцы: backend agent — ChatController/ChatService/AttachmentResponse/new helper+HTTP test; root — shared React component, mediaPolicy/hook retry, ChatPage/ContactInfoPanel, browser/Node tests, сборка и интеграция. Тест backend сначала исполняется red, затем implementation. Независимое security/resource/visual review — следующая волна.

Проверки: default-original byte identity; thumbnail size/bytes; JWT/outsider/clear denial; tamper/full GCM; fallback; shared resource closing. UI — preview без original auto GET, explicit original/retry без потери preview, chat+materials, old metadata. Desktop/mobile screenshots при одинаковых состояниях. Затем Node/lint/build, общий Java opt-in real browsers, dev/production Playwright и отдельный PostgreSQL runner для затронутых SQL/ACL если нужно. Процент после блока; ограничения unsupported formats/server CPU/active RAM явно сохранить.

Реализация и проверки выполнены; результаты и границы — ATTACHMENT_PREVIEWS.md. Полный backend 71 passed/1 PG-only skip, PostgreSQL27 passed, Node35+2 fixture, dev61/production61, lint/build успешны. Ревью найденных MIME/decode проблем завершено после регрессионных исправлений; экстремальное соотношение сторон использует fallback. Рабочие контейнеры не менялись.
