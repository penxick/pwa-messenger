-- Explicit operator step; deliberately outside Flyway/application startup.
-- Run with psql ON_ERROR_STOP. CONCURRENTLY must not run inside a transaction.
SET lock_timeout = '5s';
SET statement_timeout = '10min';
CREATE INDEX CONCURRENTLY IF NOT EXISTS penx_messages_chat_id_idx
    ON public.messages USING btree (chat_id, id);

-- IF NOT EXISTS alone could silently accept an invalid or unrelated index.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_index i
        JOIN pg_class idx ON idx.oid = i.indexrelid
        JOIN pg_am method ON method.oid = idx.relam
        WHERE i.indexrelid = to_regclass('public.penx_messages_chat_id_idx')
          AND i.indrelid = 'public.messages'::regclass
          AND i.indisvalid AND i.indisready AND NOT i.indisunique
          AND i.indnatts = 2 AND i.indnkeyatts = 2
          AND i.indpred IS NULL AND i.indexprs IS NULL AND method.amname = 'btree'
          AND i.indkey[0] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'chat_id')
          AND i.indkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'id')
    ) THEN
        RAISE EXCEPTION 'penx_messages_chat_id_idx has an unexpected definition or is invalid; inspect it before retrying';
    END IF;
END $$;
