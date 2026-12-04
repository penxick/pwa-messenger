-- Apply after Add-ForwardedAuthorName.sql; keep historical forwards unlinked.
BEGIN;

ALTER TABLE messages ADD COLUMN IF NOT EXISTS forwarded_author_id bigint;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'messages'::regclass AND conname = 'fk_messages_forwarded_author'
    ) THEN
        ALTER TABLE messages ADD CONSTRAINT fk_messages_forwarded_author
            FOREIGN KEY (forwarded_author_id) REFERENCES users(id) ON DELETE SET NULL;
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_messages_forwarded_author
    ON messages (forwarded_author_id) WHERE forwarded_author_id IS NOT NULL;

COMMIT;
