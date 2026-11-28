import { eq } from 'drizzle-orm';
import { app } from './app';
import { db, env, users } from './core';

// stale "online" rows after a crash/restart
await db.update(users).set({ status: 'offline' }).where(eq(users.status, 'online'));
app.listen(env.PORT);
console.log(`Server running on port ${env.PORT}`);
