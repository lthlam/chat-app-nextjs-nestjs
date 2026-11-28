// In-memory socket registry: userId -> sockets, room-<id> -> sockets, typing timers, call state.
type Raw = { send(s: string): unknown };
const meta = new Map<Raw, { userId: string; username: string; rooms: Set<string> }>();
const byUser = new Map<string, Set<Raw>>();
const byRoom = new Map<string, Set<Raw>>();
const send = (set: Set<Raw> | undefined, e: string, d: unknown) => {
  if (!set) return;
  const frame = JSON.stringify({ e, d });
  for (const s of set) s.send(frame);
};

export const hub = {
  typing: new Map<Raw, ReturnType<typeof setTimeout>>(),
  usersInCall: new Map<string, string>(), // userId -> roomId
  activeCalls: new Map<string, string>(), // roomId -> callerId

  add(s: Raw, userId: string, username: string) {
    const first = !byUser.get(userId)?.size;
    meta.set(s, { userId, username, rooms: new Set() });
    (byUser.get(userId) ?? byUser.set(userId, new Set()).get(userId)!).add(s);
    return first;
  },
  remove(s: Raw) {
    const m = meta.get(s);
    if (!m) return null;
    for (const r of m.rooms) byRoom.get(r)?.delete(s);
    byUser.get(m.userId)?.delete(s);
    meta.delete(s);
    clearTimeout(hub.typing.get(s));
    hub.typing.delete(s);
    return { userId: m.userId, last: !byUser.get(m.userId)?.size };
  },
  who: (s: Raw) => meta.get(s),
  join(s: Raw, roomId: string) {
    meta.get(s)?.rooms.add(roomId);
    (byRoom.get(roomId) ?? byRoom.set(roomId, new Set()).get(roomId)!).add(s);
  },
  leave(s: Raw, roomId: string) { meta.get(s)?.rooms.delete(roomId); byRoom.get(roomId)?.delete(s); },
  inRoom: (s: Raw, roomId: string) => !!meta.get(s)?.rooms.has(roomId),
  socketsOf: (userId: string) => byUser.get(userId) ?? new Set<Raw>(),
  toRoom: (roomId: string, e: string, d: unknown) => send(byRoom.get(roomId), e, d),
  toUser: (userId: string, e: string, d: unknown) => send(byUser.get(userId), e, d),
  toSocket: (s: Raw, e: string, d: unknown) => s.send(JSON.stringify({ e, d })),
};
