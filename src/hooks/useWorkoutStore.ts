import { useCallback, useEffect, useState } from 'react';
import {
  BackupPayload,
  Workout,
  WorkoutSession,
  buildStarterWorkouts,
  createId,
} from '../domain/types';
import { useAuth } from '../context/AuthContext';
import {
  fetchBackup,
  fetchSessions,
  fetchWorkouts,
  persistSession,
  persistWorkout,
  removeSession,
  removeWorkout,
  uploadBackup,
} from '../lib/api';

export interface WorkoutStoreState {
  workouts: Workout[];
  sessions: WorkoutSession[];
  loading: boolean;
  error: string | null;
  saveWorkout: (workout: Workout) => Promise<Workout>;
  duplicateWorkout: (workout: Workout) => Promise<Workout>;
  deleteWorkout: (id: string) => Promise<void>;
  seedStarterWorkouts: () => Promise<void>;
  logSession: (
    session: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }
  ) => Promise<WorkoutSession>;
  deleteSession: (id: string) => Promise<void>;
  exportBackup: () => Promise<BackupPayload>;
  importBackupJson: (
    rawText: string,
    mode?: 'merge' | 'replace'
  ) => Promise<{ workouts: number; sessions: number }>;
  clearError: () => void;
}

export function useWorkoutStore(): WorkoutStoreState {
  const { user, getIdToken } = useAuth();
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const hydrate = useCallback(async () => {
    const token = await getIdToken();
    const [loadedWorkouts, loadedSessions] = await Promise.all([
      fetchWorkouts(token),
      fetchSessions(token),
    ]);
    setWorkouts(loadedWorkouts);
    setSessions(loadedSessions);
  }, [getIdToken]);

  useEffect(() => {
    if (!user) {
      setWorkouts([]);
      setSessions([]);
      setLoading(false);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    hydrate()
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load your profile data.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, hydrate]);

  const saveWorkout = useCallback(
    async (workout: Workout): Promise<Workout> => {
      try {
        setError(null);
        const token = await getIdToken();
        const exists = workouts.some((w) => w.id === workout.id);
        const saved = await persistWorkout(token, workout, exists);
        await hydrate();
        return saved;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [getIdToken, workouts, hydrate]
  );

  const duplicateWorkout = useCallback(
    async (source: Workout): Promise<Workout> => {
      const now = new Date().toISOString();
      const copy: Workout = {
        ...source,
        id: createId(),
        title: `${source.title} (Copy)`.slice(0, 80),
        createdAt: now,
        updatedAt: now,
        exercises: source.exercises.map((ex) => ({ ...ex, id: createId() })),
      };
      try {
        setError(null);
        const token = await getIdToken();
        const saved = await persistWorkout(token, copy, false);
        await hydrate();
        return saved;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not duplicate routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [getIdToken, hydrate]
  );

  const deleteWorkout = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        const token = await getIdToken();
        await removeWorkout(token, id);
        await hydrate();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not delete routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [getIdToken, hydrate]
  );

  const seedStarterWorkouts = useCallback(async (): Promise<void> => {
    try {
      setError(null);
      const token = await getIdToken();
      const starters = buildStarterWorkouts();
      for (const starter of starters) {
        await persistWorkout(token, starter, false);
      }
      await hydrate();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load starter routines.';
      setError(message);
      throw new Error(message);
    }
  }, [getIdToken, hydrate]);

  const logSession = useCallback(
    async (
      input: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }
    ): Promise<WorkoutSession> => {
      try {
        setError(null);
        const token = await getIdToken();
        const saved = await persistSession(token, {
          ...input,
          id: createId(),
          completedAt: input.completedAt ?? new Date().toISOString(),
        });
        await hydrate();
        return saved;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save session log.';
        setError(message);
        throw new Error(message);
      }
    },
    [getIdToken, hydrate]
  );

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        const token = await getIdToken();
        await removeSession(token, id);
        await hydrate();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not delete session entry.';
        setError(message);
        throw new Error(message);
      }
    },
    [getIdToken, hydrate]
  );

  const exportBackup = useCallback(async (): Promise<BackupPayload> => {
    const token = await getIdToken();
    return fetchBackup(token);
  }, [getIdToken]);

  const importBackupJson = useCallback(
    async (
      rawText: string,
      mode: 'merge' | 'replace' = 'merge'
    ): Promise<{ workouts: number; sessions: number }> => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error('Selected file is not valid JSON.');
      }
      const token = await getIdToken();
      const result = await uploadBackup(token, parsed, mode);
      await hydrate();
      return result;
    },
    [getIdToken, hydrate]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    workouts,
    sessions,
    loading,
    error,
    saveWorkout,
    duplicateWorkout,
    deleteWorkout,
    seedStarterWorkouts,
    logSession,
    deleteSession,
    exportBackup,
    importBackupJson,
    clearError,
  };
}
