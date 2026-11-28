// Type definitions
import * as crypt from '@/lib/chatCrypto';
import { deriveAuthSecret } from '@/lib/e2ee';

export interface User {
  id: string;
  username: string;
  email: string;
  avatar_url?: string;
  status?: 'online' | 'offline' | 'away';
  public_key?: string | null;
}

export interface AuthResponse {
  access_token: string;
  user: User;
}

export interface Room {
  id: string;
  name?: string;
  is_group_chat: boolean;
  cleared_at?: string;
  avatar_url?: string;
  owner?: { id: string; username: string };
  members?: any[];
  members_count?: number;
  last_message?: {
    content: string;
    created_at: string;
    sender_id?: string;
    sender_name?: string;
    is_unread_for_me?: boolean;
  } | null;
  created_at: string;
  key_version?: number;
  server_id?: string | null; // set for server text-channel rooms (kept out of the DM list)
}

export interface Message {
  id: string;
  roomId: string;
  sender: {
    id: string;
    username: string;
    avatar_url?: string;
  };
  content: string;
  type: 'text' | 'image' | 'call' | 'voice' | 'album' | 'video' | 'location';
  reply_to?: {
    id: string;
    content: string;
    type: 'text' | 'image' | 'call' | 'voice' | 'album' | 'video' | 'location';
    deleted_at?: string;
    sender?: {
      id: string;
      username: string;
      avatar_url?: string;
    };
    created_at: string;
  } | null;
  created_at: string;
  edited_at?: string;
  deleted_at?: string;
  delivered_at?: string;
  is_pinned?: boolean;
  reactions?: Array<{
    id: string;
    emoji: string;
    user: {
      id: string;
      username: string;
    };
  }>;
  reads?: Array<{
    id: string;
    read_at: string;
    user: {
      id: string;
      username: string;
      avatar_url?: string;
    };
  }>;
  is_forwarded?: boolean;
  encrypted?: boolean;
  key_version?: number;
  decrypt_failed?: boolean;
  mentions?: Array<Omit<User, 'email' | 'status'>>;
}

export async function apiCall<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || '';
  if (!apiUrl) {
    console.error('❌ NEXT_PUBLIC_API_URL is not defined!');
  }

  const fullUrl = `${apiUrl.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;

  const response = await fetch(fullUrl, {
    ...options,
    headers,
  });

  if (response.status === 401 && !url.includes('/auth/login')) {
    console.warn('🔑 Token expired or unauthorized. Logging out...');
    if (typeof window !== 'undefined') {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/auth/login';
    }
  }

  const responseText = await response.text();

  if (!response.ok) {
    let errorMessage = `Lỗi máy chủ (${response.status})`;
    try {
      if (responseText) {
        const error = JSON.parse(responseText);
        errorMessage = error.message || errorMessage;
      }
    } catch (e) {
      console.error('❌ Error parsing error response:', e);
    }
    console.error('❌ API Error Detail:', responseText);
    throw new Error(errorMessage);
  }

  return responseText ? JSON.parse(responseText) : (null as any);
}

// Auth API calls
export const authApi = {
  register: async (username: string, email: string, password: string) => {
    const { body, id } = await crypt.registerPayload(username, email, password);
    const res = await apiCall<AuthResponse>('/auth/register', { method: 'POST', body: JSON.stringify(body) });
    await crypt.startSession(res, password, id);
    return res;
  },

  login: async (email: string, password: string) => {
    const res = await apiCall<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: await deriveAuthSecret(password, email) }),
    });
    await crypt.startSession(res, password);
    return res;
  },
};

// Users API calls
export const usersApi = {
  getProfile: (userId: string) =>
    apiCall<User>(`/users/${userId}`),

  updateProfile: (userId: string, data: any) =>
    apiCall<User>(`/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  changePassword: async (userId: string, currentPassword: string, newPassword: string) => {
    const email = JSON.parse(localStorage.getItem('user') || '{}').email || '';
    return apiCall<{ message: string }>(`/users/${userId}/password`, {
      method: 'PUT',
      body: JSON.stringify(await crypt.changePasswordPayload(email, currentPassword, newPassword)),
    });
  },

  getPublicKey: (userId: string) => crypt.getUserPublicKey(userId),
  getFingerprint: (userId: string) => crypt.getFingerprint(userId),

  search: (query: string) =>
    apiCall<User[]>(`/users/search?q=${encodeURIComponent(query)}`),

  findExact: (query: string) =>
    apiCall<User | null>(`/users/find-exact?q=${encodeURIComponent(query)}`),

  blockUser: (userId: string) =>
    apiCall(`/users/${userId}/block`, {
      method: 'POST',
    }),

  unblockUser: (userId: string) =>
    apiCall(`/users/${userId}/block`, {
      method: 'DELETE',
    }),

  getBlockedUsers: () =>
    apiCall<User[]>('/users/blocked/list'),

  getBlockedByUsers: () =>
    apiCall<User[]>('/users/blocked-by/list'),
};

// Rooms API calls
export const roomsApi = {
  getRooms: async () => Promise.all((await apiCall<Room[]>('/rooms')).map((r) => crypt.decryptRoom(r))),

  getRoom: async (roomId: string) => crypt.decryptRoom(await apiCall<Room>(`/rooms/${roomId}`)),

  // The room key wrap needs the new room id, so keys are uploaded right after creation (version 1).
  createRoom: async (data: any) => {
    const room = await apiCall<Room>('/rooms', { method: 'POST', body: JSON.stringify(data) });
    await crypt.setupNewRoom(room.id, data.members || []);
    return room;
  },

  updateRoom: (roomId: string, data: any) =>
    apiCall<Room>(`/rooms/${roomId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteRoom: (roomId: string) =>
    apiCall<void>(`/rooms/${roomId}`, {
      method: 'DELETE',
    }),

  addMember: async (roomId: string, userId: string) => {
    const res = await apiCall<User>(`/rooms/${roomId}/members`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    });
    await crypt.shareKeyWith(roomId, userId);
    return res;
  },

  removeMember: async (roomId: string, userId: string) => {
    const res = await apiCall(`/rooms/${roomId}/members/${userId}`, { method: 'DELETE' });
    await crypt.rotateAfterRemoval(roomId, userId);
    return res;
  },

  getMembers: (roomId: string) =>
    apiCall<User[]>(`/rooms/${roomId}/members`),

  leaveRoom: (roomId: string) =>
    apiCall(`/rooms/${roomId}/leave`, {
      method: 'POST',
    }),

  clearHistory: (roomId: string) =>
    apiCall(`/rooms/${roomId}/history`, {
      method: 'DELETE',
    }),

  getIceServers: () =>
    apiCall<any[]>('/webrtc/ice-servers'),
};

const histCache = new Map<string, { at: number; msgs: Message[] }>();

/** Pages up to ~500 recent messages (30s cache) and filters decrypted text. */
async function searchRoom(roomId: string, query: string): Promise<Message[]> {
  let h = histCache.get(roomId);
  if (!h || Date.now() - h.at > 30_000) {
    const msgs: Message[] = [];
    let before: string | undefined;
    for (let i = 0; i < 5; i++) {
      const r = await messagesApi.getMessages(roomId, 100, before);
      msgs.push(...r.data);
      before = r.pagination.olderCursor;
      if (!before || r.data.length === 0) break;
    }
    histCache.set(roomId, (h = { at: Date.now(), msgs }));
  }
  const q = query.toLowerCase();
  return h.msgs.filter((m) => m.type === 'text' && !m.decrypt_failed && !m.deleted_at && m.content.toLowerCase().includes(q));
}

export const messagesApi = {
  getMessages: (roomId: string, limit = 50, beforeId?: string, afterId?: string) => {
    const url = `/messages/${roomId}?limit=${limit}` + 
      (beforeId ? `&beforeId=${beforeId}` : '') + 
      (afterId ? `&afterId=${afterId}` : '');
    return apiCall<{ 
      data: Message[]; 
      pagination: { 
        limit: number; 
        olderCursor?: string; 
        newerCursor?: string;
        hasOlder?: boolean;
        hasNewer?: boolean;
      } 
    }>(url).then(async (r) => ({ ...r, data: await crypt.decryptMsgs(r.data, roomId) }));
  },

  getMessagesAround: (
    roomId: string, 
    messageId: string, 
    limit = 40,
    direction: 'around' | 'forward' | 'backward' = 'around'
  ) =>
    apiCall<{ 
      data: Message[]; 
      pagination: { 
        limit: number; 
        olderCursor?: string; 
        newerCursor?: string;
        hasOlder: boolean;
        hasNewer: boolean;
      } 
    }>(`/messages/${roomId}/around/${messageId}?limit=${limit}&direction=${direction}`).then(
      async (r) => ({ ...r, data: await crypt.decryptMsgs(r.data, roomId) }),
    ),

  markRoomAsSeen: (roomId: string) =>
    apiCall<{
      roomId: string;
      user: { id: string; username: string; avatar_url?: string } | null;
      updatedMessages: Message[];
    }>(`/messages/${roomId}/read`, {
      method: 'POST',
    }).then(async (r) => ({ ...r, updatedMessages: await crypt.decryptMsgs(r.updatedMessages, roomId) })),

  markAsDelivered: (messageId: string) =>
    apiCall<Message>(`/messages/${messageId}/delivered`, {
      method: 'POST',
    }).then((m) => crypt.decryptMsg(m)),

  // Search is client-side over decrypted history (the server only sees ciphertext).
  searchMessages: async (roomId: string, query: string) => searchRoom(roomId, query),

  globalSearch: async (query: string) => {
    const rooms = await roomsApi.getRooms();
    const per = await Promise.all(
      rooms.map(async (room) =>
        (await searchRoom(String(room.id), query)).map((m) => ({ ...m, room }) as Message & { room: Room }),
      ),
    );
    return per.flat().sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, 100);
  },

  getPinnedMessages: (roomId: string) =>
    apiCall<Message[]>(`/messages/${roomId}/pinned`).then((ms) => crypt.decryptMsgs(ms, roomId)),

  sendMessage: async (roomId: string, content: string, replyToMessageId?: string, type: Message['type'] = 'text') =>
    apiCall<Message>(`/messages/${roomId}`, {
      method: 'POST',
      body: JSON.stringify({ ...(await crypt.encryptForRoom(roomId, content)), replyToMessageId, type }),
    }).then((m) => crypt.decryptMsg(m, roomId)),

  uploadImage: async (file: File): Promise<{ imageUrl: string }> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/messages/upload-image`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });

    if (response.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/auth/login';
      }
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Tải lên thất bại');
    }

    return response.json();
  },

  uploadVoice: async (blob: Blob): Promise<{ voiceUrl: string }> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', blob, 'voice.webm');

    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/messages/upload-voice`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });

    if (response.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/auth/login';
      }
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Tải lên thất bại');
    }

    return response.json();
  },

  uploadVideo: async (file: File): Promise<{ videoUrl: string }> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/messages/upload-video`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });

    if (response.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/auth/login';
      }
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Tải lên thất bại');
    }

    return response.json();
  },

  editMessage: async (messageId: string, content: string, roomId: string) =>
    apiCall<Message>(`/messages/${messageId}`, {
      method: 'PUT',
      body: JSON.stringify(await crypt.encryptForRoom(roomId, content)),
    }).then((m) => crypt.decryptMsg(m, roomId)),

  deleteMessage: (messageId: string) =>
    apiCall<void>(`/messages/${messageId}`, {
      method: 'DELETE',
    }),

  addReaction: (messageId: string, emoji: string) =>
    apiCall<any>(`/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }).then((m) => crypt.decryptMsg(m)),

  removeReaction: (reactionId: string) =>
    apiCall<any>(`/messages/reactions/${reactionId}`, {
      method: 'DELETE',
    }).then((m) => (m ? crypt.decryptMsg(m) : m)),

  pinMessage: (messageId: string) =>
    apiCall(`/messages/${messageId}/pin`, {
      method: 'POST',
    }),

  unpinMessage: (messageId: string) =>
    apiCall(`/messages/${messageId}/pin`, {
      method: 'DELETE',
    }),

  getMedia: (roomId: string) =>
    apiCall<Message[]>(`/messages/${roomId}/media`).then((ms) => crypt.decryptMsgs(ms, roomId)),

  getLinkPreview: (url: string) =>
    apiCall<{ url: string; title: string; description: string; image: string; siteName: string }>(
      `/messages/link-preview?url=${encodeURIComponent(url)}`,
    ),
};

// Friends API calls
export const friendsApi = {
  sendRequest: (userId: string) =>
    apiCall(`/friends/request/${userId}`, {
      method: 'POST',
    }),

  getPending: () =>
    apiCall('/friends/pending'),

  acceptRequest: (requestId: string) =>
    apiCall(`/friends/request/${requestId}/accept`, {
      method: 'PUT',
    }),

  rejectRequest: (requestId: string) =>
    apiCall(`/friends/request/${requestId}/reject`, {
      method: 'PUT',
    }),

  getFriendList: () =>
    apiCall('/friends/list'),

  checkFriend: (userId: string) =>
    apiCall<{ areFriends: boolean }>(`/friends/check/${userId}`),

  checkStatus: (userId: string) =>
    apiCall<{ isFriend: boolean; isPending: boolean }>(`/friends/status/${userId}`),

  removeFriend: (userId: string) =>
    apiCall<{ message: string }>(`/friends/${userId}`, {
      method: 'DELETE',
    }),
};

// ---- TeamSpeak-style servers (see docs/CONTRACT-TEAMSPEAK.md) ----
export type ServerRole = 'owner' | 'admin' | 'mod' | 'member';
export interface ServerInfo { id: string; name: string; owner_id: string; invite_code: string; created_at: string; my_role?: ServerRole; member_count?: number }
export interface Channel { id: string; server_id: string; parent_id: string | null; name: string; type: 'category' | 'text' | 'voice'; position: number; max_users: number; room_id: string | null }
export interface ServerMember { user: { id: string; username: string; avatar_url?: string }; role: ServerRole; nickname?: string | null }
export interface VoiceOccupant { user: { id: string; username: string; avatar_url?: string }; muted: boolean; deafened: boolean; server_muted: boolean; screen?: boolean }
export interface ServerDetail { server: ServerInfo; channels: Channel[]; members: ServerMember[]; voice: Record<string, VoiceOccupant[]> }
export interface PendingKey { user_id: string; public_key: string; version: number }

const json = (b: unknown) => JSON.stringify(b);
export const serversApi = {
  list: () => apiCall<ServerInfo[]>('/servers'),
  get: (id: string) => apiCall<ServerDetail>(`/servers/${id}`),
  // The server creates text-channel rooms without keys; the creating client bootstraps the v1 key (owner is the only member yet).
  create: async (name: string) => {
    const r = await apiCall<any>('/servers', { method: 'POST', body: json({ name }) });
    const detail = await apiCall<ServerDetail>(`/servers/${r.server?.id ?? r.id}`);
    for (const c of detail.channels) if (c.type === 'text' && c.room_id) await crypt.setupNewRoom(c.room_id, []);
    return r;
  },
  join: (invite_code: string) => apiCall<any>('/servers/join', { method: 'POST', body: json({ invite_code }) }),
  leave: (id: string) => apiCall(`/servers/${id}/leave`, { method: 'POST' }),
  rename: (id: string, name: string) => apiCall<ServerInfo>(`/servers/${id}`, { method: 'PUT', body: json({ name }) }),
  remove: (id: string) => apiCall(`/servers/${id}`, { method: 'DELETE' }),
  regenerateInvite: (id: string) => apiCall<any>(`/servers/${id}/invite/regenerate`, { method: 'POST' }),
  createChannel: async (id: string, d: { name: string; type: Channel['type']; parent_id?: string; max_users?: number }) => {
    const c = await apiCall<Channel>(`/servers/${id}/channels`, { method: 'POST', body: json(d) });
    if (c.type === 'text' && c.room_id) {
      const members = await apiCall<{ id: string }[]>(`/rooms/${c.room_id}/members`);
      await crypt.setupNewRoom(c.room_id, members.map((m) => m.id));
    }
    return c;
  },
  deleteChannel: (channelId: string) => apiCall(`/channels/${channelId}`, { method: 'DELETE' }),
  setRole: (id: string, userId: string, role: ServerRole) =>
    apiCall(`/servers/${id}/members/${userId}/role`, { method: 'PUT', body: json({ role }) }),
  kick: (id: string, userId: string) => apiCall(`/servers/${id}/members/${userId}`, { method: 'DELETE' }),
  ban: (id: string, user_id: string, reason?: string) => apiCall(`/servers/${id}/bans`, { method: 'POST', body: json({ user_id, reason }) }),
  unban: (id: string, userId: string) => apiCall(`/servers/${id}/bans/${userId}`, { method: 'DELETE' }),
  bans: (id: string) => apiCall<{ user_id: string; user?: { username: string }; reason?: string }[]>(`/servers/${id}/bans`),
  pendingKeys: (roomId: string) => apiCall<PendingKey[]>(`/rooms/${roomId}/pending-keys`),
};
