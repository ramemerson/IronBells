# IronDeck

IronDeck is a lightweight workout routine builder, live sets/timers runner, and training log built with React, TypeScript, Express, Drizzle ORM, PostgreSQL, Firebase Authentication (Google Sign-In), and Gemini text-to-routine parsing.

---

## Architecture Overview

- **Frontend (Mobile & Desktop)**: Responsive React + Vite SPA with retro sci-fi grunge styling, drift-free wall-clock timers, synthesized Web Audio countdown cues, Screen Wake Lock, and an **Import** tab that builds structured sets/timers routines from any pasted workout description or goal.
- **Backend (`/api/v1/*`)**: Lightweight Express server (`server.ts`) verifying Firebase ID tokens (`Authorization: Bearer <token>`), enforcing per-user ownership on all database queries, and running server-side Gemini (`gemini-4-hydrogen`) routine parsing.
- **Database (PostgreSQL + Drizzle ORM)**: Normalized `users`, `workouts`, `exercises`, and `workout_sessions` tables defined in `src/db/schema.ts`. Connects via `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME`, so it works identically with a **self-hosted PostgreSQL Docker container** or **Cloud SQL for PostgreSQL**.

---

## 1. Self-Hosting with Docker & PostgreSQL

The included `Dockerfile` and `docker-compose.yml` spin up two lightweight containers on your server (Linux VPS, home server, macOS, or Windows with Docker Desktop):

1. **`postgres`** (`postgres:16-alpine`): Stores all users, routines, exercises, and completed workout logs in a persistent Docker volume (`irondeck_pgdata`).
2. **`app`**: Serves both the compiled React frontend (`dist/`) and the Express `/api/v1/*` API on port `3000`.

### Prerequisites
- **Docker** (`24+`) and **Docker Compose** (`v2+`)
- A **Firebase project** with **Authentication → Google Sign-In** enabled
- A **`GEMINI_API_KEY`** from Google AI Studio (used by the **Import** tab to parse workout descriptions into structured routines)

### Step 1 — Configure Firebase Auth for Your Domain
1. In the [Firebase Console](https://console.firebase.google.com/), open your project and go to **Authentication → Sign-in method** and ensure **Google** is enabled.
2. Go to **Authentication → Settings → Authorized domains** and add your self-hosted domain or IP (e.g. `workouts.yourdomain.com`; `localhost` is already allowed by default).
3. Put your Firebase web app configuration into `firebase-applet-config.json` in the project root:
   ```json
   {
     "projectId": "your-firebase-project-id",
     "appId": "your-firebase-app-id",
     "apiKey": "your-firebase-web-api-key",
     "authDomain": "your-firebase-project-id.firebaseapp.com"
   }
   ```

### Step 2 — Create `.env`
Copy the template and set strong database passwords plus your Gemini API key:

```bash
cp .env.example .env
```

Edit `.env`:

```env
GEMINI_API_KEY="your-gemini-api-key"
APP_URL="https://workouts.yourdomain.com"

# Docker Compose automatically connects the app container to SQL_HOST=postgres
SQL_DB_NAME="irondeck"
SQL_ADMIN_USER="irondeck_admin"
SQL_ADMIN_PASSWORD="replace-with-a-strong-password"
SQL_USER="irondeck_admin"
SQL_PASSWORD="replace-with-a-strong-password"
```

> **Tip**: For single-server Docker self-hosting, `SQL_USER` and `SQL_ADMIN_USER` can use the same PostgreSQL role and password. If you want separate least-privilege runtime credentials, create a read/write-only role inside PostgreSQL and set `SQL_USER` / `SQL_PASSWORD` to it.

### Step 3 — Start the Containers
Build and start PostgreSQL and IronDeck in detached mode:

```bash
docker compose up -d --build
```

Verify both containers are healthy:

```bash
docker compose ps
```

### Step 4 — Push the Database Schema
Create the PostgreSQL tables (`users`, `workouts`, `exercises`, `workout_sessions`) using Drizzle Kit:

```bash
docker compose exec app npx drizzle-kit push --config=src/db/drizzle.config.ts
```

Open `http://<your-server-ip>:3000` in your browser and sign in with Google.

### Step 5 — Put Behind HTTPS (Recommended for Mobile)
Mobile browsers require **HTTPS** (or `localhost`) for the **Screen Wake Lock API** (keeps your phone screen awake during workouts) and clean Home Screen installs. A minimal **Caddy** reverse proxy automatically provisions Let's Encrypt TLS certificates:

```caddyfile
workouts.yourdomain.com {
    reverse_proxy localhost:3000
}
```

### Common Docker Operations

- **View logs**:
  ```bash
  docker compose logs -f app
  docker compose logs -f postgres
  ```
- **Update & rebuild after code changes**:
  ```bash
  git pull
  docker compose up -d --build
  docker compose exec app npx drizzle-kit push --config=src/db/drizzle.config.ts
  ```
- **Backup PostgreSQL database to a SQL dump**:
  ```bash
  docker compose exec -T postgres pg_dump -U irondeck_admin irondeck > irondeck-backup-$(date +%F).sql
  ```
- **Restore PostgreSQL database from a SQL dump**:
  ```bash
  cat irondeck-backup-2026-01-01.sql | docker compose exec -T postgres psql -U irondeck_admin -d irondeck
  ```
- **Stop containers (keeps database volume intact)**:
  ```bash
  docker compose down
  ```

---

## 2. Local Development (macOS, Linux, Windows)

Requires **Node.js 20+**. You can run just the PostgreSQL Docker container locally while running the Node dev server directly:

```bash
cp .env.example .env
# Set SQL_HOST="localhost" and passwords in .env
docker compose up -d postgres
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run dev
```

The Express + Vite development server starts on `http://localhost:3000`.

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start the full-stack Express + Vite dev server on port `3000` |
| `npm run build` | Compile the production React bundle into `dist/` |
| `npm run start` | Start the production server (`NODE_ENV=production`) |
| `npm run lint` | Run TypeScript type checks (`tsc --noEmit`) |

---

## 3. Using IronDeck on Mobile & Desktop

- **Routines & Live Runner**: Create routines with rep-based **Sets** or timed **Timer** exercises, run them live with drift-free countdowns, synthesized audio beeps, rest timers (`+15s`, `Skip Rest`), and manual set check-offs.
- **Import Tab**: Paste any workout description, training notes, or brief goal (e.g., `"4x10 goblet squats 75s rest, 3x45s forearm plank 30s rest"`) to build a structured routine automatically, then save or tweak it in the Routine Builder.
- **Mobile Home Screen Install**:
  - **iOS Safari**: Open your HTTPS IronDeck URL → **Share** → **Add to Home Screen**.
  - **Android Chrome**: Open your HTTPS IronDeck URL → **⋮** → **Add to Home screen** / **Install app**.
- **JSON Profile Backup**: Open the **History** tab at any time to download or re-import a portable `.json` backup of all your routines and completed sessions.
