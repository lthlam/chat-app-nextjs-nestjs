-- TeamSpeak-style servers/channels/roles/bans. Idempotent; runs after 000/001 on fresh and existing DBs.
CREATE TABLE IF NOT EXISTS servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id),
  invite_code varchar NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS server_members (
  server_id uuid NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role varchar NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','mod','member')),
  nickname varchar,
  joined_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, user_id)
);
CREATE TABLE IF NOT EXISTS server_bans (
  server_id uuid NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  banned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason varchar,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, user_id)
);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS server_id uuid REFERENCES servers(id) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES channels(id) ON DELETE SET NULL,
  name varchar NOT NULL,
  type varchar NOT NULL CHECK (type IN ('category','text','voice')),
  position integer NOT NULL DEFAULT 0,
  max_users integer NOT NULL DEFAULT 8,
  room_id uuid REFERENCES rooms(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS channels_server_idx ON channels (server_id);
