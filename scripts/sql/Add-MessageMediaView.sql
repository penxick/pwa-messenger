BEGIN;
ALTER TABLE public.attachments ADD COLUMN IF NOT EXISTS media_duration_seconds integer;
CREATE TABLE IF NOT EXISTS public.message_media_view (
    message_id bigint NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_message_media_view_user ON public.message_media_view(user_id, message_id);
COMMIT;
