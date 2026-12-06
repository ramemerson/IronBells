# IronDeck

IronDeck is a lightweight workout routine builder, live sets/timers runner, and session log built with React, TypeScript, Express, and Drizzle ORM. It requires **no user accounts, no login server, no Firebase, and no AI API keys**.

Its **Import** tab uses **`compromise`** (NLP) and **`fuse.js`** (fuzzy exercise matching) to parse pasted workout notes and generate goal-based routines live as you type.

---

## Hosting Options

IronDeck works out of the box in three ways:

1. **Local hosting (no database required)** — Run directly with Node.js (saves routines and logs to a local JSON file at `./data/irondeck-data.json`) or host the built `dist/` folder as a static web app (saves to browser `localStorage`).
2. **Self-hosted with Docker + PostgreSQL** — Run the included `docker-compose.yml` to pair IronDeck with a persistent `postgres:17-alpine` container.
3. **Connect to an existing PostgreSQL database** — Point `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, and `SQL_PASSWORD` at any local or remote PostgreSQL server.

---

## 1. Run Locally (No Database Needed)

Requires **Node.js 20+** on macOS, Linux, or Windows.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

- No `.env` file or database setup is required.
- Your workouts and completed sessions are saved automatically to `./data/irondeck-data.json` on your machine, so any device on your local network visiting `http://<your-computer-ip>:3000` shares the same routines and history.
- To run a production build locally without a database:

```bash
npm run build
STORAGE_MODE=local NODE_ENV=production npm run start
```

### Static-Only Hosting (No Node Server)

If you want to host IronDeck on a static host (GitHub Pages, Netlify, Cloudflare Pages, Nginx, or a local file server):

```bash
npm install
npm run build
```

Deploy the generated `dist/` folder. When no `/api/v1/*` backend is present, IronDeck automatically stores routines and session logs in the browser's `localStorage` and still supports the full live runner, text importer, and JSON backup export/import.

---

## 2. Self-Host with Docker & PostgreSQL

The included `Dockerfile` and `docker-compose.yml` run two lightweight containers with zero external auth or API dependencies:

1. **`postgres`** (`postgres:17-alpine`): Stores `workouts`, `exercises`, and `workout_sessions` in a persistent Docker volume (`irondeck_pgdata`).
2. **`app`**: Serves the compiled React frontend (`dist/`) and Express `/api/v1/*` API on port `3000`.

### Prerequisites
- **Docker** (`24+`) and **Docker Compose** (`v2+`)

### Step 1 — Create `.env`

```bash
cp .env.example .env
```

Set your PostgreSQL passwords in `.env`:

```env
SQL_DB_NAME="irondeck"
SQL_ADMIN_USER="irondeck_admin"
SQL_ADMIN_PASSWORD="replace-with-a-strong-password"
SQL_USER="irondeck_admin"
SQL_PASSWORD="replace-with-a-strong-password"
```

### Step 2 — Build and Start Containers

```bash
docker compose up -d --build
```

Check container health:

```bash
docker compose ps
```

### Step 3 — Push the Database Schema

Create the PostgreSQL tables (`workouts`, `exercises`, `workout_sessions`) using Drizzle Kit:

```bash
docker compose exec app npx drizzle-kit push --config=src/db/drizzle.config.ts
```

Open `http://<your-server-ip>:3000` in your browser.

### Docker Without PostgreSQL (Single Container + Local File Volume)

If you want Docker without running PostgreSQL, build and run just the app image with a mounted data volume:

```bash
docker build -t irondeck .
docker run -d \
  --name irondeck \
  --restart unless-stopped \
  -p 3000:3000 \
  -e STORAGE_MODE=local \
  -e DATA_FILE=/app/data/irondeck-data.json \
  -v irondeck_data:/app/data \
  irondeck
```

---

## 3. Connect to an Existing PostgreSQL Database

To connect IronDeck to an existing local or hosted PostgreSQL database (Ubuntu/Debian Postgres, Homebrew Postgres, Neon, Supabase, RDS, etc.):

1. Create a database (for example, `irondeck`).
2. Copy `.env.example` to `.env` and fill in your connection values:
   ```env
   STORAGE_MODE="postgres"
   SQL_HOST="your-postgres-host"
   SQL_PORT="5432"
   SQL_DB_NAME="irondeck"
   SQL_USER="your-postgres-user"
   SQL_PASSWORD="your-postgres-password"
   SQL_SSL="false" # Set to "true" for managed cloud databases that require TLS
   ```
3. Push the schema and start the server:
   ```bash
   npm install
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   npm run build
   NODE_ENV=production npm run start
   ```

---

## 4. Database Migrations (Upgrading Existing Databases for Circuit Workouts)

If you already have an existing IronDeck PostgreSQL database from an earlier version, you need to add three columns to the `workouts` table to support **Circuit (Repeating Rounds)** workouts and between-round breaks:

| Table | Column | Type | Default | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `workouts` | `structure` | `text NOT NULL` | `'standard'` | `'standard'` (set-by-set) or `'circuit'` (repeating rounds) |
| `workouts` | `rounds_count` | `integer NOT NULL` | `1` | Number of times the circuit sequence repeats (`1`–`50`) |
| `workouts` | `round_rest_seconds` | `integer NOT NULL` | `0` | Optional timed rest break between circuit rounds (`0`–`600` sec) |

> **Note:** Standalone timed breaks reuse the existing `exercises.mode` column (`'sets' | 'timer' | 'break'`), so no table change is needed on `exercises`. If you run in local JSON file mode (`./data/irondeck-data.json`) or static browser mode (`localStorage`), existing routines upgrade automatically with no manual steps.

### Option A — Apply via Drizzle Kit (Recommended)

**Docker Compose:**
```bash
docker compose up -d --build
docker compose exec app npx drizzle-kit push --config=src/db/drizzle.config.ts
```

**Existing / External PostgreSQL:**
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

### Option B — Apply Directly via SQL (Non-Interactive / Idempotent)

Run this safe, idempotent SQL migration against your PostgreSQL database (existing workouts are preserved and default to `'standard'`):

```sql
ALTER TABLE "workouts"
  ADD COLUMN IF NOT EXISTS "structure" text NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS "rounds_count" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "round_rest_seconds" integer NOT NULL DEFAULT 0;
```

**One-line Docker Compose command:**
```bash
docker compose exec -T postgres psql -U irondeck_admin -d irondeck -c \
  "ALTER TABLE workouts ADD COLUMN IF NOT EXISTS structure text NOT NULL DEFAULT 'standard', ADD COLUMN IF NOT EXISTS rounds_count integer NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS round_rest_seconds integer NOT NULL DEFAULT 0;"
```

### Verify the Migration

Confirm the new columns exist on `workouts`:

```bash
docker compose exec -T postgres psql -U irondeck_admin -d irondeck -c "\d workouts"
```

You should see `structure`, `rounds_count`, and `round_rest_seconds` listed alongside `id`, `title`, and `description`.

---

## 5. Environment Variables Reference

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | Port the Express server listens on |
| `STORAGE_MODE` | `auto` | `auto` (use PostgreSQL if configured & reachable, else local JSON file), `local` (always local JSON file), or `postgres` (always PostgreSQL) |
| `DATA_FILE` | `./data/irondeck-data.json` | File path used when running in local JSON file mode |
| `SQL_HOST` | *(empty)* | PostgreSQL hostname or Unix socket path |
| `SQL_PORT` | `5432` | PostgreSQL port |
| `SQL_DB_NAME` | `irondeck` | PostgreSQL database name |
| `SQL_USER` | `irondeck_admin` | Runtime PostgreSQL username |
| `SQL_PASSWORD` | *(empty)* | Runtime PostgreSQL password |
| `SQL_ADMIN_USER` | falls back to `SQL_USER` | Admin username for `drizzle-kit push` |
| `SQL_ADMIN_PASSWORD` | falls back to `SQL_PASSWORD` | Admin password for `drizzle-kit push` |
| `SQL_SSL` | `false` | Set to `true` to enable TLS connections to remote PostgreSQL |

---

## 6. HTTPS, Backups & Mobile Usage

### Put Behind HTTPS (Recommended for Mobile)
Mobile browsers require **HTTPS** (or `localhost`) for the **Screen Wake Lock API** (keeps your phone screen awake during live workouts) and Home Screen installs. A minimal **Caddy** reverse proxy provisions Let's Encrypt TLS automatically:

```caddyfile
workouts.yourdomain.com {
    reverse_proxy localhost:3000
}
```

### Common Docker Operations
- **View logs**: `docker compose logs -f app`
- **Update & rebuild**:
  ```bash
  git pull
  docker compose up -d --build
  docker compose exec app npx drizzle-kit push --config=src/db/drizzle.config.ts
  ```
- **Dump PostgreSQL backup**:
  ```bash
  docker compose exec -T postgres pg_dump -U irondeck_admin irondeck > irondeck-backup-$(date +%F).sql
  ```
- **Restore PostgreSQL backup**:
  ```bash
  cat irondeck-backup-2026-01-01.sql | docker compose exec -T postgres psql -U irondeck_admin -d irondeck
  ```

### Features & Mobile Install
- **Standard & Circuit Workouts**: Build set-by-set routines or **Circuit (Repeating Rounds)** sequences with optional between-exercise breaks, between-round breaks, and standalone **Timed Break** steps.
- **Live Runner**: Drift-free countdown gauges with synthesized audio cues, `+15s` / `Skip Break` rest controls, round jump selectors, and single-thumb completion controls.
- **Zero-API-Key Import Tab**: Paste shorthand or natural notes (`5x1 Kettlebell squat`, `pushup 10, dips 10, squat 10 repeat 5 times`, `30s break`, `60s rest between rounds`) or enter a training goal (`20 min dumbbell upper body`) and shuffle exercises before saving.
- **History Calendar & Portable Backup**: Track active workout days on a GitHub-style contribution calendar (click any day to filter logs) and export/import full JSON backups from the **History** tab.
- **Custom Appearance**: Switch between Grid and List views on the Routines tab, toggle pure-black Dark Mode or Light Mode, and customize the button highlight color from **Settings**.
- **Mobile Home Screen Install**:
  - **iOS Safari**: Share → **Add to Home Screen**
  - **Android Chrome**: Menu (`⋮`) → **Add to Home screen** / **Install app**
