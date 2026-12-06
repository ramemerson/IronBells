import type {
  BackupPayload,
  Exercise,
  Workout,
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

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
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

export async function fetchWorkouts(): Promise<Workout[]> {
  const data = await apiRequest<{ workouts: Workout[] }>('/api/v1/workouts');
  return data.workouts;
}

export async function persistWorkout(workout: Workout, isExisting: boolean): Promise<Workout> {
  const endpoint = isExisting
    ? `/api/v1/workouts/${encodeURIComponent(workout.id)}`
    : '/api/v1/workouts';
  const method = isExisting ? 'PUT' : 'POST';
  const data = await apiRequest<{ workout: Workout }>(endpoint, {
    method,
    body: JSON.stringify(workout),
  });
  return data.workout;
}

export async function removeWorkout(id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(`/api/v1/workouts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchSessions(): Promise<WorkoutSession[]> {
  const data = await apiRequest<{ sessions: WorkoutSession[] }>('/api/v1/sessions');
  return data.sessions;
}

export async function persistSession(
  session: Omit<WorkoutSession, 'id' | 'completedAt'> & { id?: string; completedAt?: string }
): Promise<WorkoutSession> {
  const data = await apiRequest<{ session: WorkoutSession }>('/api/v1/sessions', {
    method: 'POST',
    body: JSON.stringify(session),
  });
  return data.session;
}

export async function removeSession(id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(`/api/v1/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchBackup(): Promise<BackupPayload> {
  return apiRequest<BackupPayload>('/api/v1/backup');
}

export async function uploadBackup(
  payload: unknown,
  mode: 'merge' | 'replace'
): Promise<{ workouts: number; sessions: number }> {
  return apiRequest<{ workouts: number; sessions: number }>('/api/v1/backup', {
    method: 'POST',
    body: JSON.stringify({ payload, mode }),
  });
}

export async function importRoutineFromText(
  descriptionText: string
): Promise<RoutineImportResponse> {
  return apiRequest<RoutineImportResponse>('/api/v1/import/routine', {
    method: 'POST',
    body: JSON.stringify({ descriptionText }),
  });
}
