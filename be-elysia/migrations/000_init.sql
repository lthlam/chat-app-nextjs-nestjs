-- Bootstrap for a FRESH database (same layout TypeORM created). Idempotent.
-- Existing NestJS databases skip this file; 001_e2ee.sql is the only change they need.
DO $$ BEGIN
  CREATE TYPE messages_type_enum AS ENUM ('text','image','call','voice','album','video','location');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username varchar NOT NULL UNIQUE,
  email varchar NOT NULL UNIQUE,
  password varchar NOT NULL,
  avatar_url varchar,
  status varchar NOT NULL DEFAULT 'offline',
  last_seen timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  deleted_at timestamp
);
CREATE TABLE IF NOT EXISTS rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar,
  is_group_chat boolean NOT NULL DEFAULT false,
  avatar_url varchar,
  "ownerId" uuid REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rooms_members_users (
  "roomsId" uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  "usersId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY ("roomsId","usersId")
);
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "roomId" uuid REFERENCES rooms(id) ON DELETE CASCADE,
  "senderId" uuid REFERENCES users(id),
  content varchar NOT NULL,
  type messages_type_enum NOT NULL DEFAULT 'text',
  delivered_at timestamp,
  is_pinned boolean NOT NULL DEFAULT false,
  deleted_at timestamp,
  "replyToId" uuid REFERENCES messages(id) ON DELETE SET NULL,
  is_forwarded boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_room_created_idx ON messages ("roomId", created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS message_mentions (
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);
CREATE TABLE IF NOT EXISTS message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "messageId" uuid REFERENCES messages(id) ON DELETE CASCADE,
  "userId" uuid REFERENCES users(id),
  emoji varchar NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE ("messageId","userId",emoji)
);
CREATE TABLE IF NOT EXISTS message_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "messageId" uuid REFERENCES messages(id) ON DELETE CASCADE,
  "userId" uuid REFERENCES users(id),
  read_at timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS room_cleared_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "roomId" uuid REFERENCES rooms(id) ON DELETE CASCADE,
  "userId" uuid REFERENCES users(id) ON DELETE CASCADE,
  cleared_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS blocked_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "blockerId" uuid REFERENCES users(id) ON DELETE CASCADE,
  "blockedId" uuid REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE ("blockerId","blockedId")
);
CREATE TABLE IF NOT EXISTS friend_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "senderId" uuid REFERENCES users(id),
  "receiverId" uuid REFERENCES users(id),
  status varchar NOT NULL DEFAULT 'pending',
  created_at timestamp NOT NULL DEFAULT now()
);
