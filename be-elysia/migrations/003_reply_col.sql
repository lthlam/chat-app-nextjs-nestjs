-- Align with the column name TypeORM produced on the existing (Neon) database. Idempotent.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'messages' AND column_name = 'reply_toId')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'messages' AND column_name = 'replyToId') THEN
    ALTER TABLE messages RENAME COLUMN "reply_toId" TO "replyToId";
  END IF;
END $$;
