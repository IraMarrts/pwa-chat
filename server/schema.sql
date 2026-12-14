CREATE SCHEMA IF NOT EXISTS messenger;
CREATE TABLE IF NOT EXISTS messenger.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  display_name text NOT NULL,
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS messenger.sessions (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES messenger.users,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE TABLE IF NOT EXISTS messenger.chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL DEFAULT 'direct' CHECK(type='direct'),
  pair text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messenger.chat_members (
  chat_id uuid REFERENCES messenger.chats,
  user_id uuid REFERENCES messenger.users,
  PRIMARY KEY(chat_id,user_id)
);
CREATE INDEX IF NOT EXISTS member_user ON messenger.chat_members(user_id);
CREATE TABLE IF NOT EXISTS messenger.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  text text NOT NULL CHECK(length(text) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(chat_id,sender_id) REFERENCES messenger.chat_members(chat_id,user_id)
);
CREATE INDEX IF NOT EXISTS message_history ON messenger.messages(chat_id,created_at,id);

ALTER TABLE messenger.users ADD COLUMN IF NOT EXISTS avatar text;

-- Позиция задаётся тем же ключом, что и курсор истории.
ALTER TABLE messenger.chat_members
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS read_id uuid,
  ADD COLUMN IF NOT EXISTS unread_count integer,
  ADD COLUMN IF NOT EXISTS inbox_version bigint NOT NULL DEFAULT 0;

-- При первом переходе со старой схемы подтверждений ещё не было.
UPDATE messenger.chat_members AS member
SET unread_count = (SELECT count(*) FROM messenger.messages m
  WHERE m.chat_id=member.chat_id AND m.sender_id<>member.user_id)
WHERE unread_count IS NULL;
ALTER TABLE messenger.chat_members ALTER COLUMN unread_count SET DEFAULT 0,
  ALTER COLUMN unread_count SET NOT NULL;

-- В переходной таблице только вставленные строки, без повторных отправок ON CONFLICT.
CREATE OR REPLACE FUNCTION messenger.count_incoming() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE messenger.chat_members AS member SET
    unread_count = member.unread_count + (
      SELECT count(*) FROM incoming i
      WHERE i.chat_id=member.chat_id AND i.sender_id<>member.user_id
        AND (member.read_id IS NULL OR (i.created_at,i.id)>(member.read_at,member.read_id))
    ), inbox_version = member.inbox_version+1
  WHERE member.chat_id IN (SELECT chat_id FROM incoming)
    AND EXISTS (SELECT 1 FROM incoming i WHERE i.chat_id=member.chat_id AND i.sender_id<>member.user_id);
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER count_incoming
AFTER INSERT ON messenger.messages REFERENCING NEW TABLE AS incoming
FOR EACH STATEMENT EXECUTE FUNCTION messenger.count_incoming();

CREATE OR REPLACE VIEW messenger.inboxes AS
SELECT chat_id,user_id,jsonb_build_object(
  'version',inbox_version, 'unread',unread_count,
  'through',CASE WHEN read_id IS NOT NULL THEN jsonb_build_object(
    'id',read_id,'createdAt',to_char(read_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  ) END
) AS inbox FROM messenger.chat_members;
