import {
  BackupPayload,
  Workout,
  WorkoutSession,
  createId,
  sanitizeBackupPayload,
} from '../domain/types';

const STORAGE_KEY = 'irondeck.v1.data';

interface BrowserStoreData {
  schemaVersion: 1;
  workouts: Workout[];
  sessions: WorkoutSession[];
}

function readLocal(): BrowserStoreData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { schemaVersion: 1, workouts: [], sessions: [] };
    const parsed = sanitizeBackupPayload(JSON.parse(raw));
    return {
      schemaVersion: 1,
      workouts: parsed.workouts,
      sessions: parsed.sessions,
    };
  } catch {
    return { schemaVersion: 1, workouts: [], sessions: [] };
  }
}

function writeLocal(data: BrowserStoreData): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export const browserLocalStore = {
  listWorkouts(): Workout[] {
    return [...readLocal().workouts].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  },

  saveWorkout(workout: Workout): Workout {
    const data = readLocal();
    const now = new Date().toISOString();
    const index = data.workouts.findIndex((w) => w.id === workout.id);
    const saved: Workout = {
      ...workout,
      createdAt: index >= 0 ? data.workouts[index].createdAt : workout.createdAt || now,
      updatedAt: now,
    };
    if (index >= 0) {
      data.workouts[index] = saved;
    } else {
      data.workouts.unshift(saved);
    }
    writeLocal(data);
    return saved;
  },

  deleteWorkout(id: string): void {
    const data = readLocal();
    data.workouts = data.workouts.filter((w) => w.id !== id);
    data.sessions = data.sessions.map((s) => (s.workoutId === id ? { ...s, workoutId: null } : s));
    writeLocal(data);
  },

  listSessions(): WorkoutSession[] {
    return [...readLocal().sessions].sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
    );
  },

  saveSession(
    input: Omit<WorkoutSession, 'id' | 'completedAt'> & { id?: string; completedAt?: string }
  ): WorkoutSession {
    const data = readLocal();
    const saved: WorkoutSession = {
      ...input,
      id: input.id || createId(),
      completedAt: input.completedAt || new Date().toISOString(),
    };
    data.sessions.unshift(saved);
    writeLocal(data);
    return saved;
  },

  deleteSession(id: string): void {
    const data = readLocal();
    data.sessions = data.sessions.filter((s) => s.id !== id);
    writeLocal(data);
  },

  exportBackup(): BackupPayload {
    const data = readLocal();
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      workouts: data.workouts,
      sessions: data.sessions,
    };
  },

  importBackup(
    payload: unknown,
    mode: 'merge' | 'replace'
  ): { workouts: number; sessions: number } {
    const sanitized = sanitizeBackupPayload(payload);
    const current =
      mode === 'replace'
        ? { schemaVersion: 1 as const, workouts: [] as Workout[], sessions: [] as WorkoutSession[] }
        : readLocal();

    const workoutMap = new Map<string, Workout>();
    for (const w of current.workouts) workoutMap.set(w.id, w);
    for (const w of sanitized.workouts) workoutMap.set(w.id, w);

    const sessionMap = new Map<string, WorkoutSession>();
    for (const s of current.sessions) sessionMap.set(s.id, s);
    for (const s of sanitized.sessions) {
      if (!sessionMap.has(s.id)) sessionMap.set(s.id, s);
    }

    writeLocal({
      schemaVersion: 1,
      workouts: Array.from(workoutMap.values()),
      sessions: Array.from(sessionMap.values()),
    });

    return {
      workouts: sanitized.workouts.length,
      sessions: sanitized.sessions.length,
    };
  },
};
