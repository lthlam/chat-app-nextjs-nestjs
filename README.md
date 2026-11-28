# 🌌 Chat App

A modern, real-time messaging platform built with **ElysiaJS (Bun)**, **Next.js**, and native WebSockets. Designed for speed, scalability, and a premium user experience.

🔗 **Live Demo**: [https://chat-app-nextjs-nestjs.vercel.app/](https://chat-app-nextjs-nestjs.vercel.app/)

---

## 🛠️ Tech Stack

### Backend (`/be-elysia`)
- **Core**: [ElysiaJS](https://elysiajs.com/) on [Bun](https://bun.sh/)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **ORM**: [TypeORM](https://typeorm.io/)
- **Database**: [PostgreSQL](https://www.postgresql.org/)
- **Real-time**: native WebSockets (Elysia)
- **Auth**: [JWT](https://jwt.io/) with [Passport.js](https://www.passportjs.org/)
- **Security**: [Helmet](https://helmetjs.github.io/), [Throttler](https://docs.nestjs.com/security/rate-limiting) (Rate Limiting)
- **Media**: [Cloudinary](https://cloudinary.com/) (Cloud Storage)
- **WebRTC**: [Metered.ca](https://www.metered.ca/) (TURN/STUN Servers)
- **Documentation**: [Swagger / OpenAPI](https://swagger.io/)

### Frontend (`/fe`)
- **Framework**: [Next.js 15+](https://nextjs.org/) (App Router)
- **UI Library**: [React 19](https://react.dev/)
- **Styling**: [Tailwind CSS 4](https://tailwindcss.com/)
- **State Management**: [Zustand](https://zustand-demo.pmnd.rs/)
- **Animations**: [Framer Motion](https://www.framer.com/motion/)
- **Icons**: [Lucide React](https://lucide.dev/)
- **Real-time**: native WebSocket

---

## ✨ Features

- 🔐 **Secure Authentication**: JWT-based login and registration.
- 💬 **Real-time Messaging**: Instant message delivery via WebSockets.
- 📁 **Chat Rooms**: Create, join, and manage group or private conversations.
- 👥 **Friend System**: Search users, send friend requests, and manage social connections.
- 📞 **Audio & Video Calls**: High-quality real-time communication powered by WebRTC.
- 🎞️ **Media Support**: Share images, videos, and voice messages in chats.
- 📱 **Responsive Design**: Optimized for both desktop and mobile devices.

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v18+)
- PostgreSQL
- Docker (optional, for containerized setup)

### 1. Clone the repository
```bash
git clone <repository-url>
cd chat-app-nextjs-nestjs
```

### 2. Environment Setup
Create environment files based on the structure:
- Root: `.env`
- Backend: `be-elysia/.env`
- Frontend: `fe/.env.local`

### 3. Installation
```bash
(cd be-elysia && bun install)
(cd fe && npm install)
```

### 4. Database Initialization
Before starting the app for the first time, you must install the required PostgreSQL extensions and functions (especially for search functionality):
```bash
cd be-elysia
bun run db:init
```

### 5. Running the application
```bash
(cd be-elysia && bun run dev)   # http://localhost:3001
(cd fe && npm run dev)           # http://localhost:3000
```
Open the app via `localhost` (E2EE needs a secure context; plain `http://<LAN-IP>` won't work).

---

## 🐳 Docker Deployment

Deploy the entire stack (PostgreSQL + ElysiaJS + Next.js) using Docker Compose:

```bash
docker-compose up --build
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
├── docs/               # System & API Documentation
├── docker-compose.yml  # Local deployment orchestration
```
