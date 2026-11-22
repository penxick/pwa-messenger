BEGIN;

UPDATE public.user_privacy_rules
SET audience = 'NOBODY'
WHERE audience = 'CONTACTS';

ALTER TABLE public.user_privacy_rules
    DROP CONSTRAINT IF EXISTS user_privacy_rules_audience_check;

ALTER TABLE public.user_privacy_rules
    ADD CONSTRAINT user_privacy_rules_audience_check
    CHECK (audience IN ('EVERYONE', 'NOBODY'));

COMMIT;
