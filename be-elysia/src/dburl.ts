// Connection string: DATABASE_URL, else built from the legacy DB_* vars (as used by the old NestJS deploy), else local dev default.
export function databaseUrl(e: Record<string, string | undefined> = process.env): string {
  if (e.DATABASE_URL) return e.DATABASE_URL;
  if (e.DB_HOST && e.DB_USER && e.DB_NAME) {
    const ssl = e.DB_SSL === 'true' ? '?sslmode=require' : '';
    return `postgres://${encodeURIComponent(e.DB_USER)}:${encodeURIComponent(e.DB_PASSWORD ?? '')}@${e.DB_HOST}:${e.DB_PORT ?? 5432}/${e.DB_NAME}${ssl}`;
  }
  return 'postgres://postgres:postgres@localhost:5432/chat_app';
}
