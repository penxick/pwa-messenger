# Откат схемы историй

Остановить запись историй и сохранить резервную копию базы и каталога зашифрованных файлов историй. Откат схемы удалит все истории и сведения о просмотрах; он не должен выполняться автоматически.

```sql
BEGIN;
DROP TRIGGER IF EXISTS penx_story_contact_pair_on_message ON messages;
DROP FUNCTION IF EXISTS penx_record_story_contact_pair();
DROP TABLE story_views;
DROP TABLE stories;
DROP TABLE story_contact_pairs;
COMMIT;
```

Очищать только отдельный каталог файлов историй после подтверждения восстановления либо окончательного удаления данных. Не удалять общий каталог вложений и файлы переписок.
