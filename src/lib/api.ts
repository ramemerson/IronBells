import type { BackupPayload, Exercise, Workout, WorkoutSession } from '../domain/types';

export interface RoutineImportResponse {
  sourceSummary: string;
  title: string;
  description: string;
  exercises: Exercise[];
}

export async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });

  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export async function fetchWorkouts(token: string): Promise<Workout[]> {
  const data = await apiRequest<{ workouts: Workout[] }>('/api/v1/workouts', token);
  return data.workouts;
}

export async function persistWorkout(
  token: string,
  workout: Workout,
  isExisting: boolean
): Promise<Workout> {
  const endpoint = isExisting ? `/api/v1/workouts/${encodeURIComponent(workout.id)}` : '/api/v1/workouts';
  const method = isExisting ? 'PUT' : 'POST';
  const data = await apiRequest<{ workout: Workout }>(endpoint, token, {
    method,
    body: JSON.stringify(workout),
  });
  return data.workout;
}

export async function removeWorkout(token: string, id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(`/api/v1/workouts/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });
}

export async function fetchSessions(token: string): Promise<WorkoutSession[]> {
  const data = await apiRequest<{ sessions: WorkoutSession[] }>('/api/v1/sessions', token);
  return data.sessions;
}

export async function persistSession(
  token: string,
  session: Omit<WorkoutSession, 'id' | 'completedAt'> & { id?: string; completedAt?: string }
): Promise<WorkoutSession> {
  const data = await apiRequest<{ session: WorkoutSession }>('/api/v1/sessions', token, {
    method: 'POST',
    body: JSON.stringify(session),
  });
  return data.session;
}

export async function removeSession(token: string, id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(`/api/v1/sessions/${encodeURIComponent(id)}`, token, {
    method: 'DELETE',
  });
}

export async function fetchBackup(token: string): Promise<BackupPayload> {
  return apiRequest<BackupPayload>('/api/v1/backup', token);
}

export async function uploadBackup(
  token: string,
  payload: unknown,
  mode: 'merge' | 'replace'
): Promise<{ workouts: number; sessions: number }> {
  return apiRequest<{ workouts: number; sessions: number }>('/api/v1/backup', token, {
    method: 'POST',
    body: JSON.stringify({ payload, mode }),
  });
}

export async function importRoutineFromText(
  token: string,
  descriptionText: string
): Promise<RoutineImportResponse> {
  return apiRequest<RoutineImportResponse>('/api/v1/import/routine', token, {
    method: 'POST',
    body: JSON.stringify({ descriptionText }),
  });
}
