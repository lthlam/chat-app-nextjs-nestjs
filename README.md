# 🌌 Chat App

A modern, real-time messaging platform built with **ElysiaJS (Bun)**, **Next.js**, and native WebSockets. Designed for speed, scalability, and a premium user experience.

🔗 **Live Demo**: [https://chat-app-nextjs-nestjs.vercel.app/](https://chat-app-nextjs-nestjs.vercel.app/)

---

## 🛠️ Tech Stack

### Backend (`/be-elysia`)
- **Core**: [ElysiaJS](https://elysiajs.com/) on [Bun](https://bun.sh/), TypeScript
- **ORM**: [Drizzle](https://orm.drizzle.team/) + [PostgreSQL](https://www.postgresql.org/) (SQL migrations in `migrations/`)
- **Real-time**: native WebSockets (`/ws?token=<JWT>`, frames `{"e": event, "d": payload}`)
- **Auth**: JWT (`@elysiajs/jwt`) with per-IP rate limiting on `/auth/*`
- **Media**: [Cloudinary](https://cloudinary.com/) (or local `uploads/`)
- **WebRTC**: [Metered.ca](https://www.metered.ca/) (TURN/STUN)

### Frontend (`/fe`)
- **Framework**: [Next.js 16](https://nextjs.org/) (App Router), [React 19](https://react.dev/)
- **UI**: [Tailwind CSS 4](https://tailwindcss.com/) + [Astryx](https://github.com/meta/astryx) design system
- **State**: [Zustand](https://zustand-demo.pmnd.rs/)
- **Animations**: [Framer Motion](https://www.framer.com/motion/)
- **Icons**: [Lucide React](https://lucide.dev/)

---

## ✨ Features

- 🔐 **Secure Authentication**: JWT-based login and registration.
- 🔒 **End-to-End Encryption**: messages are encrypted client-side; the server only stores ciphertext (key rotation on member changes). See limits in [`be-elysia/README.md`](be-elysia/README.md).
- 🖥️ **TeamSpeak-style Servers**: servers with text/voice channels, roles (owner/admin/mod/member), invite codes, kick/ban, voice move/mute, screen sharing.
- 💬 **Real-time Messaging**: Instant message delivery via WebSockets.
- 📁 **Chat Rooms**: Create, join, and manage group or private conversations.
- 👥 **Friend System**: Search users, send friend requests, and manage social connections.
- 📞 **Audio & Video Calls**: High-quality real-time communication powered by WebRTC.
- 🎞️ **Media Support**: Share images, videos, and voice messages in chats.
- 📱 **Responsive Design**: Optimized for both desktop and mobile devices.

---

## 🚀 Getting Started

### Prerequisites
- [Bun](https://bun.sh/) (backend) and Node.js 20+ (frontend)
- PostgreSQL
- Docker (optional, for containerized setup)

### 1. Clone the repository
```bash
git clone <repository-url>
cd <repo-dir>
```

### 2. Environment Setup
```bash
cp be-elysia/.env.example be-elysia/.env   # DATABASE_URL, JWT_SECRET, CLOUDINARY_*, METERED_TURN_*
```
Frontend `fe/.env.local`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` (default `http://localhost:3001`).

### 3. Installation
```bash
(cd be-elysia && bun install)
(cd fe && npm install)
```

### 4. Database Initialization
Apply all (idempotent) SQL migrations before the first run:
```bash
cd be-elysia
bun run db:init
```

### 5. Running the application
```bash
(cd be-elysia && bun run dev)   # http://localhost:3001
(cd fe && npm run dev)           # http://localhost:3000
(cd be-elysia && bun test)       # backend tests, needs Postgres (TEST_DATABASE_URL)
```
Open the app via `localhost` (E2EE needs a secure context; plain `http://<LAN-IP>` won't work).

---

## 🐳 Docker Deployment

Deploy the entire stack (PostgreSQL + ElysiaJS + Next.js) using Docker Compose:

```bash
docker compose up --build
```

The services will be available at:
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:3001`

---

## 📂 Project Structure

```text
.
├── be-elysia/          # Bun + ElysiaJS backend
├── fe/                 # Next.js Frontend source code
├── docs/               # API contracts (CONTRACT*.md) & UI redesign notes
├── docker-compose.yml  # Local deployment orchestration
```
