-- Apply to the isolated database after backup. Keep existing private chats intact.
ALTER TABLE chats ADD COLUMN IF NOT EXISTS group_name VARCHAR(100);
ALTER TABLE chats ADD COLUMN IF NOT EXISTS group_description VARCHAR(500);
ALTER TABLE chats ADD COLUMN IF NOT EXISTS group_avatar TEXT;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS can_manage_members BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS can_delete_messages BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS can_pin_messages BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS can_edit_group BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS can_invite BOOLEAN NOT NULL DEFAULT FALSE;
DO $$ DECLARE c record; BEGIN
  -- Only replace the known Hibernate enum constraint and our own prior
  -- migration. Preserve unrelated checks, including composite checks which
  -- happen to refer to type or role.
  -- An unknown single-column check could still reject the new enum values;
  -- stop for an explicit review instead of silently deploying a broken schema.
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='chats'::regclass AND contype='c'
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='chats'::regclass AND attname='type' AND NOT attisdropped)]::smallint[]
      AND conname NOT IN ('chats_type_check', 'chats_type_group_check')) THEN
    RAISE EXCEPTION 'Unexpected single-column chats.type check; review before migration';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='chat_members'::regclass AND contype='c'
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='chat_members'::regclass AND attname='role' AND NOT attisdropped)]::smallint[]
      AND conname NOT IN ('chat_members_role_check', 'chat_members_role_group_check')) THEN
    RAISE EXCEPTION 'Unexpected single-column chat_members.role check; review before migration';
  END IF;
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid='chats'::regclass AND contype='c'
      AND conname IN ('chats_type_check', 'chats_type_group_check')
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='chats'::regclass AND attname='type' AND NOT attisdropped)]::smallint[] LOOP
    EXECUTE format('ALTER TABLE chats DROP CONSTRAINT %I',c.conname);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid='chat_members'::regclass AND contype='c'
      AND conname IN ('chat_members_role_check', 'chat_members_role_group_check')
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='chat_members'::regclass AND attname='role' AND NOT attisdropped)]::smallint[] LOOP
    EXECUTE format('ALTER TABLE chat_members DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE chats ADD CONSTRAINT chats_type_group_check CHECK(type IN ('PRIVATE','GROUP'));
ALTER TABLE chat_members ADD CONSTRAINT chat_members_role_group_check CHECK(role IN ('MEMBER','ADMIN','OWNER'));
CREATE TABLE IF NOT EXISTS group_invites (chat_id BIGINT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE, token_hash VARCHAR(64) NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS group_bans (chat_id BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(chat_id,user_id));
