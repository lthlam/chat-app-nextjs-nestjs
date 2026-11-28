import { Elysia } from 'elysia';
import { jwt } from '@elysiajs/jwt';
import { drizzle } from 'drizzle-orm/bun-sql';
import { and, eq, isNull, or } from 'drizzle-orm';
import * as schema from './schema';

export const env = {
  PORT: Number(process.env.PORT ?? 3001),
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/chat_app',
  JWT_SECRET: process.env.JWT_SECRET ?? 'your-secret-key',
  AUTH_RATE_LIMIT: Number(process.env.AUTH_RATE_LIMIT ?? 5),
};

export const db = drizzle({ connection: env.DATABASE_URL, schema });
export const { users, rooms, roomMembers, blockedUsers, roomKeys } = schema;

// ---- errors: body is always { statusCode, message } ----
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const bad = (m: string) => new HttpError(400, m);
export const forbidden = (m: string) => new HttpError(403, m);
export const notFound = (m: string) => new HttpError(404, m);

export const errors = new Elysia({ name: 'errors' }).onError({ as: 'global' }, ({ error, code, set }) => {
  let status = 500, message: unknown = 'Lỗi máy chủ, vui lòng thử lại sau';
  if (error instanceof HttpError) { status = error.status; message = error.message; }
  else if (code === 'VALIDATION') { status = 400; message = error.all.map((e: any) => (typeof e.schema?.error === 'string' ? e.schema.error : `Trường "${e.path.replace(/^\//, '')}" không hợp lệ`)); }
  else if (code === 'NOT_FOUND') { status = 404; message = 'Không tìm thấy'; }
  else if (code === 'PARSE') { status = 400; message = 'Dữ liệu gửi lên không hợp lệ'; }
  else if (((error as any).cause?.code ?? (error as any).code) === '23505') { status = 409; message = 'Giá trị này đã tồn tại'; }
  else console.error('[error]', error);
  set.status = status;
  return { statusCode: status, message };
});

// ---- auth: bearer JWT, user re-checked in DB like the Nest JwtStrategy ----
export const jwtPlugin = jwt({ name: 'jwt', secret: env.JWT_SECRET, exp: '24h' });
export const auth = new Elysia({ name: 'auth' })
  .use(jwtPlugin)
  .resolve({ as: 'scoped' }, async ({ jwt, headers }) => {
    const token = headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    const payload = token ? await jwt.verify(token) : false;
    const u = payload && typeof payload.sub === 'string' ? await findUser(payload.sub) : null;
    if (!u) throw new HttpError(401, 'Phiên đăng nhập không hợp lệ');
    return { user: { id: u.id, username: u.username, email: u.email } };
  });

// ---- user helpers ----
// Columns safe to expose. wrapped_private_key/key_salt/key_iv are returned only to the owner on login/register.
export const U = { columns: { password: false, wrapped_private_key: false, key_salt: false, key_iv: false } } as const;
export const pub = <T extends Record<string, any>>(u: T) => {
  const { password, wrapped_private_key, key_salt, key_iv, ...rest } = u;
  return rest;
};
export const findUser = (id: string) =>
  db.query.users.findFirst({ where: and(eq(users.id, id), isNull(users.deleted_at)) }).then((u) => u ?? null);

export const isBlockedEither = async (a: string, b: string) =>
  !!(await db.query.blockedUsers.findFirst({
    where: or(
      and(eq(blockedUsers.blocker_id, a), eq(blockedUsers.blocked_id, b)),
      and(eq(blockedUsers.blocker_id, b), eq(blockedUsers.blocked_id, a)),
    ),
  }));

// ---- room helpers ----
export const memberIdsOf = async (roomId: string) =>
  (await db.select({ id: roomMembers.user_id }).from(roomMembers).where(eq(roomMembers.room_id, roomId))).map((r) => r.id);
export const isMember = async (roomId: string, userId: string) =>
  !!(await db.query.roomMembers.findFirst({ where: and(eq(roomMembers.room_id, roomId), eq(roomMembers.user_id, userId)) }));
export const roomMembersFull = async (roomId: string) =>
  (await db.query.roomMembers.findMany({ where: eq(roomMembers.room_id, roomId), with: { user: U } })).map((m) => m.user);

export const uuid = { format: 'uuid' } as const;
