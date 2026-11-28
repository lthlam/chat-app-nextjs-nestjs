# Contract: Elysia rewrite + E2EE

Backend: `be-elysia/` (replaced the former NestJS `be/`, still in git history). Frontend: `fe/` (Next.js). FE edits happen in place in `fe/`.

## Stack (decided)
Bun + ElysiaJS, Postgres, Drizzle (`drizzle-orm/bun-sql`), `@elysiajs/jwt`, `@elysiajs/cors`, native Elysia WebSocket (no Socket.io), `Bun.password` for bcrypt, cloudinary SDK kept for uploads. Same table and column names as the TypeORM entities so an existing DB still works; E2EE columns are additive (`be-elysia/migrations/001_e2ee.sql`, idempotent).

## REST: keep 1:1 with NestJS
Same paths, methods, JWT bearer auth, snake_case JSON shapes (messages nest `sender`, `reply_to`, `reactions[].user`, `reads[].user`, `mentions`; rooms nest `owner`, `members`, `last_message`, etc). `password` is never returned. Error body `{statusCode, message}`. FE must not need changes for these other than E2EE additions below. Drop: swagger, throttler (keep a simple 5/min limit on /auth if trivial), cache-manager (use a plain in-process Map or just query).

## WebSocket: `GET /ws?token=<JWT>`
Frames both ways: JSON `{ "e": "<event>", "d": <payload> }`. Event names and payloads are identical to the current Socket.io events (as in the former NestJS gateways: join-room, send-message, message-delivered, typing, stop-typing, audio-call-*, new-message, message-updated, reaction-updated, messages-seen, user-typing, user-stopped-typing, user-status-changed, room-added/removed, room-member-added/removed, friend-*, user-blocked/unblocked, history-cleared, error). Invalid token → close 4401. Server keeps `userId -> Set<ws>` and `room-<id> -> Set<ws>`; presence/online-offline, typing 3s timeout and call state behave as in `SocketStateService`.
`forward-message` event is removed (see E2EE: forwarding is client-side).

FE gets a Socket.io-shaped shim in `fe/lib/socket.ts` (`on/off/emit/connect/disconnect/connected/id`, `connect`/`disconnect` events, reconnect with backoff, token via query) so hooks stay unchanged.

## E2EE design
All crypto is WebCrypto in the browser (`fe/lib/e2ee.ts`). The server only stores and relays opaque blobs.

- **Identity key**: each user has an ECDH P-256 keypair. Public key JWK is stored in `users.public_key`.
- **Private key backup (multi-device)**: private key JWK is encrypted with AES-GCM using key = PBKDF2-SHA256(password, `key_salt`, 600k iters). Stored as `users.wrapped_private_key`, `users.key_salt`, `users.key_iv` (all base64). Returned by login/register; client unwraps in memory/IndexedDB after login.
- **Server never sees the raw password**: FE sends `authSecret = b64(PBKDF2(password, "auth:"+email, 600k))` as the `password` field of register/login/change-password (server bcrypts it as usual). The wrapping key uses a different salt, so the server cannot derive it. Change-password: client rewraps private key and sends new `wrapped_private_key/key_salt/key_iv` in the same request.
- **Room key**: per-room AES-GCM-256 key, versioned (`rooms.key_version`, starts at 1). Each member has a row in new table `room_keys(room_id, user_id, version, wrapped_key, wrapper_id, PK(room_id,user_id,version))`. `wrapped_key` = `b64(iv).b64(ct)` of the raw room key encrypted with AES-GCM under ECDH(wrapper private, member public) via HKDF-SHA256 (info = room id). `wrapper_id` is the user who wrapped it (needed to pick the public key).
- **Message**: `messages.content` = `v1.<keyVersion>.<b64 iv>.<b64 ciphertext>` for TEXT messages, `messages.encrypted = true`. Server does not parse it. Non-encrypted rows (legacy, CALL logs, deleted placeholder) have `encrypted = false` and render as plain text. Server must not infer type from content when `encrypted` is true; client sends `type`. Mentions stay as an id array.
- **Media**: only the URL string is encrypted (the message content). Media bytes on Cloudinary stay plaintext (explicit non-goal for v1).
- **Search**: server tsvector search is removed; `search_vector` column dropped from the Drizzle schema (leave in DB, ignore). Room/global search is client-side over decrypted messages already fetched (FE pages history as needed). Search endpoints return `[]`.
- **Forward**: client decrypts, re-encrypts with the target room key, sends via `send-message` with `is_forwarded: true`.
- **Group changes**: create room: client sends `members` plus `keys: [{user_id, wrapped_key}]` (version 1, wrapper = creator). Add member: owner client wraps current key for the new member via `PUT /rooms/:id/keys` body `{keys:[{user_id, version, wrapped_key}]}` (caller must be a member; target must be a member; wrapper_id = caller). Remove/kick/leave: remaining owner client calls `POST /rooms/:id/rotate-key` body `{keys:[{user_id, wrapped_key}]}` for every remaining member, server bumps `key_version` and inserts version rows, then emits `room-key-rotated {roomId, version}`. Server rejects rotate if the keys list does not cover exactly the current members.
- **Endpoints added**: `GET /users/:id/public-key` (and `public_key` included in member/user objects), `GET /rooms/:id/keys` returns all of my `room_keys` rows for that room `[{version, wrapped_key, wrapper_id}]`, plus the above PUT/POST. `send-message` DTO gains `key_version`, `is_forwarded`; `UpdateMessageDto` (edit) is sent encrypted the same way.
- **Honest limits** (document in README): no forward secrecy / ratchet, no device verification (server could swap a public key = MITM; show a key fingerprint in the UI), metadata (who/when/room) is visible to the server, lost password = lost history because the private key is recoverable only via password.

## Out of scope now
TeamSpeak-style voice channels / SFU, media encryption, key transparency.
