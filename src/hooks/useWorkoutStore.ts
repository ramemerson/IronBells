import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackupPayload,
  Workout,
  WorkoutSession,
  buildStarterWorkouts,
  createId,
} from '../domain/types';
import {
  ApiUnavailableError,
  fetchBackup,
  fetchSessions,
  fetchWorkouts,
  persistSession,
  persistWorkout,
  removeSession,
  removeWorkout,
  uploadBackup,
} from '../lib/api';
import { browserLocalStore } from '../storage/localStore';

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
  refresh: () => Promise<void>;
  clearError: () => void;
}

export function useWorkoutStore(): WorkoutStoreState {
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const useBrowserFallbackRef = useRef<boolean>(false);

  const hydrateFromBrowser = useCallback(() => {
    setWorkouts(browserLocalStore.listWorkouts());
    setSessions(browserLocalStore.listSessions());
  }, []);

  const hydrate = useCallback(async () => {
    if (useBrowserFallbackRef.current) {
      hydrateFromBrowser();
      return;
    }

    try {
      const [loadedWorkouts, loadedSessions] = await Promise.all([
        fetchWorkouts(),
        fetchSessions(),
      ]);
      setWorkouts(loadedWorkouts);
      setSessions(loadedSessions);
    } catch (err) {
      if (err instanceof ApiUnavailableError) {
        useBrowserFallbackRef.current = true;
        hydrateFromBrowser();
        return;
      }
      throw err;
    }
  }, [hydrateFromBrowser]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    hydrate()
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load your workouts.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hydrate]);

  const saveWorkout = useCallback(
    async (workout: Workout): Promise<Workout> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveWorkout(workout);
          hydrateFromBrowser();
          return saved;
        }
        const exists = workouts.some((w) => w.id === workout.id);
        const saved = await persistWorkout(workout, exists);
        await hydrate();
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveWorkout(workout);
          hydrateFromBrowser();
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not save routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [workouts, hydrate, hydrateFromBrowser]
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
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveWorkout(copy);
          hydrateFromBrowser();
          return saved;
        }
        const saved = await persistWorkout(copy, false);
        await hydrate();
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveWorkout(copy);
          hydrateFromBrowser();
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not duplicate routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [hydrate, hydrateFromBrowser]
  );

  const deleteWorkout = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteWorkout(id);
          hydrateFromBrowser();
          return;
        }
        await removeWorkout(id);
        await hydrate();
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteWorkout(id);
          hydrateFromBrowser();
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not delete routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [hydrate, hydrateFromBrowser]
  );

  const seedStarterWorkouts = useCallback(async (): Promise<void> => {
    try {
      setError(null);
      const starters = buildStarterWorkouts();
      if (useBrowserFallbackRef.current) {
        for (const starter of starters) {
          browserLocalStore.saveWorkout(starter);
        }
        hydrateFromBrowser();
        return;
      }
      for (const starter of starters) {
        await persistWorkout(starter, false);
      }
      await hydrate();
    } catch (err) {
      if (err instanceof ApiUnavailableError) {
        useBrowserFallbackRef.current = true;
        const starters = buildStarterWorkouts();
        for (const starter of starters) {
          browserLocalStore.saveWorkout(starter);
        }
        hydrateFromBrowser();
        return;
      }
      const message = err instanceof Error ? err.message : 'Could not load starter routines.';
      setError(message);
      throw new Error(message);
    }
  }, [hydrate, hydrateFromBrowser]);

  const logSession = useCallback(
    async (
      input: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }
    ): Promise<WorkoutSession> => {
      const payload = {
        ...input,
        id: createId(),
        completedAt: input.completedAt ?? new Date().toISOString(),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveSession(payload);
          hydrateFromBrowser();
          return saved;
        }
        const saved = await persistSession(payload);
        await hydrate();
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveSession(payload);
          hydrateFromBrowser();
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not save session log.';
        setError(message);
        throw new Error(message);
      }
    },
    [hydrate, hydrateFromBrowser]
  );

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteSession(id);
          hydrateFromBrowser();
          return;
        }
        await removeSession(id);
        await hydrate();
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteSession(id);
          hydrateFromBrowser();
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not delete session entry.';
        setError(message);
        throw new Error(message);
      }
    },
    [hydrate, hydrateFromBrowser]
  );

  const exportBackup = useCallback(async (): Promise<BackupPayload> => {
    if (useBrowserFallbackRef.current) {
      return browserLocalStore.exportBackup();
    }
    try {
      return await fetchBackup();
    } catch (err) {
      if (err instanceof ApiUnavailableError) {
        useBrowserFallbackRef.current = true;
        return browserLocalStore.exportBackup();
      }
      throw err;
    }
  }, []);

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

      if (useBrowserFallbackRef.current) {
        const result = browserLocalStore.importBackup(parsed, mode);
        hydrateFromBrowser();
        return result;
      }

      try {
        const result = await uploadBackup(parsed, mode);
        await hydrate();
        return result;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const result = browserLocalStore.importBackup(parsed, mode);
          hydrateFromBrowser();
          return result;
        }
        throw err;
      }
    },
    [hydrate, hydrateFromBrowser]
  );

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    useBrowserFallbackRef.current = false;
    try {
      await hydrate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your workouts.');
    } finally {
      setLoading(false);
    }
  }, [hydrate]);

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
    refresh,
    clearError,
  };
}
