-- Manual additive migration, outside application startup. Run psql ON_ERROR_STOP, without BEGIN.
SET lock_timeout = '5s';
SET statement_timeout = '10min';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS client_request_id varchar(36);
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_messages_client_request
    ON public.messages (chat_id, sender_id, client_request_id);
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indexrelid = to_regclass('public.uq_messages_client_request')
          AND i.indrelid = 'public.messages'::regclass
          AND i.indisvalid AND i.indisready AND i.indisunique AND NOT i.indnullsnotdistinct
          AND i.indnatts = 3 AND i.indnkeyatts = 3
          AND i.indpred IS NULL AND i.indexprs IS NULL
          AND i.indkey[0] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'chat_id')
          AND i.indkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'sender_id')
          AND i.indkey[2] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'client_request_id')
    ) OR NOT EXISTS (
        SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='messages'
          AND column_name='client_request_id' AND data_type='character varying'
          AND character_maximum_length=36 AND is_nullable='YES'
    ) THEN
        RAISE EXCEPTION 'Unexpected message idempotency column or index; inspect before retrying';
    END IF;
END $$;
