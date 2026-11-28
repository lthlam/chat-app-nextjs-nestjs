-- E2EE additive migration. Idempotent; safe on existing NestJS databases.
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_key text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wrapped_private_key text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS key_salt text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS key_iv text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS key_version integer NOT NULL DEFAULT 1;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS encrypted boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS room_keys (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL,
  wrapped_key text NOT NULL,
  wrapper_id uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (room_id, user_id, version)
);
