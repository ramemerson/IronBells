import fs from 'fs/promises';
import path from 'path';
import {
  DEFAULT_PROFILE_ID,
  type Profile,
  type ScheduleEntry,
  type Workout,
  type WorkoutGroup,
  type WorkoutSession,
  sanitizeBackupPayload,
} from '../domain/types.ts';

interface LocalDataFile {
  schemaVersion: 1;
  profiles: Profile[];
  groups: WorkoutGroup[];
  workouts: Workout[];
  sessions: WorkoutSession[];
  schedules: ScheduleEntry[];
}

const DEFAULT_DATA_FILE = path.resolve(process.cwd(), 'data', 'irondeck-data.json');

function getDataFilePath(): string {
  if (process.env.DATA_FILE && process.env.DATA_FILE.trim()) {
    return path.resolve(process.env.DATA_FILE.trim());
  }
  return DEFAULT_DATA_FILE;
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
  if (list.length === 0) {
    list.push(makeDefaultProfile());
  }
  return list;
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
    const json = JSON.parse(raw) as Record<string, unknown>;
    const parsed = sanitizeBackupPayload(json);
    const profiles = normalizeProfiles(json.profiles);
    return {
      schemaVersion: 1,
      profiles,
      groups: parsed.groups ?? [],
      workouts: parsed.workouts,
      sessions: parsed.sessions,
      schedules: parsed.schedules ?? [],
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      return {
        schemaVersion: 1,
        profiles: [makeDefaultProfile()],
        groups: [],
        workouts: [],
        sessions: [],
        schedules: [],
      };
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

// Profiles
export async function fileListProfiles(): Promise<Profile[]> {
  const data = await readStore();
  return [...data.profiles].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export async function fileSaveProfile(profile: Profile): Promise<Profile> {
  return serializeWrite(async () => {
    const data = await readStore();
    const index = data.profiles.findIndex((p) => p.id === profile.id);
    if (index >= 0) {
      const updated: Profile = {
        ...data.profiles[index],
        name: profile.name,
        avatarColor: profile.avatarColor,
      };
      data.profiles[index] = updated;
      await writeStore(data);
      return updated;
    }
    const created: Profile = {
      ...profile,
      createdAt: profile.createdAt || new Date().toISOString(),
    };
    data.profiles.push(created);
    await writeStore(data);
    return created;
  });
}

export async function fileDeleteProfile(profileId: string): Promise<boolean> {
  return serializeWrite(async () => {
    const data = await readStore();
    if (data.profiles.length <= 1) {
      throw new Error('Cannot delete the last remaining local profile.');
    }
    const before = data.profiles.length;
    data.profiles = data.profiles.filter((p) => p.id !== profileId);
    if (data.profiles.length === before) return false;

    data.workouts = data.workouts.filter((w) => (w.profileId || DEFAULT_PROFILE_ID) !== profileId);
    data.groups = data.groups.filter((g) => (g.profileId || DEFAULT_PROFILE_ID) !== profileId);
    data.sessions = data.sessions.filter((s) => (s.profileId || DEFAULT_PROFILE_ID) !== profileId);
    data.schedules = data.schedules.filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) !== profileId);
    await writeStore(data);
    return true;
  });
}

// Groups
export async function fileListGroups(profileId = DEFAULT_PROFILE_ID): Promise<WorkoutGroup[]> {
  const data = await readStore();
  return data.groups
    .filter((g) => (g.profileId || DEFAULT_PROFILE_ID) === profileId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function fileSaveGroup(group: WorkoutGroup): Promise<WorkoutGroup> {
  return serializeWrite(async () => {
    const data = await readStore();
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
    await writeStore(data);
    return saved;
  });
}

export async function fileDeleteGroup(groupId: string, profileId = DEFAULT_PROFILE_ID): Promise<boolean> {
  return serializeWrite(async () => {
    const data = await readStore();
    const before = data.groups.length;
    data.groups = data.groups.filter(
      (g) => !(g.id === groupId && (g.profileId || DEFAULT_PROFILE_ID) === profileId)
    );
    if (data.groups.length === before) return false;
    data.workouts = data.workouts.map((w) => (w.groupId === groupId ? { ...w, groupId: null } : w));
    await writeStore(data);
    return true;
  });
}

// Workouts
export async function fileListWorkouts(profileId = DEFAULT_PROFILE_ID): Promise<Workout[]> {
  const data = await readStore();
  return data.workouts
    .filter((w) => (w.profileId || DEFAULT_PROFILE_ID) === profileId)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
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
      profileId: workout.profileId || DEFAULT_PROFILE_ID,
      groupId: workout.groupId ?? null,
      autoAdvance: Boolean(workout.autoAdvance),
      createdAt:
        existingIndex >= 0 ? data.workouts[existingIndex].createdAt : workout.createdAt || now,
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
    data.schedules = data.schedules.filter((sc) => sc.workoutId !== workoutId);
    await writeStore(data);
    return true;
  });
}

// Sessions
export async function fileListSessions(profileId = DEFAULT_PROFILE_ID): Promise<WorkoutSession[]> {
  const data = await readStore();
  return data.sessions
    .filter((s) => (s.profileId || DEFAULT_PROFILE_ID) === profileId)
    .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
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
      profileId: session.profileId || DEFAULT_PROFILE_ID,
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

// Schedules
export async function fileListSchedules(profileId = DEFAULT_PROFILE_ID): Promise<ScheduleEntry[]> {
  const data = await readStore();
  return data.schedules
    .filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) === profileId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

export async function fileSaveSchedule(entry: ScheduleEntry): Promise<ScheduleEntry> {
  return serializeWrite(async () => {
    const data = await readStore();
    const workoutExists = data.workouts.some((w) => w.id === entry.workoutId);
    if (!workoutExists) {
      throw new Error('Selected workout routine no longer exists.');
    }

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
    await writeStore(data);
    return saved;
  });
}

export async function fileDeleteSchedule(
  scheduleId: string,
  profileId = DEFAULT_PROFILE_ID
): Promise<boolean> {
  return serializeWrite(async () => {
    const data = await readStore();
    const before = data.schedules.length;
    data.schedules = data.schedules.filter(
      (sc) => !(sc.id === scheduleId && (sc.profileId || DEFAULT_PROFILE_ID) === profileId)
    );
    if (data.schedules.length === before) return false;
    await writeStore(data);
    return true;
  });
}

// Backup Import (scoped to profileId)
export async function fileImportBackupData(
  importedWorkouts: Workout[],
  importedSessions: WorkoutSession[],
  importedGroups: WorkoutGroup[],
  importedSchedules: ScheduleEntry[],
  mode: 'merge' | 'replace',
  profileId = DEFAULT_PROFILE_ID
): Promise<{ workouts: number; sessions: number }> {
  return serializeWrite(async () => {
    const data = await readStore();

    if (mode === 'replace') {
      data.workouts = data.workouts.filter((w) => (w.profileId || DEFAULT_PROFILE_ID) !== profileId);
      data.sessions = data.sessions.filter((s) => (s.profileId || DEFAULT_PROFILE_ID) !== profileId);
      data.groups = data.groups.filter((g) => (g.profileId || DEFAULT_PROFILE_ID) !== profileId);
      data.schedules = data.schedules.filter((sc) => (sc.profileId || DEFAULT_PROFILE_ID) !== profileId);
    }

    const groupMap = new Map<string, WorkoutGroup>();
    for (const g of data.groups) groupMap.set(g.id, g);
    for (const g of importedGroups) {
      groupMap.set(g.id, { ...g, profileId });
    }

    const workoutMap = new Map<string, Workout>();
    for (const w of data.workouts) workoutMap.set(w.id, w);
    for (const w of importedWorkouts) {
      workoutMap.set(w.id, {
        ...w,
        profileId,
        groupId: w.groupId && groupMap.has(w.groupId) ? w.groupId : null,
      });
    }

    const sessionMap = new Map<string, WorkoutSession>();
    for (const s of data.sessions) sessionMap.set(s.id, s);
    for (const s of importedSessions) {
      if (!sessionMap.has(s.id)) {
        sessionMap.set(s.id, {
          ...s,
          profileId,
          workoutId: s.workoutId && workoutMap.has(s.workoutId) ? s.workoutId : null,
        });
      }
    }

    const scheduleMap = new Map<string, ScheduleEntry>();
    for (const sc of data.schedules) scheduleMap.set(sc.id, sc);
    for (const sc of importedSchedules) {
      if (workoutMap.has(sc.workoutId)) {
        scheduleMap.set(sc.id, { ...sc, profileId });
      }
    }

    data.groups = Array.from(groupMap.values());
    data.workouts = Array.from(workoutMap.values());
    data.sessions = Array.from(sessionMap.values());
    data.schedules = Array.from(scheduleMap.values());

    await writeStore(data);
    return {
      workouts: importedWorkouts.length,
      sessions: importedSessions.length,
    };
  });
}
