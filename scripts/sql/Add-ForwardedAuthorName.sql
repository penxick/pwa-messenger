-- Apply after Add-MessageActions.sql. Existing forwards retain an unspecified author.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS forwarded_author_name varchar(255);
