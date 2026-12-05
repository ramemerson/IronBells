export type ExerciseMode = 'sets' | 'timer';

export interface Exercise {
  id: string;
  name: string;
  mode: ExerciseMode;
  setsCount: number;       // Sets for 'sets' mode, or rounds for 'timer' mode (1..50)
  reps: number;            // Target reps when mode === 'sets' (1..500)
  durationSeconds: number; // Work timer seconds when mode === 'timer' (5..3600)
  restSeconds: number;     // Rest countdown between sets/rounds (0..600)
  notes: string;
}

export interface Workout {
  id: string;
  title: string;
  description: string;
  exercises: Exercise[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkoutSession {
  id: string;
  workoutId: string | null;
  workoutTitle: string;
  durationSeconds: number;
  exercisesCompleted: number;
  setsCompleted: number;
  notes: string;
  completedAt: string;
}

export interface BackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  workouts: Workout[];
  sessions: WorkoutSession[];
}

export interface SessionStats {
  totalSessions: number;
  totalMinutes: number;
  streakDays: number;
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyExercise(mode: ExerciseMode = 'sets'): Exercise {
  return {
    id: createId(),
    name: '',
    mode,
    setsCount: mode === 'sets' ? 3 : 3,
    reps: 10,
    durationSeconds: 45,
    restSeconds: mode === 'sets' ? 60 : 20,
    notes: '',
  };
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function estimateWorkoutSeconds(workout: Pick<Workout, 'exercises'>): number {
  return workout.exercises.reduce((total, ex) => {
    const rounds = Math.max(1, ex.setsCount);
    const workPerRound = ex.mode === 'timer' ? ex.durationSeconds : Math.max(20, ex.reps * 3);
    const restCount = Math.max(0, rounds - 1);
    // Include transition rest after finishing an exercise if restSeconds > 0
    return total + rounds * workPerRound + restCount * ex.restSeconds + Math.min(ex.restSeconds, 30);
  }, 0);
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationShort(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins < 60) {
    return secs === 0 ? `${mins} min` : `${mins}m ${secs}s`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins === 0 ? `${hours}h` : `${hours}h ${remMins}m`;
}

export function formatDateShort(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

export function formatTimeShort(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function computeSessionStats(sessions: WorkoutSession[]): SessionStats {
  const totalSessions = sessions.length;
  const totalSeconds = sessions.reduce((acc, s) => acc + Math.max(0, s.durationSeconds), 0);
  const totalMinutes = Math.round(totalSeconds / 60);

  if (sessions.length === 0) {
    return { totalSessions: 0, totalMinutes: 0, streakDays: 0 };
  }

  // Unique local calendar days (YYYY-MM-DD)
  const dayKeys = new Set<string>();
  for (const s of sessions) {
    const d = new Date(s.completedAt);
    if (!Number.isNaN(d.getTime())) {
      dayKeys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    }
  }

  const today = new Date();
  const toKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Allow streak to count if user trained today OR yesterday
  if (!dayKeys.has(toKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streakDays = 0;
  while (dayKeys.has(toKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { totalSessions, totalMinutes, streakDays };
}

export function validateWorkoutDraft(draft: {
  title: string;
  description: string;
  exercises: Exercise[];
}): string | null {
  if (!draft.title.trim()) {
    return 'Give your routine a title before saving.';
  }
  if (draft.title.trim().length > 80) {
    return 'Routine title must be 80 characters or fewer.';
  }
  if (draft.exercises.length === 0) {
    return 'Add at least one exercise to save this routine.';
  }
  for (let i = 0; i < draft.exercises.length; i += 1) {
    const ex = draft.exercises[i];
    if (!ex.name.trim()) {
      return `Exercise #${i + 1} needs a name.`;
    }
    if (ex.setsCount < 1 || ex.setsCount > 50) {
      return `${ex.name}: sets or rounds must be between 1 and 50.`;
    }
    if (ex.mode === 'sets' && (ex.reps < 1 || ex.reps > 500)) {
      return `${ex.name}: reps must be between 1 and 500.`;
    }
    if (ex.mode === 'timer' && (ex.durationSeconds < 5 || ex.durationSeconds > 3600)) {
      return `${ex.name}: timer duration must be between 5 and 3600 seconds.`;
    }
    if (ex.restSeconds < 0 || ex.restSeconds > 600) {
      return `${ex.name}: rest timer must be between 0 and 600 seconds.`;
    }
  }
  return null;
}

export function sanitizeExercise(raw: unknown): Exercise | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
  if (!name) return null;
  const mode: ExerciseMode = obj.mode === 'timer' ? 'timer' : 'sets';
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : createId(),
    name,
    mode,
    setsCount: clampInt(obj.setsCount, 1, 50, 3),
    reps: clampInt(obj.reps, 1, 500, 10),
    durationSeconds: clampInt(obj.durationSeconds, 5, 3600, 45),
    restSeconds: clampInt(obj.restSeconds, 0, 600, 30),
    notes: typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 180) : '',
  };
}

export function sanitizeBackupPayload(raw: unknown): BackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file must contain a valid JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.workouts) || !Array.isArray(obj.sessions)) {
    throw new Error('Backup file is missing workouts or sessions lists.');
  }

  const now = new Date().toISOString();
  const workouts: Workout[] = [];
  for (const item of obj.workouts) {
    if (!item || typeof item !== 'object') continue;
    const w = item as Record<string, unknown>;
    const title = typeof w.title === 'string' ? w.title.trim().slice(0, 80) : '';
    const exercises = Array.isArray(w.exercises)
      ? w.exercises.map(sanitizeExercise).filter((e): e is Exercise => e !== null)
      : [];
    if (!title || exercises.length === 0) continue;
    workouts.push({
      id: typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 64) : createId(),
      title,
      description: typeof w.description === 'string' ? w.description.trim().slice(0, 200) : '',
      exercises,
      createdAt: typeof w.createdAt === 'string' ? w.createdAt : now,
      updatedAt: typeof w.updatedAt === 'string' ? w.updatedAt : now,
    });
  }

  const sessions: WorkoutSession[] = [];
  for (const item of obj.sessions) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const workoutTitle = typeof s.workoutTitle === 'string' ? s.workoutTitle.trim().slice(0, 80) : '';
    if (!workoutTitle) continue;
    sessions.push({
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 64) : createId(),
      workoutId: typeof s.workoutId === 'string' ? s.workoutId.slice(0, 64) : null,
      workoutTitle,
      durationSeconds: clampInt(s.durationSeconds, 0, 86400, 0),
      exercisesCompleted: clampInt(s.exercisesCompleted, 0, 500, 0),
      setsCompleted: clampInt(s.setsCompleted, 0, 5000, 0),
      notes: typeof s.notes === 'string' ? s.notes.trim().slice(0, 240) : '',
      completedAt: typeof s.completedAt === 'string' ? s.completedAt : now,
    });
  }

  return {
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : now,
    workouts,
    sessions,
  };
}

export function buildStarterWorkouts(): Workout[] {
  const now = new Date().toISOString();
  return [
    {
      id: createId(),
      title: 'Heavy Foundry Full Body',
      description: 'Compound rep-based sets paired with a timed core finisher.',
      createdAt: now,
      updatedAt: now,
      exercises: [
        {
          id: createId(),
          name: 'Goblet Squats',
          mode: 'sets',
          setsCount: 4,
          reps: 10,
          durationSeconds: 45,
          restSeconds: 75,
          notes: 'Full depth, steady 2-second descent.',
        },
        {
          id: createId(),
          name: 'Push-Ups',
          mode: 'sets',
          setsCount: 4,
          reps: 12,
          durationSeconds: 45,
          restSeconds: 60,
          notes: 'Lock ribs down, chest to floor.',
        },
        {
          id: createId(),
          name: 'Bent-Over Rows',
          mode: 'sets',
          setsCount: 3,
          reps: 12,
          durationSeconds: 45,
          restSeconds: 60,
          notes: 'Pause briefly at the top of each pull.',
        },
        {
          id: createId(),
          name: 'Forearm Plank Hold',
          mode: 'timer',
          setsCount: 3,
          reps: 1,
          durationSeconds: 45,
          restSeconds: 30,
          notes: 'Brace glutes and keep hips level.',
        },
      ],
    },
    {
      id: createId(),
      title: 'Bulkhead HIIT Conditioning',
      description: 'Fast timed work-rest intervals designed for minimal gear.',
      createdAt: now,
      updatedAt: now,
      exercises: [
        {
          id: createId(),
          name: 'Jump Rope or High Knees',
          mode: 'timer',
          setsCount: 3,
          reps: 1,
          durationSeconds: 40,
          restSeconds: 20,
          notes: 'Light feet, steady cadence.',
        },
        {
          id: createId(),
          name: 'Kettlebell Swings',
          mode: 'timer',
          setsCount: 4,
          reps: 1,
          durationSeconds: 35,
          restSeconds: 25,
          notes: 'Snap hips forward; arms stay relaxed.',
        },
        {
          id: createId(),
          name: 'Mountain Climbers',
          mode: 'timer',
          setsCount: 3,
          reps: 1,
          durationSeconds: 30,
          restSeconds: 20,
          notes: 'Keep shoulders stacked over wrists.',
        },
        {
          id: createId(),
          name: 'Hollow Body Hold',
          mode: 'timer',
          setsCount: 2,
          reps: 1,
          durationSeconds: 40,
          restSeconds: 20,
          notes: 'Press lower back firmly into the mat.',
        },
      ],
    },
  ];
}
