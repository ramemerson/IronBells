import { useCallback, useEffect, useState } from 'react';
import {
  BackupPayload,
  Workout,
  WorkoutSession,
  buildStarterWorkouts,
  createId,
  sanitizeBackupPayload,
} from '../domain/types';
import { WorkoutRepository, getWorkoutRepository } from '../storage/repository';

export interface WorkoutStoreState {
  workouts: Workout[];
  sessions: WorkoutSession[];
  loading: boolean;
  error: string | null;
  saveWorkout: (workout: Workout) => Promise<Workout>;
  duplicateWorkout: (workout: Workout) => Promise<Workout>;
  deleteWorkout: (id: string) => Promise<void>;
  seedStarterWorkouts: () => Promise<void>;
  logSession: (session: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }) => Promise<WorkoutSession>;
  deleteSession: (id: string) => Promise<void>;
  exportBackup: () => Promise<BackupPayload>;
  importBackupJson: (rawText: string, mode?: 'merge' | 'replace') => Promise<{ workouts: number; sessions: number }>;
  clearError: () => void;
}

export function useWorkoutStore(): WorkoutStoreState {
  const [repo, setRepo] = useState<WorkoutRepository | null>(null);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const hydrate = useCallback(async (repository: WorkoutRepository) => {
    const [loadedWorkouts, loadedSessions] = await Promise.all([
      repository.listWorkouts(),
      repository.listSessions(),
    ]);
    setWorkouts(loadedWorkouts);
    setSessions(loadedSessions);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const repository = await getWorkoutRepository();
        if (!active) return;
        setRepo(repository);
        await hydrate(repository);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to read on-device storage.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [hydrate]);

  const ensureRepo = useCallback(async (): Promise<WorkoutRepository> => {
    if (repo) return repo;
    const repository = await getWorkoutRepository();
    setRepo(repository);
    return repository;
  }, [repo]);

  const saveWorkout = useCallback(
    async (workout: Workout): Promise<Workout> => {
      try {
        setError(null);
        const repository = await ensureRepo();
        const saved = await repository.saveWorkout({
          ...workout,
          updatedAt: new Date().toISOString(),
        });
        await hydrate(repository);
        return saved;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save routine on this device.';
        setError(message);
        throw new Error(message);
      }
    },
    [ensureRepo, hydrate]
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
      return saveWorkout(copy);
    },
    [saveWorkout]
  );

  const deleteWorkout = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        const repository = await ensureRepo();
        await repository.deleteWorkout(id);
        await hydrate(repository);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not delete routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [ensureRepo, hydrate]
  );

  const seedStarterWorkouts = useCallback(async (): Promise<void> => {
    try {
      setError(null);
      const repository = await ensureRepo();
      const starters = buildStarterWorkouts();
      for (const starter of starters) {
        await repository.saveWorkout(starter);
      }
      await hydrate(repository);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load starter routines.';
      setError(message);
      throw new Error(message);
    }
  }, [ensureRepo, hydrate]);

  const logSession = useCallback(
    async (
      input: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }
    ): Promise<WorkoutSession> => {
      try {
        setError(null);
        const repository = await ensureRepo();
        const session: WorkoutSession = {
          ...input,
          id: createId(),
          completedAt: input.completedAt ?? new Date().toISOString(),
        };
        const saved = await repository.saveSession(session);
        await hydrate(repository);
        return saved;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save session log.';
        setError(message);
        throw new Error(message);
      }
    },
    [ensureRepo, hydrate]
  );

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        const repository = await ensureRepo();
        await repository.deleteSession(id);
        await hydrate(repository);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not delete session entry.';
        setError(message);
        throw new Error(message);
      }
    },
    [ensureRepo, hydrate]
  );

  const exportBackup = useCallback(async (): Promise<BackupPayload> => {
    const repository = await ensureRepo();
    return repository.exportBackup();
  }, [ensureRepo]);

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
      const payload = sanitizeBackupPayload(parsed);
      const repository = await ensureRepo();
      await repository.importBackup(payload, mode);
      await hydrate(repository);
      return {
        workouts: payload.workouts.length,
        sessions: payload.sessions.length,
      };
    },
    [ensureRepo, hydrate]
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
