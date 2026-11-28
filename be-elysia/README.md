# be-elysia

Bun + ElysiaJS + Drizzle + Postgres backend (replaced the former NestJS `be/`), with server-side E2EE support. Spec: `../docs/CONTRACT.md`.

## Run

```
cp .env.example .env          # set DATABASE_URL, JWT_SECRET, CLOUDINARY_*
bun install
bun run db:init               # fresh DB: applies migrations/*.sql (000 bootstrap + 001 E2EE), all idempotent
bun run dev                   # or: bun run start
bun test                      # needs Postgres; TEST_DATABASE_URL (default postgres://postgres:postgres@localhost:5544/chat_test)
```

Existing NestJS database: only run `migrations/001_e2ee.sql` (additive). WebSocket: `GET /ws?token=<JWT>`, frames `{"e": event, "d": payload}`.

## Behaviour notes

- Message `content` with `encrypted = true` (sent with `key_version`) is opaque and never parsed. A `key_version` other than the room's current one is rejected with 409.
- Search endpoints return `[]` (client-side search). `forward` is client-side via `send-message` with `is_forwarded: true`.
- Rotate/kick: owner calls `POST /rooms/:id/rotate-key` with keys for exactly the current members.
- Tightened vs NestJS: add-member/leave/clear-history/members list require membership; call relay requires membership.
- Legacy accounts (bcrypt of the raw password) cannot log in with the client-derived auth secret; they need a password reset path.
- Honest limits: no forward secrecy, no device verification (server could swap a public key), metadata visible to the server, lost password = lost history.
