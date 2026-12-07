export type ExerciseMode = 'sets' | 'timer' | 'break';

export type WorkoutStructure = 'standard' | 'circuit';

export type ScheduleType = 'weekly' | 'monthly';

export const DEFAULT_PROFILE_ID = 'default';

export interface Profile {
  id: string;
  name: string;
  avatarColor: string;
  createdAt: string;
}

export interface WorkoutGroup {
  id: string;
  profileId: string;
  name: string;
  createdAt: string;
}

export interface ScheduleEntry {
  id: string;
  profileId: string;
  scheduleType: ScheduleType;
  dayOfWeek: number | null; // 0 = Sun .. 6 = Sat (when scheduleType === 'weekly')
  scheduledDate: string | null; // YYYY-MM-DD (when scheduleType === 'monthly')
  workoutId: string;
  notes: string;
  sortOrder: number;
  createdAt: string;
}

export interface Exercise {
  id: string;
  name: string;
  mode: ExerciseMode;
  setsCount: number; // Sets for 'sets' mode, rounds for 'timer' mode (1..50), 1 for 'break' or circuit
  reps: number; // Target reps when mode === 'sets' (1..500)
  durationSeconds: number; // Work timer seconds ('timer') or break seconds ('break') (5..3600)
  restSeconds: number; // Optional rest countdown after each set/exercise (0..600)
  notes: string;
}

export interface Workout {
  id: string;
  profileId?: string;
  groupId?: string | null;
  title: string;
  description: string;
  structure: WorkoutStructure;
  roundsCount: number; // Total circuit rounds when structure === 'circuit' (1..50)
  roundRestSeconds: number; // Optional timed break between circuit rounds (0..600)
  autoAdvance?: boolean; // Hands-free automatic progression through work/break/rest steps
  exercises: Exercise[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkoutSession {
  id: string;
  profileId?: string;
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
  groups?: WorkoutGroup[];
  schedules?: ScheduleEntry[];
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

export function createEmptyExercise(
  mode: ExerciseMode = 'sets',
  structure: WorkoutStructure = 'standard'
): Exercise {
  if (mode === 'break') {
    return {
      id: createId(),
      name: 'Rest Break',
      mode: 'break',
      setsCount: 1,
      reps: 1,
      durationSeconds: 60,
      restSeconds: 0,
      notes: '',
    };
  }

  return {
    id: createId(),
    name: '',
    mode,
    setsCount: structure === 'circuit' ? 1 : 3,
    reps: 10,
    durationSeconds: 45,
    restSeconds: structure === 'circuit' ? 0 : mode === 'sets' ? 60 : 20,
    notes: '',
  };
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeExerciseMode(raw: unknown): ExerciseMode {
  if (raw === 'timer' || raw === 'break') return raw;
  return 'sets';
}

export function normalizeWorkoutStructure(raw: unknown): WorkoutStructure {
  return raw === 'circuit' ? 'circuit' : 'standard';
}

export function normalizeScheduleType(raw: unknown): ScheduleType {
  return raw === 'monthly' ? 'monthly' : 'weekly';
}

export function estimateWorkoutSeconds(
  workout: Pick<Workout, 'exercises'> &
    Partial<Pick<Workout, 'structure' | 'roundsCount' | 'roundRestSeconds'>>
): number {
  const structure = workout.structure === 'circuit' ? 'circuit' : 'standard';

  if (structure === 'circuit') {
    const rounds = Math.max(1, workout.roundsCount ?? 1);
    const roundRest = Math.max(0, workout.roundRestSeconds ?? 0);
    const oneRoundSeconds = workout.exercises.reduce((total, ex, idx) => {
      const work =
        ex.mode === 'break' || ex.mode === 'timer'
          ? ex.durationSeconds
          : Math.max(18, ex.reps * 2.5);
      const isLastInRound = idx === workout.exercises.length - 1;
      const transitionRest = ex.mode === 'break' || isLastInRound ? 0 : ex.restSeconds;
      return total + work + transitionRest;
    }, 0);
    return Math.round(rounds * oneRoundSeconds + Math.max(0, rounds - 1) * roundRest);
  }

  return workout.exercises.reduce((total, ex) => {
    if (ex.mode === 'break') {
      return total + ex.durationSeconds;
    }
    const rounds = Math.max(1, ex.setsCount);
    const workPerRound = ex.mode === 'timer' ? ex.durationSeconds : Math.max(20, ex.reps * 3);
    const restCount = Math.max(0, rounds - 1);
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

  const dayKeys = new Set<string>();
  for (const s of sessions) {
    const d = new Date(s.completedAt);
    if (!Number.isNaN(d.getTime())) {
      dayKeys.add(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      );
    }
  }

  const today = new Date();
  const toKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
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
  structure?: WorkoutStructure;
  roundsCount?: number;
  roundRestSeconds?: number;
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

  const nonBreakCount = draft.exercises.filter((ex) => ex.mode !== 'break').length;
  if (nonBreakCount === 0) {
    return 'Add at least one exercise alongside your timed breaks.';
  }

  if (draft.structure === 'circuit') {
    const rounds = draft.roundsCount ?? 1;
    if (rounds < 1 || rounds > 50) {
      return 'Circuit rounds must be between 1 and 50.';
    }
    const roundRest = draft.roundRestSeconds ?? 0;
    if (roundRest < 0 || roundRest > 600) {
      return 'Break between rounds must be between 0 and 600 seconds.';
    }
  }

  for (let i = 0; i < draft.exercises.length; i += 1) {
    const ex = draft.exercises[i];
    if (!ex.name.trim()) {
      return `Step #${i + 1} needs a name.`;
    }
    if (ex.mode === 'break') {
      if (ex.durationSeconds < 5 || ex.durationSeconds > 3600) {
        return `${ex.name}: break duration must be between 5 and 3600 seconds.`;
      }
      continue;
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
  const mode = normalizeExerciseMode(obj.mode);
  const rawName = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
  const name = rawName || (mode === 'break' ? 'Rest Break' : '');
  if (!name) return null;

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : createId(),
    name,
    mode,
    setsCount: mode === 'break' ? 1 : clampInt(obj.setsCount, 1, 50, 3),
    reps: mode === 'sets' ? clampInt(obj.reps, 1, 500, 10) : 1,
    durationSeconds: clampInt(obj.durationSeconds, 5, 3600, mode === 'break' ? 60 : 45),
    restSeconds: mode === 'break' ? 0 : clampInt(obj.restSeconds, 0, 600, 30),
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

  const groups: WorkoutGroup[] = [];
  if (Array.isArray(obj.groups)) {
    for (const item of obj.groups) {
      if (!item || typeof item !== 'object') continue;
      const g = item as Record<string, unknown>;
      const name = typeof g.name === 'string' ? g.name.trim().slice(0, 60) : '';
      if (!name) continue;
      groups.push({
        id: typeof g.id === 'string' && g.id.trim() ? g.id.trim().slice(0, 64) : createId(),
        profileId:
          typeof g.profileId === 'string' && g.profileId.trim()
            ? g.profileId.trim().slice(0, 64)
            : DEFAULT_PROFILE_ID,
        name,
        createdAt: typeof g.createdAt === 'string' ? g.createdAt : now,
      });
    }
  }

  const workouts: Workout[] = [];
  for (const item of obj.workouts) {
    if (!item || typeof item !== 'object') continue;
    const w = item as Record<string, unknown>;
    const title = typeof w.title === 'string' ? w.title.trim().slice(0, 80) : '';
    const exercises = Array.isArray(w.exercises)
      ? w.exercises.map(sanitizeExercise).filter((e): e is Exercise => e !== null)
      : [];
    if (!title || exercises.length === 0) continue;
    const structure = normalizeWorkoutStructure(w.structure);
    workouts.push({
      id: typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 64) : createId(),
      profileId:
        typeof w.profileId === 'string' && w.profileId.trim()
          ? w.profileId.trim().slice(0, 64)
          : DEFAULT_PROFILE_ID,
      groupId:
        typeof w.groupId === 'string' && w.groupId.trim() ? w.groupId.trim().slice(0, 64) : null,
      title,
      description: typeof w.description === 'string' ? w.description.trim().slice(0, 200) : '',
      structure,
      roundsCount: structure === 'circuit' ? clampInt(w.roundsCount, 1, 50, 3) : 1,
      roundRestSeconds: structure === 'circuit' ? clampInt(w.roundRestSeconds, 0, 600, 60) : 0,
      autoAdvance: Boolean(w.autoAdvance),
      exercises,
      createdAt: typeof w.createdAt === 'string' ? w.createdAt : now,
      updatedAt: typeof w.updatedAt === 'string' ? w.updatedAt : now,
    });
  }

  const sessions: WorkoutSession[] = [];
  for (const item of obj.sessions) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const workoutTitle =
      typeof s.workoutTitle === 'string' ? s.workoutTitle.trim().slice(0, 80) : '';
    if (!workoutTitle) continue;
    sessions.push({
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 64) : createId(),
      profileId:
        typeof s.profileId === 'string' && s.profileId.trim()
          ? s.profileId.trim().slice(0, 64)
          : DEFAULT_PROFILE_ID,
      workoutId: typeof s.workoutId === 'string' ? s.workoutId.slice(0, 64) : null,
      workoutTitle,
      durationSeconds: clampInt(s.durationSeconds, 0, 86400, 0),
      exercisesCompleted: clampInt(s.exercisesCompleted, 0, 500, 0),
      setsCompleted: clampInt(s.setsCompleted, 0, 5000, 0),
      notes: typeof s.notes === 'string' ? s.notes.trim().slice(0, 240) : '',
      completedAt: typeof s.completedAt === 'string' ? s.completedAt : now,
    });
  }

  const schedules: ScheduleEntry[] = [];
  if (Array.isArray(obj.schedules)) {
    for (const item of obj.schedules) {
      if (!item || typeof item !== 'object') continue;
      const sc = item as Record<string, unknown>;
      const workoutId = typeof sc.workoutId === 'string' ? sc.workoutId.trim().slice(0, 64) : '';
      if (!workoutId) continue;
      const scheduleType = normalizeScheduleType(sc.scheduleType);
      const dayOfWeek =
        scheduleType === 'weekly' ? clampInt(sc.dayOfWeek, 0, 6, 1) : null;
      const scheduledDate =
        scheduleType === 'monthly' &&
        typeof sc.scheduledDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(sc.scheduledDate.trim())
          ? sc.scheduledDate.trim()
          : null;
      if (scheduleType === 'monthly' && !scheduledDate) continue;

      schedules.push({
        id: typeof sc.id === 'string' && sc.id.trim() ? sc.id.trim().slice(0, 64) : createId(),
        profileId:
          typeof sc.profileId === 'string' && sc.profileId.trim()
            ? sc.profileId.trim().slice(0, 64)
            : DEFAULT_PROFILE_ID,
        scheduleType,
        dayOfWeek,
        scheduledDate,
        workoutId,
        notes: typeof sc.notes === 'string' ? sc.notes.trim().slice(0, 140) : '',
        sortOrder: clampInt(sc.sortOrder, 0, 500, 0),
        createdAt: typeof sc.createdAt === 'string' ? sc.createdAt : now,
      });
    }
  }

  return {
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : now,
    workouts,
    sessions,
    groups,
    schedules,
  };
}

export function buildStarterWorkouts(profileId = DEFAULT_PROFILE_ID): Workout[] {
  const now = new Date().toISOString();
  return [
    {
      id: createId(),
      profileId,
      groupId: null,
      title: 'Heavy Foundry Full Body',
      description: 'Compound rep-based sets paired with a timed core finisher.',
      structure: 'standard',
      roundsCount: 1,
      roundRestSeconds: 0,
      autoAdvance: false,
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
      profileId,
      groupId: null,
      title: 'Bulkhead 5-Round Circuit',
      description:
        'Back-to-back push, dip, and squat sequence repeated for 5 rounds with a 60s recovery break.',
      structure: 'circuit',
      roundsCount: 5,
      roundRestSeconds: 60,
      autoAdvance: false,
      createdAt: now,
      updatedAt: now,
      exercises: [
        {
          id: createId(),
          name: 'Push-Ups',
          mode: 'sets',
          setsCount: 1,
          reps: 10,
          durationSeconds: 45,
          restSeconds: 0,
          notes: 'Clean reps, straight into dips.',
        },
        {
          id: createId(),
          name: 'Dips',
          mode: 'sets',
          setsCount: 1,
          reps: 10,
          durationSeconds: 45,
          restSeconds: 0,
          notes: 'Controlled lower to 90 degrees.',
        },
        {
          id: createId(),
          name: 'Kettlebell Squat',
          mode: 'sets',
          setsCount: 1,
          reps: 10,
          durationSeconds: 45,
          restSeconds: 0,
          notes: 'Tall chest, drive knees out.',
        },
      ],
    },
  ];
}
