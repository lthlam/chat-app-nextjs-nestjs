import { expect, test } from 'bun:test';
import { databaseUrl } from '../src/dburl';

test('databaseUrl: DATABASE_URL wins, DB_* fallback with ssl, local default', () => {
  expect(databaseUrl({ DATABASE_URL: 'postgres://a/b', DB_HOST: 'h' })).toBe('postgres://a/b');
  expect(databaseUrl({ DB_HOST: 'h', DB_USER: 'u', DB_PASSWORD: 'p@ss', DB_NAME: 'n', DB_PORT: '5432', DB_SSL: 'true' })).toBe('postgres://u:p%40ss@h:5432/n?sslmode=require');
  expect(databaseUrl({})).toContain('localhost:5432/chat_app');
});
