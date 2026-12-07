import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackupPayload,
  DEFAULT_PROFILE_ID,
  Profile,
  ScheduleEntry,
  Workout,
  WorkoutGroup,
  WorkoutSession,
  buildStarterWorkouts,
  createId,
} from '../domain/types';
import {
  ApiUnavailableError,
  createProfileApi,
  fetchBackup,
  fetchGroups,
  fetchProfiles,
  fetchSchedules,
  fetchSessions,
  fetchWorkouts,
  persistGroup,
  persistSchedule,
  persistSession,
  persistWorkout,
  removeGroup,
  removeProfileApi,
  removeSchedule,
  removeSession,
  removeWorkout,
  updateProfileApi,
  uploadBackup,
} from '../lib/api';
import { browserLocalStore } from '../storage/localStore';

const ACTIVE_PROFILE_STORAGE_KEY = 'irondeck_active_profile_v1';

function readSavedProfileId(): string {
  try {
    const saved = window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    if (saved && /^[A-Za-z0-9_-]{1,80}$/.test(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PROFILE_ID;
}

export interface WorkoutStoreState {
  profiles: Profile[];
  activeProfileId: string;
  activeProfile: Profile;
  groups: WorkoutGroup[];
  workouts: Workout[];
  sessions: WorkoutSession[];
  schedules: ScheduleEntry[];
  loading: boolean;
  error: string | null;
  setActiveProfileId: (profileId: string) => void;
  createProfile: (name: string, avatarColor: string) => Promise<Profile>;
  updateProfile: (id: string, name: string, avatarColor: string) => Promise<Profile>;
  deleteProfile: (id: string) => Promise<void>;
  createGroup: (name: string) => Promise<WorkoutGroup>;
  renameGroup: (id: string, name: string) => Promise<WorkoutGroup>;
  deleteGroup: (id: string) => Promise<void>;
  saveWorkout: (workout: Workout) => Promise<Workout>;
  duplicateWorkout: (workout: Workout) => Promise<Workout>;
  deleteWorkout: (id: string) => Promise<void>;
  seedStarterWorkouts: () => Promise<void>;
  logSession: (
    session: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }
  ) => Promise<WorkoutSession>;
  deleteSession: (id: string) => Promise<void>;
  addScheduleEntry: (
    entry: Omit<ScheduleEntry, 'id' | 'createdAt' | 'profileId'>
  ) => Promise<ScheduleEntry>;
  deleteScheduleEntry: (id: string) => Promise<void>;
  exportBackup: () => Promise<BackupPayload>;
  importBackupJson: (
    rawText: string,
    mode?: 'merge' | 'replace'
  ) => Promise<{ workouts: number; sessions: number }>;
  refresh: () => Promise<void>;
  clearError: () => void;
}

export function useWorkoutStore(): WorkoutStoreState {
  const [profiles, setProfiles] = useState<Profile[]>([
    {
      id: DEFAULT_PROFILE_ID,
      name: 'Default',
      avatarColor: '#E89D24',
      createdAt: new Date(0).toISOString(),
    },
  ]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(readSavedProfileId);
  const [groups, setGroups] = useState<WorkoutGroup[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [schedules, setSchedules] = useState<ScheduleEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const useBrowserFallbackRef = useRef<boolean>(false);

  const setActiveProfileId = useCallback((nextId: string) => {
    setActiveProfileIdState(nextId);
    try {
      window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, nextId);
    } catch {
      // ignore
    }
  }, []);

  const activeProfile = useMemo<Profile>(() => {
    return (
      profiles.find((p) => p.id === activeProfileId) ??
      profiles[0] ?? {
        id: DEFAULT_PROFILE_ID,
        name: 'Default',
        avatarColor: '#E89D24',
        createdAt: new Date(0).toISOString(),
      }
    );
  }, [profiles, activeProfileId]);

  const hydrateFromBrowser = useCallback(
    (targetProfileId: string) => {
      const loadedProfiles = browserLocalStore.listProfiles();
      setProfiles(loadedProfiles);
      const effectiveId = loadedProfiles.some((p) => p.id === targetProfileId)
        ? targetProfileId
        : loadedProfiles[0]?.id ?? DEFAULT_PROFILE_ID;
      if (effectiveId !== targetProfileId) {
        setActiveProfileId(effectiveId);
      }
      setGroups(browserLocalStore.listGroups(effectiveId));
      setWorkouts(browserLocalStore.listWorkouts(effectiveId));
      setSessions(browserLocalStore.listSessions(effectiveId));
      setSchedules(browserLocalStore.listSchedules(effectiveId));
    },
    [setActiveProfileId]
  );

  const hydrate = useCallback(
    async (targetProfileId = activeProfileId) => {
      if (useBrowserFallbackRef.current) {
        hydrateFromBrowser(targetProfileId);
        return;
      }

      try {
        const loadedProfiles = await fetchProfiles();
        setProfiles(loadedProfiles);
        const effectiveId = loadedProfiles.some((p) => p.id === targetProfileId)
          ? targetProfileId
          : loadedProfiles[0]?.id ?? DEFAULT_PROFILE_ID;

        if (effectiveId !== targetProfileId) {
          setActiveProfileId(effectiveId);
        }

        const [loadedGroups, loadedWorkouts, loadedSessions, loadedSchedules] = await Promise.all([
          fetchGroups(effectiveId),
          fetchWorkouts(effectiveId),
          fetchSessions(effectiveId),
          fetchSchedules(effectiveId),
        ]);
        setGroups(loadedGroups);
        setWorkouts(loadedWorkouts);
        setSessions(loadedSessions);
        setSchedules(loadedSchedules);
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          hydrateFromBrowser(targetProfileId);
          return;
        }
        throw err;
      }
    },
    [activeProfileId, hydrateFromBrowser, setActiveProfileId]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    hydrate(activeProfileId)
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
  }, [activeProfileId, hydrate]);

  // Profiles
  const createProfile = useCallback(
    async (name: string, avatarColor: string): Promise<Profile> => {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) throw new Error('Profile name is required.');
      const newProfile: Profile = {
        id: createId(),
        name: trimmed,
        avatarColor,
        createdAt: new Date().toISOString(),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveProfile(newProfile);
          setActiveProfileId(saved.id);
          hydrateFromBrowser(saved.id);
          return saved;
        }
        const saved = await createProfileApi(newProfile);
        setActiveProfileId(saved.id);
        await hydrate(saved.id);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveProfile(newProfile);
          setActiveProfileId(saved.id);
          hydrateFromBrowser(saved.id);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not create profile.';
        setError(message);
        throw new Error(message);
      }
    },
    [hydrate, hydrateFromBrowser, setActiveProfileId]
  );

  const updateProfile = useCallback(
    async (id: string, name: string, avatarColor: string): Promise<Profile> => {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) throw new Error('Profile name is required.');
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveProfile({
            id,
            name: trimmed,
            avatarColor,
            createdAt: new Date().toISOString(),
          });
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const saved = await updateProfileApi(id, { name: trimmed, avatarColor });
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveProfile({
            id,
            name: trimmed,
            avatarColor,
            createdAt: new Date().toISOString(),
          });
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not update profile.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const deleteProfile = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        const fallbackNext = profiles.find((p) => p.id !== id)?.id ?? DEFAULT_PROFILE_ID;
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteProfile(id);
          const nextId = activeProfileId === id ? fallbackNext : activeProfileId;
          setActiveProfileId(nextId);
          hydrateFromBrowser(nextId);
          return;
        }
        await removeProfileApi(id);
        const nextId = activeProfileId === id ? fallbackNext : activeProfileId;
        setActiveProfileId(nextId);
        await hydrate(nextId);
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteProfile(id);
          const nextId =
            activeProfileId === id
              ? profiles.find((p) => p.id !== id)?.id ?? DEFAULT_PROFILE_ID
              : activeProfileId;
          setActiveProfileId(nextId);
          hydrateFromBrowser(nextId);
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not delete profile.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser, profiles, setActiveProfileId]
  );

  // Groups
  const createGroup = useCallback(
    async (name: string): Promise<WorkoutGroup> => {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) throw new Error('Group name is required.');
      const group: WorkoutGroup = {
        id: createId(),
        profileId: activeProfileId,
        name: trimmed,
        createdAt: new Date().toISOString(),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveGroup(group);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const saved = await persistGroup(group, false, activeProfileId);
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveGroup(group);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not create workout group.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const renameGroup = useCallback(
    async (id: string, name: string): Promise<WorkoutGroup> => {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) throw new Error('Group name is required.');
      const group: WorkoutGroup = {
        id,
        profileId: activeProfileId,
        name: trimmed,
        createdAt: new Date().toISOString(),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveGroup(group);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const saved = await persistGroup(group, true, activeProfileId);
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveGroup(group);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not rename workout group.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const deleteGroup = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteGroup(id, activeProfileId);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        await removeGroup(id, activeProfileId);
        await hydrate(activeProfileId);
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteGroup(id, activeProfileId);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not delete workout group.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  // Workouts
  const saveWorkout = useCallback(
    async (workout: Workout): Promise<Workout> => {
      const scoped: Workout = { ...workout, profileId: activeProfileId };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveWorkout(scoped);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const exists = workouts.some((w) => w.id === scoped.id);
        const saved = await persistWorkout(scoped, exists, activeProfileId);
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveWorkout(scoped);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not save routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, workouts, hydrate, hydrateFromBrowser]
  );

  const duplicateWorkout = useCallback(
    async (source: Workout): Promise<Workout> => {
      const now = new Date().toISOString();
      const copy: Workout = {
        ...source,
        id: createId(),
        profileId: activeProfileId,
        title: `${source.title} (Copy)`.slice(0, 80),
        createdAt: now,
        updatedAt: now,
        exercises: source.exercises.map((ex) => ({ ...ex, id: createId() })),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveWorkout(copy);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const saved = await persistWorkout(copy, false, activeProfileId);
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveWorkout(copy);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not duplicate routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const deleteWorkout = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteWorkout(id);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        await removeWorkout(id, activeProfileId);
        await hydrate(activeProfileId);
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteWorkout(id);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not delete routine.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const seedStarterWorkouts = useCallback(async (): Promise<void> => {
    try {
      setError(null);
      const starters = buildStarterWorkouts(activeProfileId);
      if (useBrowserFallbackRef.current) {
        for (const starter of starters) {
          browserLocalStore.saveWorkout(starter);
        }
        hydrateFromBrowser(activeProfileId);
        return;
      }
      for (const starter of starters) {
        await persistWorkout(starter, false, activeProfileId);
      }
      await hydrate(activeProfileId);
    } catch (err) {
      if (err instanceof ApiUnavailableError) {
        useBrowserFallbackRef.current = true;
        const starters = buildStarterWorkouts(activeProfileId);
        for (const starter of starters) {
          browserLocalStore.saveWorkout(starter);
        }
        hydrateFromBrowser(activeProfileId);
        return;
      }
      const message = err instanceof Error ? err.message : 'Could not load starter routines.';
      setError(message);
      throw new Error(message);
    }
  }, [activeProfileId, hydrate, hydrateFromBrowser]);

  // Sessions
  const logSession = useCallback(
    async (
      input: Omit<WorkoutSession, 'id' | 'completedAt'> & { completedAt?: string }
    ): Promise<WorkoutSession> => {
      const payload = {
        ...input,
        id: createId(),
        profileId: activeProfileId,
        completedAt: input.completedAt ?? new Date().toISOString(),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveSession(payload);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const saved = await persistSession(payload, activeProfileId);
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveSession(payload);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not save session log.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteSession(id);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        await removeSession(id, activeProfileId);
        await hydrate(activeProfileId);
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteSession(id);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not delete session entry.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  // Schedules
  const addScheduleEntry = useCallback(
    async (
      input: Omit<ScheduleEntry, 'id' | 'createdAt' | 'profileId'>
    ): Promise<ScheduleEntry> => {
      const entry: ScheduleEntry = {
        ...input,
        id: createId(),
        profileId: activeProfileId,
        createdAt: new Date().toISOString(),
      };
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          const saved = browserLocalStore.saveSchedule(entry);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const saved = await persistSchedule(entry, activeProfileId);
        await hydrate(activeProfileId);
        return saved;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const saved = browserLocalStore.saveSchedule(entry);
          hydrateFromBrowser(activeProfileId);
          return saved;
        }
        const message = err instanceof Error ? err.message : 'Could not schedule workout.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const deleteScheduleEntry = useCallback(
    async (id: string): Promise<void> => {
      try {
        setError(null);
        if (useBrowserFallbackRef.current) {
          browserLocalStore.deleteSchedule(id, activeProfileId);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        await removeSchedule(id, activeProfileId);
        await hydrate(activeProfileId);
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          browserLocalStore.deleteSchedule(id, activeProfileId);
          hydrateFromBrowser(activeProfileId);
          return;
        }
        const message = err instanceof Error ? err.message : 'Could not remove scheduled workout.';
        setError(message);
        throw new Error(message);
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  // Backup
  const exportBackup = useCallback(async (): Promise<BackupPayload> => {
    if (useBrowserFallbackRef.current) {
      return browserLocalStore.exportBackup(activeProfileId);
    }
    try {
      return await fetchBackup(activeProfileId);
    } catch (err) {
      if (err instanceof ApiUnavailableError) {
        useBrowserFallbackRef.current = true;
        return browserLocalStore.exportBackup(activeProfileId);
      }
      throw err;
    }
  }, [activeProfileId]);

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
        const result = browserLocalStore.importBackup(parsed, mode, activeProfileId);
        hydrateFromBrowser(activeProfileId);
        return result;
      }

      try {
        const result = await uploadBackup(parsed, mode, activeProfileId);
        await hydrate(activeProfileId);
        return result;
      } catch (err) {
        if (err instanceof ApiUnavailableError) {
          useBrowserFallbackRef.current = true;
          const result = browserLocalStore.importBackup(parsed, mode, activeProfileId);
          hydrateFromBrowser(activeProfileId);
          return result;
        }
        throw err;
      }
    },
    [activeProfileId, hydrate, hydrateFromBrowser]
  );

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    useBrowserFallbackRef.current = false;
    try {
      await hydrate(activeProfileId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your workouts.');
    } finally {
      setLoading(false);
    }
  }, [activeProfileId, hydrate]);

  const clearError = useCallback(() => setError(null), []);

  return {
    profiles,
    activeProfileId: activeProfile.id,
    activeProfile,
    groups,
    workouts,
    sessions,
    schedules,
    loading,
    error,
    setActiveProfileId,
    createProfile,
    updateProfile,
    deleteProfile,
    createGroup,
    renameGroup,
    deleteGroup,
    saveWorkout,
    duplicateWorkout,
    deleteWorkout,
    seedStarterWorkouts,
    logSession,
    deleteSession,
    addScheduleEntry,
    deleteScheduleEntry,
    exportBackup,
    importBackupJson,
    refresh,
    clearError,
  };
}
