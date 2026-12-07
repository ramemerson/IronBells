import {
  BackupPayload,
  DEFAULT_PROFILE_ID,
  Profile,
  ScheduleEntry,
  Workout,
  WorkoutGroup,
  WorkoutSession,
  createId,
  sanitizeBackupPayload,
} from '../domain/types';

const STORAGE_KEY = 'irondeck.v1.data';

interface BrowserStoreData {
  schemaVersion: 1;
  profiles: Profile[];
  groups: WorkoutGroup[];
  workouts: Workout[];
  sessions: WorkoutSession[];
  schedules: ScheduleEntry[];
}

function makeDefaultProfile(): Profile {
  return {
    id: DEFAULT_PROFILE_ID,
    name: 'Default',
    avatarColor: '#E89D24',
    createdAt: new Date(0).toISOString(),
  };
}

function normalizeProfiles(raw: unknown): Profile[] {
  const list: Profile[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : '';
      const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
      if (!id || !name) continue;
      list.push({
        id,
        name,
        avatarColor:
          typeof obj.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.avatarColor.trim())
            ? obj.avatarColor.trim().toUpperCase()
            : '#E89D24',
        createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
      });
    }
  }
  if (list.length === 0) list.push(makeDefaultProfile());
  return list;
}

function readLocal(): BrowserStoreData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        schemaVersion: 1,
        profiles: [makeDefaultProfile()],
        groups: [],
        workouts: [],
        sessions: [],
        schedules: [],
      };
    }
    const json = JSON.parse(raw) as Record<string, unknown>;
    const parsed = sanitizeBackupPayload(json);
    return {
      schemaVersion: 1,
      profiles: normalizeProfiles(json.profiles),
      groups: parsed.groups ?? [],
      workouts: parsed.workouts,
      sessions: parsed.sessions,
      schedules: parsed.schedules ?? [],
    };
  } catch {
    return {
      schemaVersion: 1,
      profiles: [makeDefaultProfile()],
      groups: [],
      workouts: [],
      sessions: [],
      schedules: [],
    };
  }
}

function writeLocal(data: BrowserStoreData): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export const browserLocalStore = {
  // Profiles
  listProfiles(): Profile[] {
    return [...readLocal().profiles].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  },

  saveProfile(profile: Profile): Profile {
    const data = readLocal();
    const index = data.profiles.findIndex((p) => p.id === profile.id);
    if (index >= 0) {
      const updated: Profile = {
        ...data.profiles[index],
        name: profile.name,
        avatarColor: profile.avatarColor,
      };
      data.profiles[index] = updated;
      writeLocal(data);
      return updated;
    }
    const created: Profile = {
      ...profile,
      createdAt: profile.createdAt || new Date().toISOString(),
    };
    data.profiles.push(created);
    writeLocal(data);
    return created;
  },

  deleteProfile(profileId: string): void {
    const data = readLocal();
    if (data.profiles.length <= 1) {
      throw new Error('Cannot delete the last remaining local profile.');
    }
    data.profiles = data.profiles.filter((p) => p.id !== profileId);
    data.workouts = data.workouts.filter((w) => (w.profileId || DEFAULT_PROFILE_ID) !== profileId);
    data.groups = data.groups.filter((g) => (g.profileId || DEFAULT_PROFILE_ID) !== profileId);
    data.sessions = data.sessions.filter((s) => (s.profileId || DEFAULT_PROFILE_ID) !== profileId);
    data.schedules = data.schedules.filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) !== profileId);
    writeLocal(data);
  },

  // Groups
  listGroups(profileId = DEFAULT_PROFILE_ID): WorkoutGroup[] {
    return readLocal()
      .groups.filter((g) => (g.profileId || DEFAULT_PROFILE_ID) === profileId)
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  saveGroup(group: WorkoutGroup): WorkoutGroup {
    const data = readLocal();
    const index = data.groups.findIndex((g) => g.id === group.id);
    const saved: WorkoutGroup = {
      ...group,
      profileId: group.profileId || DEFAULT_PROFILE_ID,
      createdAt: index >= 0 ? data.groups[index].createdAt : group.createdAt || new Date().toISOString(),
    };
    if (index >= 0) {
      data.groups[index] = saved;
    } else {
      data.groups.push(saved);
    }
    writeLocal(data);
    return saved;
  },

  deleteGroup(groupId: string, profileId = DEFAULT_PROFILE_ID): void {
    const data = readLocal();
    data.groups = data.groups.filter(
      (g) => !(g.id === groupId && (g.profileId || DEFAULT_PROFILE_ID) === profileId)
    );
    data.workouts = data.workouts.map((w) => (w.groupId === groupId ? { ...w, groupId: null } : w));
    writeLocal(data);
  },

  // Workouts
  listWorkouts(profileId = DEFAULT_PROFILE_ID): Workout[] {
    return readLocal()
      .workouts.filter((w) => (w.profileId || DEFAULT_PROFILE_ID) === profileId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  },

  saveWorkout(workout: Workout): Workout {
    const data = readLocal();
    const now = new Date().toISOString();
    const index = data.workouts.findIndex((w) => w.id === workout.id);
    const saved: Workout = {
      ...workout,
      profileId: workout.profileId || DEFAULT_PROFILE_ID,
      groupId: workout.groupId ?? null,
      autoAdvance: Boolean(workout.autoAdvance),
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
    data.schedules = data.schedules.filter((sc) => sc.workoutId !== id);
    writeLocal(data);
  },

  // Sessions
  listSessions(profileId = DEFAULT_PROFILE_ID): WorkoutSession[] {
    return readLocal()
      .sessions.filter((s) => (s.profileId || DEFAULT_PROFILE_ID) === profileId)
      .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  },

  saveSession(
    input: Omit<WorkoutSession, 'id' | 'completedAt'> & { id?: string; completedAt?: string }
  ): WorkoutSession {
    const data = readLocal();
    const saved: WorkoutSession = {
      ...input,
      id: input.id || createId(),
      profileId: input.profileId || DEFAULT_PROFILE_ID,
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

  // Schedules
  listSchedules(profileId = DEFAULT_PROFILE_ID): ScheduleEntry[] {
    return readLocal()
      .schedules.filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) === profileId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  },

  saveSchedule(entry: ScheduleEntry): ScheduleEntry {
    const data = readLocal();
    const index = data.schedules.findIndex((sc) => sc.id === entry.id);
    const saved: ScheduleEntry = {
      ...entry,
      profileId: entry.profileId || DEFAULT_PROFILE_ID,
      createdAt: index >= 0 ? data.schedules[index].createdAt : entry.createdAt || new Date().toISOString(),
    };
    if (index >= 0) {
      data.schedules[index] = saved;
    } else {
      data.schedules.push(saved);
    }
    writeLocal(data);
    return saved;
  },

  deleteSchedule(scheduleId: string, profileId = DEFAULT_PROFILE_ID): void {
    const data = readLocal();
    data.schedules = data.schedules.filter(
      (sc) => !(sc.id === scheduleId && (sc.profileId || DEFAULT_PROFILE_ID) === profileId)
    );
    writeLocal(data);
  },

  // Backup (scoped to profileId)
  exportBackup(profileId = DEFAULT_PROFILE_ID): BackupPayload {
    const data = readLocal();
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      workouts: data.workouts.filter((w) => (w.profileId || DEFAULT_PROFILE_ID) === profileId),
      sessions: data.sessions.filter((s) => (s.profileId || DEFAULT_PROFILE_ID) === profileId),
      groups: data.groups.filter((g) => (g.profileId || DEFAULT_PROFILE_ID) === profileId),
      schedules: data.schedules.filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) === profileId),
    };
  },

  importBackup(
    payload: unknown,
    mode: 'merge' | 'replace',
    profileId = DEFAULT_PROFILE_ID
  ): { workouts: number; sessions: number } {
    const sanitized = sanitizeBackupPayload(payload);
    const current = readLocal();

    if (mode === 'replace') {
      current.workouts = current.workouts.filter((w) => (w.profileId || DEFAULT_PROFILE_ID) !== profileId);
      current.sessions = current.sessions.filter((s) => (s.profileId || DEFAULT_PROFILE_ID) !== profileId);
      current.groups = current.groups.filter((g) => (g.profileId || DEFAULT_PROFILE_ID) !== profileId);
      current.schedules = current.schedules.filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) !== profileId);
    }

    const groupMap = new Map<string, WorkoutGroup>();
    for (const g of current.groups) groupMap.set(g.id, g);
    for (const g of sanitized.groups ?? []) groupMap.set(g.id, { ...g, profileId });

    const workoutMap = new Map<string, Workout>();
    for (const w of current.workouts) workoutMap.set(w.id, w);
    for (const w of sanitized.workouts) {
      workoutMap.set(w.id, {
        ...w,
        profileId,
        groupId: w.groupId && groupMap.has(w.groupId) ? w.groupId : null,
      });
    }

    const sessionMap = new Map<string, WorkoutSession>();
    for (const s of current.sessions) sessionMap.set(s.id, s);
    for (const s of sanitized.sessions) {
      if (!sessionMap.has(s.id)) {
        sessionMap.set(s.id, {
          ...s,
          profileId,
          workoutId: s.workoutId && workoutMap.has(s.workoutId) ? s.workoutId : null,
        });
      }
    }

    const scheduleMap = new Map<string, ScheduleEntry>();
    for (const sc of current.schedules) scheduleMap.set(sc.id, sc);
    for (const sc of sanitized.schedules ?? []) {
      if (workoutMap.has(sc.workoutId)) {
        scheduleMap.set(sc.id, { ...sc, profileId });
      }
    }

    writeLocal({
      schemaVersion: 1,
      profiles: current.profiles,
      groups: Array.from(groupMap.values()),
      workouts: Array.from(workoutMap.values()),
      sessions: Array.from(sessionMap.values()),
      schedules: Array.from(scheduleMap.values()),
    });

    return {
      workouts: sanitized.workouts.length,
      sessions: sanitized.sessions.length,
    };
  },
};
