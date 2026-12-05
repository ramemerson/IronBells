import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import { exercises, users, workoutSessions, workouts } from './schema.ts';
import type { Exercise, ExerciseMode, Workout, WorkoutSession } from '../domain/types.ts';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function upsertUser(uid: string, email: string, displayName: string) {
  try {
    const rows = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
        },
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Database error in upsertUser:', error);
    throw new Error('Failed to sync user profile.', { cause: error });
  }
}

export async function listUserWorkouts(userUid: string): Promise<Workout[]> {
  try {
    const workoutRows = await db
      .select()
      .from(workouts)
      .where(eq(workouts.userUid, userUid))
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
        mode: (row.mode === 'timer' ? 'timer' : 'sets') as ExerciseMode,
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
      exercises: byWorkout.get(w.id) ?? [],
      createdAt: toIso(w.createdAt),
      updatedAt: toIso(w.updatedAt),
    }));
  } catch (error) {
    console.error('Database error in listUserWorkouts:', error);
    throw new Error('Failed to load workout routines.', { cause: error });
  }
}

export async function getUserWorkout(
  userUid: string,
  workoutId: string
): Promise<Workout | null> {
  try {
    const rows = await db
      .select()
      .from(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userUid, userUid)))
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
      exercises: exRows.map((ex) => ({
        id: ex.id,
        name: ex.name,
        mode: (ex.mode === 'timer' ? 'timer' : 'sets') as ExerciseMode,
        setsCount: ex.setsCount,
        reps: ex.reps,
        durationSeconds: ex.durationSeconds,
        restSeconds: ex.restSeconds,
        notes: ex.notes,
      })),
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  } catch (error) {
    console.error('Database error in getUserWorkout:', error);
    throw new Error('Failed to fetch workout routine.', { cause: error });
  }
}

export async function saveUserWorkout(userUid: string, workout: Workout): Promise<Workout> {
  try {
    const now = new Date();
    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: workouts.id, userUid: workouts.userUid })
        .from(workouts)
        .where(eq(workouts.id, workout.id))
        .limit(1);

      if (existing[0] && existing[0].userUid !== userUid) {
        throw new Error('FORBIDDEN_RESOURCE');
      }

      if (existing[0]) {
        await tx
          .update(workouts)
          .set({
            title: workout.title,
            description: workout.description,
            updatedAt: now,
          })
          .where(and(eq(workouts.id, workout.id), eq(workouts.userUid, userUid)));

        await tx.delete(exercises).where(eq(exercises.workoutId, workout.id));
      } else {
        await tx.insert(workouts).values({
          id: workout.id,
          userUid,
          title: workout.title,
          description: workout.description,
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

    const saved = await getUserWorkout(userUid, workout.id);
    if (!saved) {
      throw new Error('Saved workout could not be reloaded.');
    }
    return saved;
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN_RESOURCE') {
      throw error;
    }
    console.error('Database error in saveUserWorkout:', error);
    throw new Error('Failed to save workout routine.', { cause: error });
  }
}

export async function deleteUserWorkout(userUid: string, workoutId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userUid, userUid)))
      .returning({ id: workouts.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database error in deleteUserWorkout:', error);
    throw new Error('Failed to delete workout routine.', { cause: error });
  }
}

export async function listUserSessions(userUid: string): Promise<WorkoutSession[]> {
  try {
    const rows = await db
      .select()
      .from(workoutSessions)
      .where(eq(workoutSessions.userUid, userUid))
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
  } catch (error) {
    console.error('Database error in listUserSessions:', error);
    throw new Error('Failed to load session history.', { cause: error });
  }
}

export async function saveUserSession(
  userUid: string,
  session: WorkoutSession
): Promise<WorkoutSession> {
  try {
    let validWorkoutId: string | null = null;
    if (session.workoutId) {
      const owned = await db
        .select({ id: workouts.id })
        .from(workouts)
        .where(and(eq(workouts.id, session.workoutId), eq(workouts.userUid, userUid)))
        .limit(1);
      validWorkoutId = owned[0]?.id ?? null;
    }

    const completedAt = new Date(session.completedAt);
    const safeCompletedAt = Number.isNaN(completedAt.getTime()) ? new Date() : completedAt;

    const inserted = await db
      .insert(workoutSessions)
      .values({
        id: session.id,
        userUid,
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
  } catch (error) {
    console.error('Database error in saveUserSession:', error);
    throw new Error('Failed to save workout session.', { cause: error });
  }
}

export async function deleteUserSession(userUid: string, sessionId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(workoutSessions)
      .where(and(eq(workoutSessions.id, sessionId), eq(workoutSessions.userUid, userUid)))
      .returning({ id: workoutSessions.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database error in deleteUserSession:', error);
    throw new Error('Failed to delete session entry.', { cause: error });
  }
}

export async function importUserBackupData(
  userUid: string,
  importedWorkouts: Workout[],
  importedSessions: WorkoutSession[],
  mode: 'merge' | 'replace'
): Promise<{ workouts: number; sessions: number }> {
  try {
    await db.transaction(async (tx) => {
      if (mode === 'replace') {
        await tx.delete(workoutSessions).where(eq(workoutSessions.userUid, userUid));
        await tx.delete(workouts).where(eq(workouts.userUid, userUid));
      }

      const validWorkoutIds = new Set<string>();
      const existingOwned = await tx
        .select({ id: workouts.id })
        .from(workouts)
        .where(eq(workouts.userUid, userUid));
      for (const row of existingOwned) validWorkoutIds.add(row.id);

      for (const w of importedWorkouts) {
        const collision = await tx
          .select({ id: workouts.id, userUid: workouts.userUid })
          .from(workouts)
          .where(eq(workouts.id, w.id))
          .limit(1);

        // If another user owns this ID, skip or re-key; re-keying safely preserves user import
        const targetId =
          collision[0] && collision[0].userUid !== userUid
            ? `${w.id}-${Date.now().toString(36)}`
            : w.id;

        const now = new Date();
        if (collision[0] && collision[0].userUid === userUid) {
          await tx
            .update(workouts)
            .set({ title: w.title, description: w.description, updatedAt: now })
            .where(and(eq(workouts.id, targetId), eq(workouts.userUid, userUid)));
          await tx.delete(exercises).where(eq(exercises.workoutId, targetId));
        } else {
          await tx.insert(workouts).values({
            id: targetId,
            userUid,
            title: w.title,
            description: w.description,
            createdAt: now,
            updatedAt: now,
          });
        }

        if (w.exercises.length > 0) {
          await tx.insert(exercises).values(
            w.exercises.map((ex, idx) => ({
              id: `${targetId}-ex-${idx}-${ex.id.slice(0, 12)}`,
              workoutId: targetId,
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
        validWorkoutIds.add(targetId);
      }

      for (const s of importedSessions) {
        const collision = await tx
          .select({ id: workoutSessions.id, userUid: workoutSessions.userUid })
          .from(workoutSessions)
          .where(eq(workoutSessions.id, s.id))
          .limit(1);

        const targetSessionId =
          collision[0] && collision[0].userUid !== userUid
            ? `${s.id}-${Date.now().toString(36)}`
            : s.id;

        const completedAt = new Date(s.completedAt);
        const safeDate = Number.isNaN(completedAt.getTime()) ? new Date() : completedAt;

        await tx
          .insert(workoutSessions)
          .values({
            id: targetSessionId,
            userUid,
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
  } catch (error) {
    console.error('Database error in importUserBackupData:', error);
    throw new Error('Failed to import backup into your profile.', { cause: error });
  }
}
