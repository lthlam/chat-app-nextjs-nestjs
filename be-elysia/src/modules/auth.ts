import { Elysia, t } from 'elysia';
import { eq, and, isNull, sql } from 'drizzle-orm';
import { db, env, users, jwtPlugin, HttpError, bad } from '../core';

const keyFields = {
  public_key: t.Optional(t.String()),
  wrapped_private_key: t.Optional(t.String()),
  key_salt: t.Optional(t.String()),
  key_iv: t.Optional(t.String()),
};
const email = t.String({ format: 'email' });

// ponytail: per-process fixed window; use a shared store if running several instances
const hits = new Map<string, { n: number; reset: number }>();
const limit = (key: string) => {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) hits.set(key, { n: 1, reset: now + 60_000 });
  else if (++h.n > env.AUTH_RATE_LIMIT) throw new HttpError(429, 'Thao tác quá nhanh, vui lòng thử lại sau');
};

export const hash = (pw: string) => Bun.password.hash(pw, { algorithm: 'bcrypt', cost: 10 });

// Behind a proxy (Render) the socket address is the proxy for everyone, so key the limit on the client IP from x-forwarded-for first.
export const auth = new Elysia({ prefix: '/auth' })
  .use(jwtPlugin)
  .onBeforeHandle(({ request, server }) => limit(request.headers.get('x-forwarded-for')?.split(',')[0].trim() || server?.requestIP(request)?.address || 'local'))
  .decorate('session', async (jwt: { sign: (p: any) => Promise<string> }, u: typeof users.$inferSelect) => ({
    access_token: await jwt.sign({ sub: u.id, email: u.email, username: u.username }),
    wrapped_private_key: u.wrapped_private_key, key_salt: u.key_salt, key_iv: u.key_iv, // also on user: FE reads user.*
    user: {
      id: u.id, username: u.username, email: u.email, avatar_url: u.avatar_url, created_at: u.created_at,
      public_key: u.public_key, wrapped_private_key: u.wrapped_private_key, key_salt: u.key_salt, key_iv: u.key_iv,
    },
  }))
  .post('/register', async ({ body: b, jwt, session }) => {
    const body = { ...b, email: b.email.trim().toLowerCase() };
    const [dupEmail] = await db.select({ id: users.id }).from(users).where(and(sql`lower(${users.email}) = ${body.email}`, isNull(users.deleted_at)));
    if (dupEmail) throw new HttpError(409, 'Email đã tồn tại');
    const [dupName] = await db.select({ id: users.id }).from(users).where(and(eq(users.username, body.username), isNull(users.deleted_at)));
    if (dupName) throw new HttpError(409, 'Username đã tồn tại');
    const [u] = await db.insert(users).values({ ...body, password: await hash(body.password), last_seen: new Date() }).returning();
    return session(jwt, u);
  }, {
    body: t.Object({
      username: t.String({ minLength: 1, pattern: '^[a-z0-9]+$', error: 'Tên người dùng chỉ được chứa chữ thường và số' }),
      email, password: t.String({ minLength: 6 }), ...keyFields,
    }),
  })
  .post('/login', async ({ body, jwt, session }) => {
    const u = await db.query.users.findFirst({ where: and(sql`lower(${users.email}) = ${body.email.trim().toLowerCase()}`, isNull(users.deleted_at)) });
    if (!u || !(await Bun.password.verify(body.password, u.password))) throw new HttpError(401, 'Sai email hoặc mật khẩu');
    return session(jwt, u);
  }, { body: t.Object({ email, password: t.String({ minLength: 1 }) }) });
