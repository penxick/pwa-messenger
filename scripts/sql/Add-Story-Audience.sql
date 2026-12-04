ALTER TABLE stories ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'ALL';
ALTER TABLE stories ADD COLUMN IF NOT EXISTS save_to_profile BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE stories ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
CREATE TABLE IF NOT EXISTS story_audience_entries (
  story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('SELECTED','EXCLUDED')),
  PRIMARY KEY (story_id,user_id,kind)
);
CREATE INDEX IF NOT EXISTS idx_story_audience_user ON story_audience_entries(user_id,story_id);
