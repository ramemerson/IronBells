import { BackupPayload, Workout, WorkoutSession } from '../domain/types';

/**
 * Platform-agnostic async repository interface.
 * UI components and hooks talk exclusively to this contract, making it trivial
 * to swap in native SQLite (Capacitor/React Native) or a remote sync adapter later.
 */
export interface WorkoutRepository {
  readonly driverName: 'indexeddb' | 'localstorage';
  listWorkouts(): Promise<Workout[]>;
  getWorkout(id: string): Promise<Workout | null>;
  saveWorkout(workout: Workout): Promise<Workout>;
  deleteWorkout(id: string): Promise<void>;
  listSessions(): Promise<WorkoutSession[]>;
  saveSession(session: WorkoutSession): Promise<WorkoutSession>;
  deleteSession(id: string): Promise<void>;
  exportBackup(): Promise<BackupPayload>;
  importBackup(payload: BackupPayload, mode?: 'merge' | 'replace'): Promise<void>;
}

const DB_NAME = 'irondeck_db';
const DB_VERSION = 1;
const STORE_WORKOUTS = 'workouts';
const STORE_SESSIONS = 'sessions';

function sortWorkoutsDesc(items: Workout[]): Workout[] {
  return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function sortSessionsDesc(items: WorkoutSession[]): WorkoutSession[] {
  return [...items].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

class IndexedDbWorkoutRepository implements WorkoutRepository {
  readonly driverName = 'indexeddb' as const;
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_WORKOUTS)) {
            const workoutsStore = db.createObjectStore(STORE_WORKOUTS, { keyPath: 'id' });
            workoutsStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
            const sessionsStore = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
            sessionsStore.createIndex('completedAt', 'completedAt', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          this.dbPromise = null;
          reject(req.error ?? new Error('Failed to open on-device database'));
        };
      });
    }
    return this.dbPromise;
  }

  async listWorkouts(): Promise<Workout[]> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_WORKOUTS, 'readonly');
    const items = await requestToPromise<Workout[]>(tx.objectStore(STORE_WORKOUTS).getAll());
    return sortWorkoutsDesc(items);
  }

  async getWorkout(id: string): Promise<Workout | null> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_WORKOUTS, 'readonly');
    const item = await requestToPromise<Workout | undefined>(tx.objectStore(STORE_WORKOUTS).get(id));
    return item ?? null;
  }

  async saveWorkout(workout: Workout): Promise<Workout> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_WORKOUTS, 'readwrite');
    tx.objectStore(STORE_WORKOUTS).put(workout);
    await transactionDone(tx);
    return workout;
  }

  async deleteWorkout(id: string): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_WORKOUTS, 'readwrite');
    tx.objectStore(STORE_WORKOUTS).delete(id);
    await transactionDone(tx);
  }

  async listSessions(): Promise<WorkoutSession[]> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const items = await requestToPromise<WorkoutSession[]>(tx.objectStore(STORE_SESSIONS).getAll());
    return sortSessionsDesc(items);
  }

  async saveSession(session: WorkoutSession): Promise<WorkoutSession> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(session);
    await transactionDone(tx);
    return session;
  }

  async deleteSession(id: string): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).delete(id);
    await transactionDone(tx);
  }

  async exportBackup(): Promise<BackupPayload> {
    const [workouts, sessions] = await Promise.all([this.listWorkouts(), this.listSessions()]);
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      workouts,
      sessions,
    };
  }

  async importBackup(payload: BackupPayload, mode: 'merge' | 'replace' = 'merge'): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction([STORE_WORKOUTS, STORE_SESSIONS], 'readwrite');
    const workoutStore = tx.objectStore(STORE_WORKOUTS);
    const sessionStore = tx.objectStore(STORE_SESSIONS);

    if (mode === 'replace') {
      workoutStore.clear();
      sessionStore.clear();
    }

    for (const workout of payload.workouts) {
      workoutStore.put(workout);
    }
    for (const session of payload.sessions) {
      sessionStore.put(session);
    }

    await transactionDone(tx);
  }
}

const LS_WORKOUTS_KEY = 'irondeck.workouts.v1';
const LS_SESSIONS_KEY = 'irondeck.sessions.v1';

class LocalStorageWorkoutRepository implements WorkoutRepository {
  readonly driverName = 'localstorage' as const;

  private readJson<T>(key: string): T[] {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeJson<T>(key: string, items: T[]): void {
    window.localStorage.setItem(key, JSON.stringify(items));
  }

  async listWorkouts(): Promise<Workout[]> {
    return sortWorkoutsDesc(this.readJson<Workout>(LS_WORKOUTS_KEY));
  }

  async getWorkout(id: string): Promise<Workout | null> {
    const items = this.readJson<Workout>(LS_WORKOUTS_KEY);
    return items.find((w) => w.id === id) ?? null;
  }

  async saveWorkout(workout: Workout): Promise<Workout> {
    const items = this.readJson<Workout>(LS_WORKOUTS_KEY);
    const idx = items.findIndex((w) => w.id === workout.id);
    if (idx >= 0) {
      items[idx] = workout;
    } else {
      items.push(workout);
    }
    this.writeJson(LS_WORKOUTS_KEY, items);
    return workout;
  }

  async deleteWorkout(id: string): Promise<void> {
    const items = this.readJson<Workout>(LS_WORKOUTS_KEY).filter((w) => w.id !== id);
    this.writeJson(LS_WORKOUTS_KEY, items);
  }

  async listSessions(): Promise<WorkoutSession[]> {
    return sortSessionsDesc(this.readJson<WorkoutSession>(LS_SESSIONS_KEY));
  }

  async saveSession(session: WorkoutSession): Promise<WorkoutSession> {
    const items = this.readJson<WorkoutSession>(LS_SESSIONS_KEY);
    const idx = items.findIndex((s) => s.id === session.id);
    if (idx >= 0) {
      items[idx] = session;
    } else {
      items.push(session);
    }
    this.writeJson(LS_SESSIONS_KEY, items);
    return session;
  }

  async deleteSession(id: string): Promise<void> {
    const items = this.readJson<WorkoutSession>(LS_SESSIONS_KEY).filter((s) => s.id !== id);
    this.writeJson(LS_SESSIONS_KEY, items);
  }

  async exportBackup(): Promise<BackupPayload> {
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      workouts: await this.listWorkouts(),
      sessions: await this.listSessions(),
    };
  }

  async importBackup(payload: BackupPayload, mode: 'merge' | 'replace' = 'merge'): Promise<void> {
    if (mode === 'replace') {
      this.writeJson(LS_WORKOUTS_KEY, payload.workouts);
      this.writeJson(LS_SESSIONS_KEY, payload.sessions);
      return;
    }

    const existingWorkouts = new Map(this.readJson<Workout>(LS_WORKOUTS_KEY).map((w) => [w.id, w]));
    for (const w of payload.workouts) existingWorkouts.set(w.id, w);
    this.writeJson(LS_WORKOUTS_KEY, Array.from(existingWorkouts.values()));

    const existingSessions = new Map(this.readJson<WorkoutSession>(LS_SESSIONS_KEY).map((s) => [s.id, s]));
    for (const s of payload.sessions) existingSessions.set(s.id, s);
    this.writeJson(LS_SESSIONS_KEY, Array.from(existingSessions.values()));
  }
}

let cachedRepoPromise: Promise<WorkoutRepository> | null = null;

export async function getWorkoutRepository(): Promise<WorkoutRepository> {
  if (!cachedRepoPromise) {
    cachedRepoPromise = (async () => {
      if (typeof window !== 'undefined' && 'indexedDB' in window) {
        const idbRepo = new IndexedDbWorkoutRepository();
        try {
          await idbRepo.listWorkouts();
          return idbRepo;
        } catch {
          // Fall back gracefully when IndexedDB is restricted (e.g. private sandbox)
        }
      }
      return new LocalStorageWorkoutRepository();
    })();
  }
  return cachedRepoPromise;
}
