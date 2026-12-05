# IronDeck

IronDeck is a lightweight, offline-first workout routine builder and live workout runner built with React, TypeScript, Vite, and Tailwind CSS. It stores all routines and completed session logs directly on the device using IndexedDB (with an automatic `localStorage` fallback) behind a swappable repository interface, making it easy to run on desktop browsers, mobile browsers, static web hosts, or native mobile/desktop wrappers.

---

## Prerequisites

- **Node.js** `20.x` or newer
- **npm** `10.x` or newer (bundled with Node.js)

No external database, cloud account, or environment secrets are required.

---

## 1. Local Development (macOS, Linux, Windows)

Clone or download the project, install dependencies, and start the development server:

```bash
npm install
npm run dev
```

The app runs on `http://localhost:3000` and listens on `0.0.0.0` so phones on the same Wi-Fi network can open it via your computer's local IP (for example, `http://192.168.1.42:3000`).

### Useful Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start the local Vite development server on port `3000` |
| `npm run build` | Build the production static bundle into `dist/` |
| `npm run preview` | Preview the production `dist/` build locally |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |

---

## 2. Static Web Hosting (Recommended for Cross-Device Use)

Because IronDeck has no backend server dependency, hosting the `dist/` folder on any HTTPS static host is the fastest way to use it across both desktop and mobile devices. Serving over **HTTPS** also enables the browser **Screen Wake Lock API** so your phone screen stays awake during workouts.

Build the production bundle:

```bash
npm run build
```

Upload or connect your repository to any static host with these settings:

- **Build command**: `npm run build`
- **Publish / output directory**: `dist`

Compatible hosts include **Cloudflare Pages**, **Vercel**, **Netlify**, **GitHub Pages**, or any **Nginx / Caddy** static server.

### Example: Self-Hosted Static Server (Docker + Nginx)

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

```bash
docker build -t irondeck .
docker run -p 8080:80 irondeck
```

---

## 3. Mobile Setup (iOS & Android Browsers)

You can use IronDeck like a native gym app directly from your mobile browser once hosted over HTTPS:

### iOS (Safari)
1. Open your deployed IronDeck URL in **Safari**.
2. Tap the **Share** button.
3. Select **Add to Home Screen**, then tap **Add**.
4. Launch IronDeck from your Home Screen.

### Android (Chrome)
1. Open your deployed IronDeck URL in **Chrome**.
2. Tap the **⋮** menu in the top-right corner.
3. Select **Add to Home screen** (or **Install app**).
4. Launch IronDeck from your app drawer or Home Screen.

> **Mobile notes**:
> - **Audio cues**: Synthesized via the Web Audio API and unlock automatically on your first button tap (`Start Timer`, `Complete Set`, or `Sound On`). Make sure your phone's hardware silent switch / media volume is turned up.
> - **Screen Wake Lock**: Automatically keeps the screen awake during active workouts when served over HTTPS (or `localhost`).

---

## 4. Native Mobile Packaging (Capacitor — iOS & Android)

If you want to package IronDeck as an installable iOS (`.ipa`) or Android (`.apk` / `.aab`) app, wrap the `dist/` build with **Capacitor**:

```bash
npm install @capacitor/core
npm install -D @capacitor/cli
npx cap init IronDeck com.example.irondeck --web-dir dist
npm run build
```

### Add Android
Requires **Android Studio** and the Android SDK:

```bash
npm install @capacitor/android
npx cap add android
npx cap sync android
npx cap open android
```

### Add iOS
Requires **macOS** with **Xcode** and **CocoaPods**:

```bash
npm install @capacitor/ios
npx cap add ios
npx cap sync ios
npx cap open ios
```

After making code changes, rebuild and sync with:

```bash
npm run build && npx cap sync
```

---

## 5. Native Desktop Packaging (Tauri or Electron)

### Lightweight Option: Tauri (macOS, Windows, Linux)
Requires the [Rust toolchain](https://rustup.rs/):

```bash
npm install -D @tauri-apps/cli
npx tauri init
```

When prompted by `tauri init`:
- **Frontend assets location (`frontendDist`)**: `../dist`
- **Dev server URL (`devUrl`)**: `http://localhost:3000`
- **Before dev command**: `npm run dev`
- **Before build command**: `npm run build`

Run or package the native desktop app:

```bash
npx tauri dev
npx tauri build
```

---

## 6. On-Device Storage & Cross-Platform Reuse

### How Storage Works
- **Primary store**: Native browser **IndexedDB** (`irondeck_db`, schema version `1`) with `workouts` and `sessions` object stores.
- **Fallback store**: Automatic `localStorage` fallback if IndexedDB is unavailable in a restricted browser environment.
- **Swappable Repository Architecture**: All UI components interact exclusively with the async `WorkoutRepository` contract in `src/storage/repository.ts`. To plug in a native SQLite database (e.g., `@capacitor-community/sqlite` or Tauri SQL) or a cloud sync backend later, implement `WorkoutRepository` and return it from `getWorkoutRepository()` without modifying any UI code.

### Moving Data Between Desktop and Mobile
Because data is stored locally per device, use the built-in transfer utility to move routines and history between devices:

1. Open the **History** tab and scroll to **Device Backup & Transfer**.
2. Click **Export Backup** to download a lightweight `irondeck-backup-YYYY-MM-DD.json` file.
3. Transfer that file to your other device (AirDrop, email, cloud drive, or cable).
4. On the target device, open **History**, choose **Merge** (keep existing data and add/update from the file) or **Replace**, and click **Import Backup**.
