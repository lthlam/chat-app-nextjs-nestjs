import { relations } from 'drizzle-orm';
import { boolean, integer, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';

// Table/column names match the TypeORM entities (FK columns are camelCase there).
const ts = (name: string) => timestamp(name, { mode: 'date' });
const id = () => uuid('id').primaryKey().defaultRandom();
const created = () => ts('created_at').notNull().defaultNow();

export const messageType = pgEnum('messages_type_enum', ['text', 'image', 'call', 'voice', 'album', 'video', 'location']);

export const users = pgTable('users', {
  id: id(),
  username: varchar('username').notNull().unique(),
  email: varchar('email').notNull().unique(),
  password: varchar('password').notNull(),
  avatar_url: varchar('avatar_url'),
  status: varchar('status').notNull().default('offline'),
  last_seen: ts('last_seen'),
  created_at: created(),
  updated_at: ts('updated_at').notNull().defaultNow(),
  deleted_at: ts('deleted_at'),
  // E2EE (migrations/001_e2ee.sql)
  public_key: text('public_key'),
  wrapped_private_key: text('wrapped_private_key'),
  key_salt: text('key_salt'),
  key_iv: text('key_iv'),
});

export const rooms = pgTable('rooms', {
  id: id(),
  name: varchar('name'),
  is_group_chat: boolean('is_group_chat').notNull().default(false),
  avatar_url: varchar('avatar_url'),
  owner_id: uuid('ownerId').references(() => users.id),
  created_at: created(),
  updated_at: ts('updated_at').notNull().defaultNow(),
  key_version: integer('key_version').notNull().default(1),
  server_id: uuid('server_id'), // set => a server text channel's room (migrations/002_servers.sql)
});

export const roomMembers = pgTable('rooms_members_users', {
  room_id: uuid('roomsId').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  user_id: uuid('usersId').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.room_id, t.user_id] })]);

export const messages = pgTable('messages', {
  id: id(),
  room_id: uuid('roomId').references(() => rooms.id, { onDelete: 'cascade' }),
  sender_id: uuid('senderId').references(() => users.id),
  content: varchar('content').notNull(),
  type: messageType('type').notNull().default('text'),
  delivered_at: ts('delivered_at'),
  is_pinned: boolean('is_pinned').notNull().default(false),
  deleted_at: ts('deleted_at'),
  reply_to_id: uuid('replyToId'),
  is_forwarded: boolean('is_forwarded').notNull().default(false),
  created_at: created(),
  updated_at: ts('updated_at').notNull().defaultNow(),
  encrypted: boolean('encrypted').notNull().default(false),
});

export const messageMentions = pgTable('message_mentions', {
  message_id: uuid('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
  user_id: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.message_id, t.user_id] })]);

export const reactions = pgTable('message_reactions', {
  id: id(),
  message_id: uuid('messageId').references(() => messages.id, { onDelete: 'cascade' }),
  user_id: uuid('userId').references(() => users.id),
  emoji: varchar('emoji').notNull(),
  created_at: created(),
}, (t) => [unique().on(t.message_id, t.user_id, t.emoji)]);

export const reads = pgTable('message_reads', {
  id: id(),
  message_id: uuid('messageId').references(() => messages.id, { onDelete: 'cascade' }),
  user_id: uuid('userId').references(() => users.id),
  read_at: ts('read_at').notNull().defaultNow(),
});

export const clearedHistory = pgTable('room_cleared_history', {
  id: id(),
  room_id: uuid('roomId').references(() => rooms.id, { onDelete: 'cascade' }),
  user_id: uuid('userId').references(() => users.id, { onDelete: 'cascade' }),
  cleared_at: ts('cleared_at').notNull(),
});

export const blockedUsers = pgTable('blocked_users', {
  id: id(),
  blocker_id: uuid('blockerId').references(() => users.id, { onDelete: 'cascade' }),
  blocked_id: uuid('blockedId').references(() => users.id, { onDelete: 'cascade' }),
  created_at: created(),
}, (t) => [unique().on(t.blocker_id, t.blocked_id)]);

export const friendRequests = pgTable('friend_requests', {
  id: id(),
  sender_id: uuid('senderId').references(() => users.id),
  receiver_id: uuid('receiverId').references(() => users.id),
  status: varchar('status').notNull().default('pending'),
  created_at: created(),
});

export const roomKeys = pgTable('room_keys', {
  room_id: uuid('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  user_id: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  wrapped_key: text('wrapped_key').notNull(),
  wrapper_id: uuid('wrapper_id').notNull().references(() => users.id),
}, (t) => [primaryKey({ columns: [t.room_id, t.user_id, t.version] })]);

export const servers = pgTable('servers', {
  id: id(),
  name: varchar('name').notNull(),
  owner_id: uuid('owner_id').notNull().references(() => users.id),
  invite_code: varchar('invite_code').notNull().unique(),
  created_at: created(),
});
export const serverMembers = pgTable('server_members', {
  server_id: uuid('server_id').notNull().references(() => servers.id, { onDelete: 'cascade' }),
  user_id: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: varchar('role', { enum: ['owner', 'admin', 'mod', 'member'] }).notNull().default('member'),
  nickname: varchar('nickname'),
  joined_at: ts('joined_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.server_id, t.user_id] })]);
export const serverBans = pgTable('server_bans', {
  server_id: uuid('server_id').notNull().references(() => servers.id, { onDelete: 'cascade' }),
  user_id: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  banned_by: uuid('banned_by').references(() => users.id, { onDelete: 'set null' }),
  reason: varchar('reason'),
  created_at: created(),
}, (t) => [primaryKey({ columns: [t.server_id, t.user_id] })]);
export const channels = pgTable('channels', {
  id: id(),
  server_id: uuid('server_id').notNull().references(() => servers.id, { onDelete: 'cascade' }),
  parent_id: uuid('parent_id'),
  name: varchar('name').notNull(),
  type: varchar('type', { enum: ['category', 'text', 'voice'] }).notNull(),
  position: integer('position').notNull().default(0),
  max_users: integer('max_users').notNull().default(8),
  room_id: uuid('room_id'),
  created_at: created(),
});
export const serverMembersRel = relations(serverMembers, ({ one }) => ({
  user: one(users, { fields: [serverMembers.user_id], references: [users.id] }),
}));
export const serverBansRel = relations(serverBans, ({ one }) => ({
  user: one(users, { fields: [serverBans.user_id], references: [users.id] }),
}));

export const roomsRel = relations(rooms, ({ one, many }) => ({
  owner: one(users, { fields: [rooms.owner_id], references: [users.id] }),
  members: many(roomMembers),
}));
export const roomMembersRel = relations(roomMembers, ({ one }) => ({
  room: one(rooms, { fields: [roomMembers.room_id], references: [rooms.id] }),
  user: one(users, { fields: [roomMembers.user_id], references: [users.id] }),
}));
export const messagesRel = relations(messages, ({ one, many }) => ({
  room: one(rooms, { fields: [messages.room_id], references: [rooms.id] }),
  sender: one(users, { fields: [messages.sender_id], references: [users.id] }),
  reply_to: one(messages, { fields: [messages.reply_to_id], references: [messages.id], relationName: 'reply' }),
  mentions: many(messageMentions),
  reactions: many(reactions),
  reads: many(reads),
}));
export const mentionsRel = relations(messageMentions, ({ one }) => ({
  message: one(messages, { fields: [messageMentions.message_id], references: [messages.id] }),
  user: one(users, { fields: [messageMentions.user_id], references: [users.id] }),
}));
export const reactionsRel = relations(reactions, ({ one }) => ({
  message: one(messages, { fields: [reactions.message_id], references: [messages.id] }),
  user: one(users, { fields: [reactions.user_id], references: [users.id] }),
}));
export const readsRel = relations(reads, ({ one }) => ({
  message: one(messages, { fields: [reads.message_id], references: [messages.id] }),
  user: one(users, { fields: [reads.user_id], references: [users.id] }),
}));
export const friendRequestsRel = relations(friendRequests, ({ one }) => ({
  sender: one(users, { fields: [friendRequests.sender_id], references: [users.id], relationName: 's' }),
  receiver: one(users, { fields: [friendRequests.receiver_id], references: [users.id], relationName: 'r' }),
}));
export const blockedRel = relations(blockedUsers, ({ one }) => ({
  blocker: one(users, { fields: [blockedUsers.blocker_id], references: [users.id], relationName: 'b1' }),
  blocked: one(users, { fields: [blockedUsers.blocked_id], references: [users.id], relationName: 'b2' }),
}));
