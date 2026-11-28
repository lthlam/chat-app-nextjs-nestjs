# Contract: TeamSpeak-style servers + voice channels

Builds on `CONTRACT.md` (Elysia backend `be-elysia/`, E2EE in `fe/`). Same conventions: REST JSON snake_case, JWT bearer, WS frames `{e,d}` at `/ws`.

## Model (new tables, additive migration `be-elysia/migrations/002_servers.sql`, also reflected in 000_init for fresh DBs)
- `servers(id uuid, name, owner_id, invite_code unique, created_at)`
- `server_members(server_id, user_id, role 'owner'|'admin'|'mod'|'member', nickname null, joined_at, PK(server_id,user_id))`
- `server_bans(server_id, user_id, banned_by, reason, created_at, PK(server_id,user_id))`
- `channels(id, server_id, parent_id null, name, type 'category'|'text'|'voice', position int, max_users int default 8, room_id null, created_at)`; a `text` channel owns a `rooms` row (`is_group_chat=true`, new nullable `rooms.server_id`). `GET /rooms` excludes rooms with `server_id` set (DM list stays clean).
- Voice state is in memory only (`channelId -> Map<userId,{socket,muted,deafened,server_muted}>`), one voice channel per user across all servers.

## Permissions
Rank: owner 4 > admin 3 > mod 2 > member 1. Actor may act on a target only if `rank(actor) > rank(target)` (except acting on self where noted) AND meets the minimum:
- create/edit/delete channel, edit server, ban/unban, change roles (can only grant roles below own rank): admin+
- kick from server, voice-kick, voice-move, voice-server-mute: mod+
- delete server, transfer owner, regenerate invite: owner (regenerate: admin+)
Owner cannot leave without transferring or deleting. Violations: 403 `{statusCode,message}`.

## REST
- `POST /servers {name}` -> creates server, owner member, default category "Text" with text channel "general" and category "Voice" with voice channel "Lobby". Returns server + channels.
- `GET /servers` (mine, with `my_role`, `member_count`); `GET /servers/:id` -> `{server, channels[], members[{user, role, nickname}], voice: {<channelId>: [{user:{id,username,avatar_url}, muted, deafened, server_muted}]}}`; members only.
- `POST /servers/join {invite_code}` (409 already member, 403 banned); `POST /servers/:id/leave`; `PUT /servers/:id {name}`; `DELETE /servers/:id`; `POST /servers/:id/invite/regenerate`.
- `POST /servers/:id/channels {name,type,parent_id?,max_users?}`; `PUT /channels/:id {name?,parent_id?,position?,max_users?}`; `DELETE /channels/:id` (deleting text channel deletes its room; voice occupants are force-left; deleting a category moves children to root).
- `PUT /servers/:id/members/:userId/role {role}`; `DELETE /servers/:id/members/:userId` (kick); `POST /servers/:id/bans {user_id, reason?}` (also removes member); `DELETE /servers/:id/bans/:userId`; `GET /servers/:id/bans`.
- Joining a server adds the user to every text channel room; leaving/kick/ban removes them and emits the existing `room-member-removed` per room.
- `GET /rooms/:id/pending-keys` -> `[{user_id, public_key, version}]` for members lacking a key row at the room's current version (members only). Existing `PUT /rooms/:id/keys` must be idempotent (ON CONFLICT DO NOTHING) so two clients racing is harmless.
- Reuse `GET /webrtc/ice-servers`.

## E2EE for server text channels
Same room-key scheme as DMs. New joiner has no key yet: server emits `room-key-needed {roomId, userId}` to every connected member of that room except the joiner; any member client holding the current key wraps it for that user and PUTs it. Clients also call `pending-keys` for each text channel on connect. Kick/ban/leave -> server emits `room-member-removed` per channel room and the owner client rotates (existing flow); known ceiling: if the owner is offline, rotation waits until they connect (kicked user is already blocked by membership checks).
Voice media is DTLS-SRTP end to end between peers; the server only relays signalling. Server-mute/move are enforced by cooperating clients plus server state (a modified client could ignore server-mute: documented limit of P2P).

## WebSocket events
Server audience room `server-<id>`: every connected member auto-joins it on connect and on server join; removed on leave/kick/ban.
Client -> server:
- `voice-join {channelId}`: checks member, not banned, type voice, `size < max_users` (else `error` event `{message}`); leaves current voice channel first. Replies to the joiner `voice-joined {channelId, peers:[{userId, muted, deafened, server_muted}]}`; broadcasts `voice-user-joined {serverId, channelId, user, muted, deafened, server_muted}` to `server-<id>`.
- `voice-leave {}` -> `voice-user-left {serverId, channelId, userId}`.
- `voice-state {muted?, deafened?}` -> `voice-state-changed {serverId, channelId, userId, muted, deafened, server_muted}` to `server-<id>`. Deafen implies muted.
- `voice-speaking {speaking}` -> relayed only to the channel's other peers as `voice-speaking {userId, speaking}`.
- `voice-signal {to, data}` -> `voice-signal {from, data}` to `to` only, only if both are in the same voice channel. `data` is opaque `{type:'offer'|'answer'|'candidate', sdp?|candidate?}`. Newcomer offers to each peer in `peers`.
- Mod actions: `voice-move {userId, channelId}` (target gets `voice-forced-move {channelId, by}` after server moves them; peers see left/joined), `voice-server-mute {userId, muted}` (sets `server_muted`, broadcasts `voice-state-changed`), `voice-kick {userId}` (target gets `voice-kicked {by}` and is removed).
Server -> clients (to `server-<id>`): `server-updated {server}`, `channel-created|channel-updated {channel}`, `channel-deleted {serverId, channelId}`, `member-joined {serverId, user, role}`, `member-left {serverId, userId, reason:'left'|'kicked'|'banned'}`, `member-role-changed {serverId, userId, role}`. To the removed user: `server-removed {serverId, reason}`.
Cleanup: when a user's voice socket closes, they leave voice automatically; presence/online behaviour unchanged. Server delete: `server-removed` to all members.

## Frontend scope (`fe/`, keep existing look)
Server rail (icons, create server, join by invite code) beside the existing DM/room list; channel tree (categories, `#` text, speaker voice channels with live occupant list and speaking ring); text channel opens the existing chat view (encrypted); voice control bar (mute, deafen, voice-activity threshold, disconnect, mic/speaker selection, latency indicator optional); right-click menu on a voice user: per-user volume (local), move to channel, server-mute, kick from voice, kick from server, ban, change role, subject to rank; server settings modal (name, invite code copy/regenerate, members + roles, bans, delete server). Hook `useVoiceChannel` implements the mesh: one RTCPeerConnection per peer via `voice-signal`, getUserMedia (echoCancellation, noiseSuppression, autoGainControl), Opus default, VAD via AnalyserNode to drive `voice-speaking`, honor `server_muted`, `voice-forced-move`, `voice-kicked`. Max 8 per channel by design (`// ponytail: mesh P2P, switch to an SFU if channels need >8`).

## Screen share (added)
Client event `voice-screen {sharing}`: one sharer per voice channel (second gets `error`), flag `screen` is included in occupant objects and `voice-state-changed`, cleared on leave/move/disconnect. Media is P2P on a dedicated RTCPeerConnection per viewer (sharer -> viewer), signalled through `voice-signal` with `data.kind = 'screen'` and `type` offer|answer|candidate|stop; audio peers are never renegotiated. Screen audio (system/tab audio) rides the same connection when the browser provides it (Chrome/Edge).

## Out of scope now
SFU, channel-level permission overrides, whisper lists, file transfer, temporary channels, voice recording.
