// Socket.io-shaped shim over a native WebSocket. Frames: JSON {e, d}. Endpoint: /ws?token=<JWT>.
import { transformIn, transformOut } from '@/lib/chatCrypto';

type Handler = (...args: any[]) => void;

class WsShim {
  auth: { token?: string | null } = {};
  connected = false;
  id: string | undefined;

  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wantOpen = false;
  private outbox: string[] = [];
  private inQueue: Promise<void> = Promise.resolve();
  private outQueue: Promise<void> = Promise.resolve();

  on(e: string, h: Handler) {
    if (!this.handlers.has(e)) this.handlers.set(e, new Set());
    this.handlers.get(e)!.add(h);
    return this;
  }

  off(e: string, h?: Handler) {
    if (!h) this.handlers.delete(e);
    else this.handlers.get(e)?.delete(h);
    return this;
  }

  emit(e: string, d?: unknown) {
    // Outbound frames may need async encryption; the queue keeps send order.
    this.outQueue = this.outQueue
      .then(async () => this.send(JSON.stringify({ e, d: await transformOut(e, d) })))
      .catch((err) => this.dispatch('error', { message: err?.message || String(err) }));
    return this;
  }

  connect() {
    this.wantOpen = true;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return this;
    const token = this.auth.token ?? (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
    if (!token) return this;
    const base = (process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:3001').replace(/^http/, 'ws').replace(/\/$/, '');
    const ws = new WebSocket(`${base}/ws?token=${encodeURIComponent(token)}`);
    this.ws = ws;
    // The server authenticates asynchronously after the socket opens and drops frames sent before
    // that, so "connected" means the server's `connected` frame arrived, not just the TCP/WS open.
    ws.onmessage = (ev) => {
      try {
        const { e, d } = JSON.parse(String(ev.data));
        if (e === 'connected' && !this.connected) {
          this.attempt = 0;
          this.connected = true;
          this.id = Math.random().toString(36).slice(2);
          this.outbox.splice(0).forEach((f) => ws.send(f));
          this.dispatch('connect');
        }
        this.inQueue = this.inQueue
          .then(async () => this.dispatch(e, await transformIn(e, d)))
          .catch((err) => console.error('[WS] handler error', e, err));
      } catch {
        /* ignore malformed frame */
      }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      const was = this.connected;
      this.connected = false;
      this.id = undefined;
      if (was) this.dispatch('disconnect', ev.code === 4401 ? 'unauthorized' : 'transport close');
      if (this.wantOpen && ev.code !== 4401) this.schedule();
    };
    ws.onerror = () => {};
    return this;
  }

  disconnect() {
    this.wantOpen = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.outbox = [];
    const ws = this.ws;
    if (ws) {
      const was = this.connected;
      this.ws = null;
      this.connected = false;
      this.id = undefined;
      ws.close(1000);
      if (was) this.dispatch('disconnect', 'io client disconnect');
    }
    return this;
  }

  private send(frame: string) {
    if (this.connected && this.ws) this.ws.send(frame);
    else this.outbox.push(frame);
  }

  private schedule() {
    if (this.timer) return;
    const delay = Math.min(1000 * 2 ** this.attempt++, 15000) * (0.5 + Math.random() / 2);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.wantOpen) this.connect();
    }, delay);
  }

  private dispatch(e: string, d?: unknown) {
    this.handlers.get(e)?.forEach((h) => {
      try {
        h(d);
      } catch (err) {
        console.error('[WS] listener error', e, err);
      }
    });
  }
}

let socket: WsShim | null = null;

export function getSocket() {
  return (socket ??= new WsShim());
}

export function clearSocketAuth() {
  if (!socket) return;
  socket.auth = {};
  socket.disconnect();
}
