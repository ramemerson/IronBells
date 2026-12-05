import fs from 'fs/promises';
import path from 'path';
import type { Workout, WorkoutSession } from '../domain/types.ts';
import { sanitizeBackupPayload } from '../domain/types.ts';

interface LocalDataFile {
  schemaVersion: 1;
  workouts: Workout[];
  sessions: WorkoutSession[];
}

const DEFAULT_DATA_FILE = path.resolve(process.cwd(), 'data', 'irondeck-data.json');

function getDataFilePath(): string {
  if (process.env.DATA_FILE && process.env.DATA_FILE.trim()) {
    return path.resolve(process.env.DATA_FILE.trim());
  }
  return DEFAULT_DATA_FILE;
}

let writeQueue: Promise<void> = Promise.resolve();

function serializeWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function readStore(): Promise<LocalDataFile> {
  const filePath = getDataFilePath();
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = sanitizeBackupPayload(JSON.parse(raw));
    return {
      schemaVersion: 1,
      workouts: parsed.workouts,
      sessions: parsed.sessions,
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      return { schemaVersion: 1, workouts: [], sessions: [] };
    }
    throw err;
  }
}

async function writeStore(data: LocalDataFile): Promise<void> {
  const filePath = getDataFilePath();
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tempPath, filePath);
}

export async function fileListWorkouts(): Promise<Workout[]> {
  const data = await readStore();
  return [...data.workouts].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function fileGetWorkout(workoutId: string): Promise<Workout | null> {
  const data = await readStore();
  return data.workouts.find((w) => w.id === workoutId) ?? null;
}

export async function fileSaveWorkout(workout: Workout): Promise<Workout> {
  return serializeWrite(async () => {
    const data = await readStore();
    const now = new Date().toISOString();
    const existingIndex = data.workouts.findIndex((w) => w.id === workout.id);

    const saved: Workout = {
      ...workout,
      createdAt: existingIndex >= 0 ? data.workouts[existingIndex].createdAt : workout.createdAt || now,
      updatedAt: now,
    };

    if (existingIndex >= 0) {
      data.workouts[existingIndex] = saved;
    } else {
      data.workouts.unshift(saved);
    }

    await writeStore(data);
    return saved;
  });
}

export async function fileDeleteWorkout(workoutId: string): Promise<boolean> {
  return serializeWrite(async () => {
    const data = await readStore();
    const before = data.workouts.length;
    data.workouts = data.workouts.filter((w) => w.id !== workoutId);
    if (data.workouts.length === before) return false;

    data.sessions = data.sessions.map((s) =>
      s.workoutId === workoutId ? { ...s, workoutId: null } : s
    );
    await writeStore(data);
    return true;
  });
}

export async function fileListSessions(): Promise<WorkoutSession[]> {
  const data = await readStore();
  return [...data.sessions].sort(
    (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
  );
}

export async function fileSaveSession(session: WorkoutSession): Promise<WorkoutSession> {
  return serializeWrite(async () => {
    const data = await readStore();
    const exists = data.sessions.some((s) => s.id === session.id);
    if (exists) {
      return data.sessions.find((s) => s.id === session.id) ?? session;
    }

    const validWorkoutId =
      session.workoutId && data.workouts.some((w) => w.id === session.workoutId)
        ? session.workoutId
        : null;

    const completedAt = new Date(session.completedAt);
    const saved: WorkoutSession = {
      ...session,
      workoutId: validWorkoutId,
      completedAt: Number.isNaN(completedAt.getTime())
        ? new Date().toISOString()
        : completedAt.toISOString(),
    };

    data.sessions.unshift(saved);
    await writeStore(data);
    return saved;
  });
}

export async function fileDeleteSession(sessionId: string): Promise<boolean> {
  return serializeWrite(async () => {
    const data = await readStore();
    const before = data.sessions.length;
    data.sessions = data.sessions.filter((s) => s.id !== sessionId);
    if (data.sessions.length === before) return false;
    await writeStore(data);
    return true;
  });
}

export async function fileImportBackupData(
  importedWorkouts: Workout[],
  importedSessions: WorkoutSession[],
  mode: 'merge' | 'replace'
): Promise<{ workouts: number; sessions: number }> {
  return serializeWrite(async () => {
    const data =
      mode === 'replace'
        ? { schemaVersion: 1 as const, workouts: [] as Workout[], sessions: [] as WorkoutSession[] }
        : await readStore();

    const workoutMap = new Map<string, Workout>();
    for (const w of data.workouts) workoutMap.set(w.id, w);
    for (const w of importedWorkouts) workoutMap.set(w.id, w);

    const sessionMap = new Map<string, WorkoutSession>();
    for (const s of data.sessions) sessionMap.set(s.id, s);
    for (const s of importedSessions) {
      if (!sessionMap.has(s.id)) {
        sessionMap.set(s.id, {
          ...s,
          workoutId: s.workoutId && workoutMap.has(s.workoutId) ? s.workoutId : null,
        });
      }
    }

    data.workouts = Array.from(workoutMap.values());
    data.sessions = Array.from(sessionMap.values());

    await writeStore(data);
    return {
      workouts: importedWorkouts.length,
      sessions: importedSessions.length,
    };
  });
}
