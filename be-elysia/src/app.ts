import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { errors, auth as authPlugin, env } from './core';
import { auth } from './modules/auth';
import { usersModule } from './modules/users';
import { friends } from './modules/friends';
import { roomsModule } from './modules/rooms';
import { messagesModule } from './modules/messages';
import { serversModule } from './modules/servers';
import { wsModule } from './modules/ws';

export const app = new Elysia()
  .use(errors)
  .use(cors({ origin: true, credentials: true }))
  .get('/', () => 'Hello World!')
  .get('/uploads/:name', ({ params }) => (/^[\w-]+(\.[a-z0-9]{1,5})?$/i.test(params.name) ? Bun.file(`uploads/${params.name}`) : new Response(null, { status: 404 }))) // temporary, see messages.ts
  .use(auth)
  .use(usersModule)
  .use(friends)
  .use(roomsModule)
  .use(messagesModule)
  .use(serversModule)
  .use(new Elysia({ prefix: '/webrtc' }).use(authPlugin).get('/ice-servers', () => {
    const credential = { username: process.env.METERED_TURN_USERNAME, credential: process.env.METERED_TURN_CREDENTIAL };
    // browsers reject turn: entries without credentials, so only offer TURN when configured
    const turn = credential.username && credential.credential
      ? ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp', 'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp']
        .map((urls) => ({ urls, ...credential }))
      : [];
    return [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.relay.metered.ca:80' }, ...turn];
  }))
  .use(wsModule);
