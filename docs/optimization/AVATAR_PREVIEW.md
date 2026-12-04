# План совместимых preview аватаров — 13.11.2026

Проблема: компактные DTO уже заменяют Base64 на защищённый URL, но endpoint возвращает полные байты фотографии даже для маленьких элементов списка/заголовка.

Контракт: GET /api/users/{id}/avatar по умолчанию сохраняет оригинальные байты; preview=true разрешает производное изображение max-edge 320. compact=true DTO получает версионированный URL с этим флагом. Старый backend игнорирует неизвестный флаг и отдаёт оригинал; старые URLs без флага сохраняют прежнее поведение. Собственный редактируемый профиль и данные в БД не меняются.

Преобразование только PNG/JPEG, с чтением размеров и subsampling до выделения raster. Маленькие изображения не увеличиваются, alpha и aspect сохраняются. GIF/WebP/SVG, APNG, JPEG с EXIF, повреждённые/слишком большие входы возвращаются без преобразования. EXIF fallback намеренный: нельзя незаметно потерять ориентацию. Используется исходник, если preview не уменьшает encoded size. Без новых зависимостей, дисковых файлов и неограниченного серверного кеша.

Владение: subagent — только AvatarPreview.java и AvatarPreviewTest.java; главный агент — controller, representation, ProtectedImage и API/browser tests. Сначала проверка pure helper, затем авторизация/legacy контракт, затем frontend и общий regression. Проверить byte identity default endpoint, размеры/байты preview, отказ доступа до чтения данных, совместимые URL и JWT-запросы. Наличие безопасного fallback не означает уменьшение всех форматов.

## Результат проверки preview — 13.11.2026

GET avatar без preview сохраняет bytes/type; API test проверяет byte identity. Opt-in режим max-edge320 подключён только к компактным URL. Legacy URL и новый preview URL проходят один и тот же авторизованный ProtectedImage; после Blob/FileReader проверяется отмена/сессия.

Обработка ограничена 20MiB encoded input, source edge16384 и 100M pixels; декодирование с subsampling даёт промежуточный edge не более639, затем целевой320. Явные MemoryCacheImageInputStream/OutputStream исключают ImageIO disk cache, новые файлы/серверный кеш не создаются. PNG с acTL/iCCP/eXIf и JPEG с APP1/APP2 сохраняются как оригинал, чтобы не терять анимацию, цветовые профили, ориентацию и multiple-picture metadata. Выходной preview не используется, если он не меньше исходника. Это частичное покрытие форматов; для fallback никакого ускорения не заявляется.

На синтетическом PNG1600x800: 3843442→175976 bytes; JPEG800x1200 без метаданных: 577390→32592 bytes. Это encoded bytes fixture, не измерение production latency. Полный Java headless/-Xmx256m: 58 tests, 57 passed / 1 PG-only skip. Frontend: 35 browser, 14 Node, lint/build успешны; entry367.33kB/gzip109.30kB. Линукс/Docker и новые PostgreSQL запросы не проверялись — Engine недоступен. Рабочие БД/аватары/файлы не менялись, SSE не включался.
