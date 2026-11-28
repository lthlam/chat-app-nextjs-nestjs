// Runs migrations/*.sql in order (all idempotent). Usage: bun run db:init
import { SQL } from 'bun';
import { readdirSync } from 'node:fs';
const sql = new SQL(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/chat_app');
for (const f of readdirSync(new URL('../migrations', import.meta.url).pathname).filter((f) => f.endsWith('.sql')).sort()) {
  await sql.unsafe(await Bun.file(new URL(`../migrations/${f}`, import.meta.url)).text());
  console.log('applied', f);
}
await sql.close();
