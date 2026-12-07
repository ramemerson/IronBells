import type {
  BackupPayload,
  Exercise,
  Profile,
  ScheduleEntry,
  Workout,
  WorkoutGroup,
  WorkoutSession,
  WorkoutStructure,
} from '../domain/types';

export interface RoutineImportResponse {
  sourceSummary: string;
  title: string;
  description: string;
  structure?: WorkoutStructure;
  roundsCount?: number;
  roundRestSeconds?: number;
  exercises: Exercise[];
}

export class ApiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiUnavailableError';
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  profileId?: string
): Promise<T> {
  let response: Response;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (profileId) {
      headers['X-Profile-Id'] = profileId;
    }

    response = await fetch(path, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiUnavailableError('Backend server is unreachable.');
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiUnavailableError(`Non-JSON response from ${path} (${response.status}).`);
  }

  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

// Profiles
export async function fetchProfiles(): Promise<Profile[]> {
  const data = await apiRequest<{ profiles: Profile[] }>('/api/v1/profiles');
  return data.profiles;
}

export async function createProfileApi(input: {
  id?: string;
  name: string;
  avatarColor: string;
}): Promise<Profile> {
  const data = await apiRequest<{ profile: Profile }>('/api/v1/profiles', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.profile;
}

export async function updateProfileApi(
  id: string,
  input: { name: string; avatarColor: string }
): Promise<Profile> {
  const data = await apiRequest<{ profile: Profile }>(
    `/api/v1/profiles/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    }
  );
  return data.profile;
}

export async function removeProfileApi(id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(`/api/v1/profiles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// Groups
export async function fetchGroups(profileId: string): Promise<WorkoutGroup[]> {
  const data = await apiRequest<{ groups: WorkoutGroup[] }>('/api/v1/groups', {}, profileId);
  return data.groups;
}

export async function persistGroup(
  group: WorkoutGroup,
  isExisting: boolean,
  profileId: string
): Promise<WorkoutGroup> {
  const endpoint = isExisting
    ? `/api/v1/groups/${encodeURIComponent(group.id)}`
    : '/api/v1/groups';
  const method = isExisting ? 'PUT' : 'POST';
  const data = await apiRequest<{ group: WorkoutGroup }>(
    endpoint,
    {
      method,
      body: JSON.stringify(group),
    },
    profileId
  );
  return data.group;
}

export async function removeGroup(id: string, profileId: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(
    `/api/v1/groups/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    profileId
  );
}

// Workouts
export async function fetchWorkouts(profileId: string): Promise<Workout[]> {
  const data = await apiRequest<{ workouts: Workout[] }>('/api/v1/workouts', {}, profileId);
  return data.workouts;
}

export async function persistWorkout(
  workout: Workout,
  isExisting: boolean,
  profileId: string
): Promise<Workout> {
  const endpoint = isExisting
    ? `/api/v1/workouts/${encodeURIComponent(workout.id)}`
    : '/api/v1/workouts';
  const method = isExisting ? 'PUT' : 'POST';
  const data = await apiRequest<{ workout: Workout }>(
    endpoint,
    {
      method,
      body: JSON.stringify(workout),
    },
    profileId
  );
  return data.workout;
}

export async function removeWorkout(id: string, profileId: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(
    `/api/v1/workouts/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    profileId
  );
}

// Sessions
export async function fetchSessions(profileId: string): Promise<WorkoutSession[]> {
  const data = await apiRequest<{ sessions: WorkoutSession[] }>('/api/v1/sessions', {}, profileId);
  return data.sessions;
}

export async function persistSession(
  session: Omit<WorkoutSession, 'id' | 'completedAt'> & { id?: string; completedAt?: string },
  profileId: string
): Promise<WorkoutSession> {
  const data = await apiRequest<{ session: WorkoutSession }>(
    '/api/v1/sessions',
    {
      method: 'POST',
      body: JSON.stringify(session),
    },
    profileId
  );
  return data.session;
}

export async function removeSession(id: string, profileId: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(
    `/api/v1/sessions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    profileId
  );
}

// Schedules
export async function fetchSchedules(profileId: string): Promise<ScheduleEntry[]> {
  const data = await apiRequest<{ schedules: ScheduleEntry[] }>('/api/v1/schedules', {}, profileId);
  return data.schedules;
}

export async function persistSchedule(
  entry: Omit<ScheduleEntry, 'id' | 'createdAt' | 'profileId'> & { id?: string },
  profileId: string
): Promise<ScheduleEntry> {
  const data = await apiRequest<{ schedule: ScheduleEntry }>(
    '/api/v1/schedules',
    {
      method: 'POST',
      body: JSON.stringify(entry),
    },
    profileId
  );
  return data.schedule;
}

export async function removeSchedule(id: string, profileId: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(
    `/api/v1/schedules/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    profileId
  );
}

// Backup
export async function fetchBackup(profileId: string): Promise<BackupPayload> {
  return apiRequest<BackupPayload>('/api/v1/backup', {}, profileId);
}

export async function uploadBackup(
  payload: unknown,
  mode: 'merge' | 'replace',
  profileId: string
): Promise<{ workouts: number; sessions: number }> {
  return apiRequest<{ workouts: number; sessions: number }>(
    '/api/v1/backup',
    {
      method: 'POST',
      body: JSON.stringify({ payload, mode }),
    },
    profileId
  );
}

export async function importRoutineFromText(
  descriptionText: string
): Promise<RoutineImportResponse> {
  return apiRequest<RoutineImportResponse>('/api/v1/import/routine', {
    method: 'POST',
    body: JSON.stringify({ descriptionText }),
  });
}
