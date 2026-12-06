import { asc, desc, eq, inArray } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from './index.ts';
import { exercises, workoutSessions, workouts } from './schema.ts';
import {
  fileDeleteSession,
  fileDeleteWorkout,
  fileGetWorkout,
  fileImportBackupData,
  fileListSessions,
  fileListWorkouts,
  fileSaveSession,
  fileSaveWorkout,
} from './fileStore.ts';
import {
  type Exercise,
  type Workout,
  type WorkoutSession,
  normalizeExerciseMode,
  normalizeWorkoutStructure,
} from '../domain/types.ts';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

type StorageMode = 'auto' | 'postgres' | 'local';

function getStorageMode(): StorageMode {
  const raw = (process.env.STORAGE_MODE || 'auto').trim().toLowerCase();
  if (raw === 'postgres' || raw === 'local') return raw;
  return 'auto';
}

// In 'auto' mode, if PostgreSQL fails to connect, temporarily use local file storage
// so hosting without a running database stays fast and error-free.
let postgresUnavailableUntil = 0;
const POSTGRES_FALLBACK_COOLDOWN_MS = 60_000;

function shouldUseLocalDirectly(): boolean {
  const mode = getStorageMode();
  if (mode === 'local') return true;
  if (mode === 'postgres') return false;
  if (!isPostgresConfigured()) return true;
  return Date.now() < postgresUnavailableUntil;
}

function isRecoverableDbUnavailableError(error: unknown): boolean {
  const parts: string[] = [];
  let current: unknown = error;
  for (let i = 0; i < 4 && current; i += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      const code = (current as { code?: unknown }).code;
      if (typeof code === 'string') parts.push(code);
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  const combined = parts.join(' ').toLowerCase();
  return (
    combined.includes('connection terminated') ||
    combined.includes('econnrefused') ||
    combined.includes('enoent') ||
    combined.includes('etimedout') ||
    combined.includes('enotfound') ||
    combined.includes('not running') ||
    combined.includes('timeout expired') ||
    combined.includes('does not exist') ||
    combined.includes('42p01') ||
    combined.includes('3d000') ||
    combined.includes('57p01') ||
    combined.includes('57p03')
  );
}

async function runWithStorage<T>(
  opName: string,
  pgAction: () => Promise<T>,
  fileAction: () => Promise<T>,
  errorMessage: string
): Promise<T> {
  if (shouldUseLocalDirectly()) {
    return fileAction();
  }

  try {
    return await pgAction();
  } catch (error) {
    if (getStorageMode() === 'auto' && isRecoverableDbUnavailableError(error)) {
      if (Date.now() >= postgresUnavailableUntil) {
        console.warn(
          `PostgreSQL unavailable during ${opName}; falling back to local JSON storage.`
        );
      }
      postgresUnavailableUntil = Date.now() + POSTGRES_FALLBACK_COOLDOWN_MS;
      return fileAction();
    }
    console.error(`Database error in ${opName}:`, error);
    throw new Error(errorMessage, { cause: error });
  }
}

export async function listWorkouts(): Promise<Workout[]> {
  return runWithStorage(
    'listWorkouts',
    async () => {
      const db = getDb();
      const workoutRows = await db
        .select()
        .from(workouts)
        .orderBy(desc(workouts.updatedAt));

      if (workoutRows.length === 0) return [];

      const workoutIds = workoutRows.map((w) => w.id);
      const exerciseRows = await db
        .select()
        .from(exercises)
        .where(inArray(exercises.workoutId, workoutIds))
        .orderBy(asc(exercises.sortOrder));

      const byWorkout = new Map<string, Exercise[]>();
      for (const row of exerciseRows) {
        const list = byWorkout.get(row.workoutId) ?? [];
        list.push({
          id: row.id,
          name: row.name,
          mode: normalizeExerciseMode(row.mode),
          setsCount: row.setsCount,
          reps: row.reps,
          durationSeconds: row.durationSeconds,
          restSeconds: row.restSeconds,
          notes: row.notes,
        });
        byWorkout.set(row.workoutId, list);
      }

      return workoutRows.map((w) => ({
        id: w.id,
        title: w.title,
        description: w.description,
        structure: normalizeWorkoutStructure(w.structure),
        roundsCount: w.roundsCount,
        roundRestSeconds: w.roundRestSeconds,
        exercises: byWorkout.get(w.id) ?? [],
        createdAt: toIso(w.createdAt),
        updatedAt: toIso(w.updatedAt),
      }));
    },
    fileListWorkouts,
    'Failed to load workout routines.'
  );
}

export async function getWorkout(workoutId: string): Promise<Workout | null> {
  return runWithStorage(
    'getWorkout',
    async () => {
      const db = getDb();
      const rows = await db
        .select()
        .from(workouts)
        .where(eq(workouts.id, workoutId))
        .limit(1);

      const row = rows[0];
      if (!row) return null;

      const exRows = await db
        .select()
        .from(exercises)
        .where(eq(exercises.workoutId, row.id))
        .orderBy(asc(exercises.sortOrder));

      return {
        id: row.id,
        title: row.title,
        description: row.description,
        structure: normalizeWorkoutStructure(row.structure),
        roundsCount: row.roundsCount,
        roundRestSeconds: row.roundRestSeconds,
        exercises: exRows.map((ex) => ({
          id: ex.id,
          name: ex.name,
          mode: normalizeExerciseMode(ex.mode),
          setsCount: ex.setsCount,
          reps: ex.reps,
          durationSeconds: ex.durationSeconds,
          restSeconds: ex.restSeconds,
          notes: ex.notes,
        })),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
      };
    },
    () => fileGetWorkout(workoutId),
    'Failed to fetch workout routine.'
  );
}

export async function saveWorkout(workout: Workout): Promise<Workout> {
  return runWithStorage(
    'saveWorkout',
    async () => {
      const db = getDb();
      const now = new Date();
      await db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: workouts.id })
          .from(workouts)
          .where(eq(workouts.id, workout.id))
          .limit(1);

        if (existing[0]) {
          await tx
            .update(workouts)
            .set({
              title: workout.title,
              description: workout.description,
              structure: workout.structure,
              roundsCount: workout.roundsCount,
              roundRestSeconds: workout.roundRestSeconds,
              updatedAt: now,
            })
            .where(eq(workouts.id, workout.id));

          await tx.delete(exercises).where(eq(exercises.workoutId, workout.id));
        } else {
          await tx.insert(workouts).values({
            id: workout.id,
            title: workout.title,
            description: workout.description,
            structure: workout.structure,
            roundsCount: workout.roundsCount,
            roundRestSeconds: workout.roundRestSeconds,
            createdAt: now,
            updatedAt: now,
          });
        }

        if (workout.exercises.length > 0) {
          await tx.insert(exercises).values(
            workout.exercises.map((ex, index) => ({
              id: ex.id,
              workoutId: workout.id,
              name: ex.name,
              mode: ex.mode,
              setsCount: ex.setsCount,
              reps: ex.reps,
              durationSeconds: ex.durationSeconds,
              restSeconds: ex.restSeconds,
              notes: ex.notes,
              sortOrder: index,
            }))
          );
        }
      });

      const saved = await getWorkout(workout.id);
      if (!saved) {
        throw new Error('Saved workout could not be reloaded.');
      }
      return saved;
    },
    () => fileSaveWorkout(workout),
    'Failed to save workout routine.'
  );
}

export async function deleteWorkout(workoutId: string): Promise<boolean> {
  return runWithStorage(
    'deleteWorkout',
    async () => {
      const db = getDb();
      const deleted = await db
        .delete(workouts)
        .where(eq(workouts.id, workoutId))
        .returning({ id: workouts.id });
      return deleted.length > 0;
    },
    () => fileDeleteWorkout(workoutId),
    'Failed to delete workout routine.'
  );
}

export async function listSessions(): Promise<WorkoutSession[]> {
  return runWithStorage(
    'listSessions',
    async () => {
      const db = getDb();
      const rows = await db
        .select()
        .from(workoutSessions)
        .orderBy(desc(workoutSessions.completedAt));

      return rows.map((row) => ({
        id: row.id,
        workoutId: row.workoutId,
        workoutTitle: row.workoutTitle,
        durationSeconds: row.durationSeconds,
        exercisesCompleted: row.exercisesCompleted,
        setsCompleted: row.setsCompleted,
        notes: row.notes,
        completedAt: toIso(row.completedAt),
      }));
    },
    fileListSessions,
    'Failed to load session history.'
  );
}

export async function saveSession(session: WorkoutSession): Promise<WorkoutSession> {
  return runWithStorage(
    'saveSession',
    async () => {
      const db = getDb();
      let validWorkoutId: string | null = null;
      if (session.workoutId) {
        const owned = await db
          .select({ id: workouts.id })
          .from(workouts)
          .where(eq(workouts.id, session.workoutId))
          .limit(1);
        validWorkoutId = owned[0]?.id ?? null;
      }

      const completedAt = new Date(session.completedAt);
      const safeCompletedAt = Number.isNaN(completedAt.getTime()) ? new Date() : completedAt;

      const inserted = await db
        .insert(workoutSessions)
        .values({
          id: session.id,
          workoutId: validWorkoutId,
          workoutTitle: session.workoutTitle,
          durationSeconds: session.durationSeconds,
          exercisesCompleted: session.exercisesCompleted,
          setsCompleted: session.setsCompleted,
          notes: session.notes,
          completedAt: safeCompletedAt,
        })
        .onConflictDoNothing({ target: workoutSessions.id })
        .returning();

      const row = inserted[0];
      if (!row) {
        return {
          ...session,
          workoutId: validWorkoutId,
          completedAt: safeCompletedAt.toISOString(),
        };
      }

      return {
        id: row.id,
        workoutId: row.workoutId,
        workoutTitle: row.workoutTitle,
        durationSeconds: row.durationSeconds,
        exercisesCompleted: row.exercisesCompleted,
        setsCompleted: row.setsCompleted,
        notes: row.notes,
        completedAt: toIso(row.completedAt),
      };
    },
    () => fileSaveSession(session),
    'Failed to save workout session.'
  );
}

export async function deleteSession(sessionId: string): Promise<boolean> {
  return runWithStorage(
    'deleteSession',
    async () => {
      const db = getDb();
      const deleted = await db
        .delete(workoutSessions)
        .where(eq(workoutSessions.id, sessionId))
        .returning({ id: workoutSessions.id });
      return deleted.length > 0;
    },
    () => fileDeleteSession(sessionId),
    'Failed to delete session entry.'
  );
}

export async function importBackupData(
  importedWorkouts: Workout[],
  importedSessions: WorkoutSession[],
  mode: 'merge' | 'replace'
): Promise<{ workouts: number; sessions: number }> {
  return runWithStorage(
    'importBackupData',
    async () => {
      const db = getDb();
      await db.transaction(async (tx) => {
        if (mode === 'replace') {
          await tx.delete(workoutSessions);
          await tx.delete(workouts);
        }

        const validWorkoutIds = new Set<string>();
        const existing = await tx.select({ id: workouts.id }).from(workouts);
        for (const row of existing) validWorkoutIds.add(row.id);

        for (const w of importedWorkouts) {
          const now = new Date();
          if (validWorkoutIds.has(w.id)) {
            await tx
              .update(workouts)
              .set({
                title: w.title,
                description: w.description,
                structure: w.structure,
                roundsCount: w.roundsCount,
                roundRestSeconds: w.roundRestSeconds,
                updatedAt: now,
              })
              .where(eq(workouts.id, w.id));
            await tx.delete(exercises).where(eq(exercises.workoutId, w.id));
          } else {
            await tx.insert(workouts).values({
              id: w.id,
              title: w.title,
              description: w.description,
              structure: w.structure,
              roundsCount: w.roundsCount,
              roundRestSeconds: w.roundRestSeconds,
              createdAt: now,
              updatedAt: now,
            });
          }

          if (w.exercises.length > 0) {
            await tx.insert(exercises).values(
              w.exercises.map((ex, idx) => ({
                id: `${w.id}-ex-${idx}-${ex.id.slice(0, 12)}`,
                workoutId: w.id,
                name: ex.name,
                mode: ex.mode,
                setsCount: ex.setsCount,
                reps: ex.reps,
                durationSeconds: ex.durationSeconds,
                restSeconds: ex.restSeconds,
                notes: ex.notes,
                sortOrder: idx,
              }))
            );
          }
          validWorkoutIds.add(w.id);
        }

        for (const s of importedSessions) {
          const completedAt = new Date(s.completedAt);
          const safeDate = Number.isNaN(completedAt.getTime()) ? new Date() : completedAt;

          await tx
            .insert(workoutSessions)
            .values({
              id: s.id,
              workoutId: s.workoutId && validWorkoutIds.has(s.workoutId) ? s.workoutId : null,
              workoutTitle: s.workoutTitle,
              durationSeconds: s.durationSeconds,
              exercisesCompleted: s.exercisesCompleted,
              setsCompleted: s.setsCompleted,
              notes: s.notes,
              completedAt: safeDate,
            })
            .onConflictDoNothing({ target: workoutSessions.id });
        }
      });

      return {
        workouts: importedWorkouts.length,
        sessions: importedSessions.length,
      };
    },
    () => fileImportBackupData(importedWorkouts, importedSessions, mode),
    'Failed to import backup.'
  );
}
