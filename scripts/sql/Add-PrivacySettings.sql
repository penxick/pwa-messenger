BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamp(6) with time zone;

CREATE TABLE IF NOT EXISTS user_privacy_rules (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    field varchar(16) NOT NULL CHECK (field IN ('presence', 'email', 'birthday', 'forward', 'avatar', 'bio')),
    audience varchar(16) NOT NULL CHECK (audience IN ('EVERYONE', 'CONTACTS', 'NOBODY')),
    allow_ids text NOT NULL,
    deny_ids text NOT NULL,
    PRIMARY KEY (user_id, field)
);

COMMIT;
