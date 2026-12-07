import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from './index.ts';
import {
  exercises,
  profiles,
  workoutGroups,
  workoutSchedules,
  workoutSessions,
  workouts,
} from './schema.ts';
import {
  fileDeleteGroup,
  fileDeleteProfile,
  fileDeleteSchedule,
  fileDeleteSession,
  fileDeleteWorkout,
  fileGetWorkout,
  fileImportBackupData,
  fileListGroups,
  fileListProfiles,
  fileListSchedules,
  fileListSessions,
  fileListWorkouts,
  fileSaveGroup,
  fileSaveProfile,
  fileSaveSchedule,
  fileSaveSession,
  fileSaveWorkout,
} from './fileStore.ts';
import {
  DEFAULT_PROFILE_ID,
  type Exercise,
  type Profile,
  type ScheduleEntry,
  type Workout,
  type WorkoutGroup,
  type WorkoutSession,
  normalizeExerciseMode,
  normalizeScheduleType,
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
    combined.includes('42703') ||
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

async function ensureDefaultProfileInDb() {
  const db = getDb();
  const existing = await db.select({ id: profiles.id }).from(profiles).limit(1);
  if (existing.length === 0) {
    await db
      .insert(profiles)
      .values({
        id: DEFAULT_PROFILE_ID,
        name: 'Default',
        avatarColor: '#E89D24',
      })
      .onConflictDoNothing({ target: profiles.id });
  }
}

// ==========================================
// Profiles (Local DB users, no auth)
// ==========================================
export async function listProfiles(): Promise<Profile[]> {
  return runWithStorage(
    'listProfiles',
    async () => {
      const db = getDb();
      await ensureDefaultProfileInDb();
      const rows = await db.select().from(profiles).orderBy(asc(profiles.createdAt));
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        avatarColor: row.avatarColor,
        createdAt: toIso(row.createdAt),
      }));
    },
    fileListProfiles,
    'Failed to load local profiles.'
  );
}

export async function saveProfile(profile: Profile): Promise<Profile> {
  return runWithStorage(
    'saveProfile',
    async () => {
      const db = getDb();
      await ensureDefaultProfileInDb();
      const existing = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.id, profile.id))
        .limit(1);

      if (existing[0]) {
        const updated = await db
          .update(profiles)
          .set({
            name: profile.name,
            avatarColor: profile.avatarColor,
          })
          .where(eq(profiles.id, profile.id))
          .returning();
        const row = updated[0];
        return {
          id: row.id,
          name: row.name,
          avatarColor: row.avatarColor,
          createdAt: toIso(row.createdAt),
        };
      }

      const inserted = await db
        .insert(profiles)
        .values({
          id: profile.id,
          name: profile.name,
          avatarColor: profile.avatarColor,
        })
        .returning();
      const row = inserted[0];
      return {
        id: row.id,
        name: row.name,
        avatarColor: row.avatarColor,
        createdAt: toIso(row.createdAt),
      };
    },
    () => fileSaveProfile(profile),
    'Failed to save local profile.'
  );
}

export async function deleteProfile(profileId: string): Promise<boolean> {
  return runWithStorage(
    'deleteProfile',
    async () => {
      const db = getDb();
      const all = await db.select({ id: profiles.id }).from(profiles);
      if (all.length <= 1) {
        throw new Error('Cannot delete the last remaining local profile.');
      }

      return db.transaction(async (tx) => {
        await tx.delete(workoutSchedules).where(eq(workoutSchedules.profileId, profileId));
        await tx.delete(workoutSessions).where(eq(workoutSessions.profileId, profileId));
        await tx.delete(workouts).where(eq(workouts.profileId, profileId));
        await tx.delete(workoutGroups).where(eq(workoutGroups.profileId, profileId));
        const deleted = await tx
          .delete(profiles)
          .where(eq(profiles.id, profileId))
          .returning({ id: profiles.id });
        return deleted.length > 0;
      });
    },
    () => fileDeleteProfile(profileId),
    'Failed to delete local profile.'
  );
}

// ==========================================
// Workout Groups
// ==========================================
export async function listGroups(profileId = DEFAULT_PROFILE_ID): Promise<WorkoutGroup[]> {
  return runWithStorage(
    'listGroups',
    async () => {
      const db = getDb();
      const rows = await db
        .select()
        .from(workoutGroups)
        .where(eq(workoutGroups.profileId, profileId))
        .orderBy(asc(workoutGroups.name));
      return rows.map((row) => ({
        id: row.id,
        profileId: row.profileId,
        name: row.name,
        createdAt: toIso(row.createdAt),
      }));
    },
    () => fileListGroups(profileId),
    'Failed to load workout groups.'
  );
}

export async function saveGroup(group: WorkoutGroup): Promise<WorkoutGroup> {
  return runWithStorage(
    'saveGroup',
    async () => {
      const db = getDb();
      const existing = await db
        .select({ id: workoutGroups.id })
        .from(workoutGroups)
        .where(eq(workoutGroups.id, group.id))
        .limit(1);

      if (existing[0]) {
        const updated = await db
          .update(workoutGroups)
          .set({ name: group.name })
          .where(eq(workoutGroups.id, group.id))
          .returning();
        const row = updated[0];
        return {
          id: row.id,
          profileId: row.profileId,
          name: row.name,
          createdAt: toIso(row.createdAt),
        };
      }

      const inserted = await db
        .insert(workoutGroups)
        .values({
          id: group.id,
          profileId: group.profileId || DEFAULT_PROFILE_ID,
          name: group.name,
        })
        .returning();
      const row = inserted[0];
      return {
        id: row.id,
        profileId: row.profileId,
        name: row.name,
        createdAt: toIso(row.createdAt),
      };
    },
    () => fileSaveGroup(group),
    'Failed to save workout group.'
  );
}

export async function deleteGroup(
  groupId: string,
  profileId = DEFAULT_PROFILE_ID
): Promise<boolean> {
  return runWithStorage(
    'deleteGroup',
    async () => {
      const db = getDb();
      const deleted = await db
        .delete(workoutGroups)
        .where(and(eq(workoutGroups.id, groupId), eq(workoutGroups.profileId, profileId)))
        .returning({ id: workoutGroups.id });
      return deleted.length > 0;
    },
    () => fileDeleteGroup(groupId, profileId),
    'Failed to delete workout group.'
  );
}

// ==========================================
// Workouts
// ==========================================
export async function listWorkouts(profileId = DEFAULT_PROFILE_ID): Promise<Workout[]> {
  return runWithStorage(
    'listWorkouts',
    async () => {
      const db = getDb();
      const workoutRows = await db
        .select()
        .from(workouts)
        .where(eq(workouts.profileId, profileId))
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
        profileId: w.profileId,
        groupId: w.groupId ?? null,
        title: w.title,
        description: w.description,
        structure: normalizeWorkoutStructure(w.structure),
        roundsCount: w.roundsCount,
        roundRestSeconds: w.roundRestSeconds,
        autoAdvance: Boolean(w.autoAdvance),
        exercises: byWorkout.get(w.id) ?? [],
        createdAt: toIso(w.createdAt),
        updatedAt: toIso(w.updatedAt),
      }));
    },
    () => fileListWorkouts(profileId),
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
        profileId: row.profileId,
        groupId: row.groupId ?? null,
        title: row.title,
        description: row.description,
        structure: normalizeWorkoutStructure(row.structure),
        roundsCount: row.roundsCount,
        roundRestSeconds: row.roundRestSeconds,
        autoAdvance: Boolean(row.autoAdvance),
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
      const profileId = workout.profileId || DEFAULT_PROFILE_ID;

      await db.transaction(async (tx) => {
        let validGroupId: string | null = null;
        if (workout.groupId) {
          const foundGroup = await tx
            .select({ id: workoutGroups.id })
            .from(workoutGroups)
            .where(
              and(eq(workoutGroups.id, workout.groupId), eq(workoutGroups.profileId, profileId))
            )
            .limit(1);
          validGroupId = foundGroup[0]?.id ?? null;
        }

        const existing = await tx
          .select({ id: workouts.id })
          .from(workouts)
          .where(eq(workouts.id, workout.id))
          .limit(1);

        if (existing[0]) {
          await tx
            .update(workouts)
            .set({
              groupId: validGroupId,
              title: workout.title,
              description: workout.description,
              structure: workout.structure,
              roundsCount: workout.roundsCount,
              roundRestSeconds: workout.roundRestSeconds,
              autoAdvance: Boolean(workout.autoAdvance),
              updatedAt: now,
            })
            .where(eq(workouts.id, workout.id));

          await tx.delete(exercises).where(eq(exercises.workoutId, workout.id));
        } else {
          await tx.insert(workouts).values({
            id: workout.id,
            profileId,
            groupId: validGroupId,
            title: workout.title,
            description: workout.description,
            structure: workout.structure,
            roundsCount: workout.roundsCount,
            roundRestSeconds: workout.roundRestSeconds,
            autoAdvance: Boolean(workout.autoAdvance),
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

// ==========================================
// Sessions
// ==========================================
export async function listSessions(profileId = DEFAULT_PROFILE_ID): Promise<WorkoutSession[]> {
  return runWithStorage(
    'listSessions',
    async () => {
      const db = getDb();
      const rows = await db
        .select()
        .from(workoutSessions)
        .where(eq(workoutSessions.profileId, profileId))
        .orderBy(desc(workoutSessions.completedAt));

      return rows.map((row) => ({
        id: row.id,
        profileId: row.profileId,
        workoutId: row.workoutId,
        workoutTitle: row.workoutTitle,
        durationSeconds: row.durationSeconds,
        exercisesCompleted: row.exercisesCompleted,
        setsCompleted: row.setsCompleted,
        notes: row.notes,
        completedAt: toIso(row.completedAt),
      }));
    },
    () => fileListSessions(profileId),
    'Failed to load session history.'
  );
}

export async function saveSession(session: WorkoutSession): Promise<WorkoutSession> {
  return runWithStorage(
    'saveSession',
    async () => {
      const db = getDb();
      const profileId = session.profileId || DEFAULT_PROFILE_ID;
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
          profileId,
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
          profileId,
          workoutId: validWorkoutId,
          completedAt: safeCompletedAt.toISOString(),
        };
      }

      return {
        id: row.id,
        profileId: row.profileId,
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

// ==========================================
// Weekly / Monthly Schedules
// ==========================================
export async function listSchedules(profileId = DEFAULT_PROFILE_ID): Promise<ScheduleEntry[]> {
  return runWithStorage(
    'listSchedules',
    async () => {
      const db = getDb();
      const rows = await db
        .select()
        .from(workoutSchedules)
        .where(eq(workoutSchedules.profileId, profileId))
        .orderBy(asc(workoutSchedules.sortOrder), asc(workoutSchedules.createdAt));

      return rows.map((row) => ({
        id: row.id,
        profileId: row.profileId,
        scheduleType: normalizeScheduleType(row.scheduleType),
        dayOfWeek: row.dayOfWeek ?? null,
        scheduledDate: row.scheduledDate ?? null,
        workoutId: row.workoutId,
        notes: row.notes,
        sortOrder: row.sortOrder,
        createdAt: toIso(row.createdAt),
      }));
    },
    () => fileListSchedules(profileId),
    'Failed to load workout schedule.'
  );
}

export async function saveSchedule(entry: ScheduleEntry): Promise<ScheduleEntry> {
  return runWithStorage(
    'saveSchedule',
    async () => {
      const db = getDb();
      const profileId = entry.profileId || DEFAULT_PROFILE_ID;
      const foundWorkout = await db
        .select({ id: workouts.id })
        .from(workouts)
        .where(eq(workouts.id, entry.workoutId))
        .limit(1);

      if (!foundWorkout[0]) {
        throw new Error('Selected workout routine no longer exists.');
      }

      const inserted = await db
        .insert(workoutSchedules)
        .values({
          id: entry.id,
          profileId,
          scheduleType: entry.scheduleType,
          dayOfWeek: entry.scheduleType === 'weekly' ? entry.dayOfWeek : null,
          scheduledDate: entry.scheduleType === 'monthly' ? entry.scheduledDate : null,
          workoutId: entry.workoutId,
          notes: entry.notes,
          sortOrder: entry.sortOrder,
        })
        .returning();

      const row = inserted[0];
      return {
        id: row.id,
        profileId: row.profileId,
        scheduleType: normalizeScheduleType(row.scheduleType),
        dayOfWeek: row.dayOfWeek ?? null,
        scheduledDate: row.scheduledDate ?? null,
        workoutId: row.workoutId,
        notes: row.notes,
        sortOrder: row.sortOrder,
        createdAt: toIso(row.createdAt),
      };
    },
    () => fileSaveSchedule(entry),
    'Failed to save schedule entry.'
  );
}

export async function deleteSchedule(
  scheduleId: string,
  profileId = DEFAULT_PROFILE_ID
): Promise<boolean> {
  return runWithStorage(
    'deleteSchedule',
    async () => {
      const db = getDb();
      const deleted = await db
        .delete(workoutSchedules)
        .where(
          and(eq(workoutSchedules.id, scheduleId), eq(workoutSchedules.profileId, profileId))
        )
        .returning({ id: workoutSchedules.id });
      return deleted.length > 0;
    },
    () => fileDeleteSchedule(scheduleId, profileId),
    'Failed to delete schedule entry.'
  );
}

// ==========================================
// Backup Import (scoped to profileId)
// ==========================================
export async function importBackupData(
  importedWorkouts: Workout[],
  importedSessions: WorkoutSession[],
  importedGroups: WorkoutGroup[],
  importedSchedules: ScheduleEntry[],
  mode: 'merge' | 'replace',
  profileId = DEFAULT_PROFILE_ID
): Promise<{ workouts: number; sessions: number }> {
  return runWithStorage(
    'importBackupData',
    async () => {
      const db = getDb();
      await db.transaction(async (tx) => {
        if (mode === 'replace') {
          await tx.delete(workoutSchedules).where(eq(workoutSchedules.profileId, profileId));
          await tx.delete(workoutSessions).where(eq(workoutSessions.profileId, profileId));
          await tx.delete(workouts).where(eq(workouts.profileId, profileId));
          await tx.delete(workoutGroups).where(eq(workoutGroups.profileId, profileId));
        }

        const validGroupIds = new Set<string>();
        const existingGroups = await tx
          .select({ id: workoutGroups.id })
          .from(workoutGroups)
          .where(eq(workoutGroups.profileId, profileId));
        for (const g of existingGroups) validGroupIds.add(g.id);

        for (const g of importedGroups) {
          if (validGroupIds.has(g.id)) {
            await tx
              .update(workoutGroups)
              .set({ name: g.name })
              .where(eq(workoutGroups.id, g.id));
          } else {
            await tx
              .insert(workoutGroups)
              .values({ id: g.id, profileId, name: g.name })
              .onConflictDoNothing({ target: workoutGroups.id });
          }
          validGroupIds.add(g.id);
        }

        const validWorkoutIds = new Set<string>();
        const existingWorkouts = await tx
          .select({ id: workouts.id })
          .from(workouts)
          .where(eq(workouts.profileId, profileId));
        for (const row of existingWorkouts) validWorkoutIds.add(row.id);

        for (const w of importedWorkouts) {
          const now = new Date();
          const groupId = w.groupId && validGroupIds.has(w.groupId) ? w.groupId : null;
          if (validWorkoutIds.has(w.id)) {
            await tx
              .update(workouts)
              .set({
                groupId,
                title: w.title,
                description: w.description,
                structure: w.structure,
                roundsCount: w.roundsCount,
                roundRestSeconds: w.roundRestSeconds,
                autoAdvance: Boolean(w.autoAdvance),
                updatedAt: now,
              })
              .where(eq(workouts.id, w.id));
            await tx.delete(exercises).where(eq(exercises.workoutId, w.id));
          } else {
            await tx.insert(workouts).values({
              id: w.id,
              profileId,
              groupId,
              title: w.title,
              description: w.description,
              structure: w.structure,
              roundsCount: w.roundsCount,
              roundRestSeconds: w.roundRestSeconds,
              autoAdvance: Boolean(w.autoAdvance),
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
              profileId,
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

        for (const sc of importedSchedules) {
          if (!validWorkoutIds.has(sc.workoutId)) continue;
          await tx
            .insert(workoutSchedules)
            .values({
              id: sc.id,
              profileId,
              scheduleType: sc.scheduleType,
              dayOfWeek: sc.scheduleType === 'weekly' ? sc.dayOfWeek : null,
              scheduledDate: sc.scheduleType === 'monthly' ? sc.scheduledDate : null,
              workoutId: sc.workoutId,
              notes: sc.notes,
              sortOrder: sc.sortOrder,
            })
            .onConflictDoNothing({ target: workoutSchedules.id });
        }
      });

      return {
        workouts: importedWorkouts.length,
        sessions: importedSessions.length,
      };
    },
    () =>
      fileImportBackupData(
        importedWorkouts,
        importedSessions,
        importedGroups,
        importedSchedules,
        mode,
        profileId
      ),
    'Failed to import backup.'
  );
}
