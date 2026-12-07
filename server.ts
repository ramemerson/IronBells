import 'dotenv/config';
import express, { type Request } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_PROFILE_ID,
  Exercise,
  Profile,
  ScheduleEntry,
  Workout,
  WorkoutGroup,
  WorkoutSession,
  clampInt,
  createId,
  normalizeScheduleType,
  normalizeWorkoutStructure,
  sanitizeBackupPayload,
  sanitizeExercise,
  validateWorkoutDraft,
} from './src/domain/types.ts';
import {
  deleteGroup,
  deleteProfile,
  deleteSchedule,
  deleteSession,
  deleteWorkout,
  getWorkout,
  importBackupData,
  listGroups,
  listProfiles,
  listSchedules,
  listSessions,
  listWorkouts,
  saveGroup,
  saveProfile,
  saveSchedule,
  saveSession,
  saveWorkout,
} from './src/db/queries.ts';
import { parseOrGenerateRoutine } from './src/domain/routine-parser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function validateIdParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80 || !/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function getProfileIdParam(req: Request): string {
  const fromQuery = validateIdParam(req.query.profileId);
  if (fromQuery) return fromQuery;
  const fromHeader = validateIdParam(req.header('x-profile-id'));
  if (fromHeader) return fromHeader;
  return DEFAULT_PROFILE_ID;
}

function normalizeHexColor(raw: unknown, fallback = '#E89D24'): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toUpperCase();
  }
  return fallback;
}

function parseWorkoutBody(body: unknown, profileId: string, forcedId?: string): Workout {
  if (!body || typeof body !== 'object') {
    throw new Error('Request body must be a JSON object.');
  }
  const obj = body as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 200) : '';
  const structure = normalizeWorkoutStructure(obj.structure);
  const roundsCount = structure === 'circuit' ? clampInt(obj.roundsCount, 1, 50, 3) : 1;
  const roundRestSeconds =
    structure === 'circuit' ? clampInt(obj.roundRestSeconds, 0, 600, 60) : 0;
  const groupId =
    typeof obj.groupId === 'string' && validateIdParam(obj.groupId) ? obj.groupId.trim() : null;
  const autoAdvance = Boolean(obj.autoAdvance);
  const rawExercises = Array.isArray(obj.exercises) ? obj.exercises : [];
  const exercises: Exercise[] = rawExercises
    .map(sanitizeExercise)
    .filter((ex): ex is Exercise => ex !== null);

  const validationError = validateWorkoutDraft({
    title,
    description,
    structure,
    roundsCount,
    roundRestSeconds,
    exercises,
  });
  if (validationError) {
    throw new Error(validationError);
  }

  const now = new Date().toISOString();
  const id =
    forcedId ??
    (typeof obj.id === 'string' && validateIdParam(obj.id) ? obj.id.trim() : createId());

  return {
    id,
    profileId,
    groupId,
    title,
    description,
    structure,
    roundsCount,
    roundRestSeconds,
    autoAdvance,
    exercises,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: now,
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Lightweight liveness check
  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ==========================================
  // Local Profiles CRUD (No auth / DB only)
  // ==========================================
  app.get('/api/v1/profiles', async (_req, res) => {
    try {
      const items = await listProfiles();
      res.json({ profiles: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load profiles.',
      });
    }
  });

  app.post('/api/v1/profiles', async (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid profile payload.' });
      return;
    }
    const obj = req.body as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'Profile name is required.' });
      return;
    }
    const profile: Profile = {
      id: typeof obj.id === 'string' && validateIdParam(obj.id) ? obj.id.trim() : createId(),
      name,
      avatarColor: normalizeHexColor(obj.avatarColor),
      createdAt: new Date().toISOString(),
    };
    try {
      const saved = await saveProfile(profile);
      res.status(201).json({ profile: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create profile.',
      });
    }
  });

  app.put('/api/v1/profiles/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid profile ID.' });
      return;
    }
    const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'Profile name is required.' });
      return;
    }
    try {
      const saved = await saveProfile({
        id,
        name,
        avatarColor: normalizeHexColor(obj.avatarColor),
        createdAt: new Date().toISOString(),
      });
      res.json({ profile: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update profile.',
      });
    }
  });

  app.delete('/api/v1/profiles/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid profile ID.' });
      return;
    }
    try {
      const deleted = await deleteProfile(id);
      if (!deleted) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to delete profile.';
      res.status(msg.includes('last remaining') ? 400 : 500).json({ error: msg });
    }
  });

  // ==========================================
  // Workout Groups CRUD
  // ==========================================
  app.get('/api/v1/groups', async (req, res) => {
    try {
      const profileId = getProfileIdParam(req);
      const items = await listGroups(profileId);
      res.json({ groups: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load workout groups.',
      });
    }
  });

  app.post('/api/v1/groups', async (req, res) => {
    const profileId = getProfileIdParam(req);
    const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'Group name is required.' });
      return;
    }
    const group: WorkoutGroup = {
      id: typeof obj.id === 'string' && validateIdParam(obj.id) ? obj.id.trim() : createId(),
      profileId,
      name,
      createdAt: new Date().toISOString(),
    };
    try {
      const saved = await saveGroup(group);
      res.status(201).json({ group: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create workout group.',
      });
    }
  });

  app.put('/api/v1/groups/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid group ID.' });
      return;
    }
    const profileId = getProfileIdParam(req);
    const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'Group name is required.' });
      return;
    }
    try {
      const saved = await saveGroup({
        id,
        profileId,
        name,
        createdAt: new Date().toISOString(),
      });
      res.json({ group: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update workout group.',
      });
    }
  });

  app.delete('/api/v1/groups/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid group ID.' });
      return;
    }
    const profileId = getProfileIdParam(req);
    try {
      const deleted = await deleteGroup(id, profileId);
      if (!deleted) {
        res.status(404).json({ error: 'Workout group not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to delete workout group.',
      });
    }
  });

  // ==========================================
  // Workouts CRUD
  // ==========================================
  app.get('/api/v1/workouts', async (req, res) => {
    try {
      const profileId = getProfileIdParam(req);
      const items = await listWorkouts(profileId);
      res.json({ workouts: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load workouts.',
      });
    }
  });

  app.get('/api/v1/workouts/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid workout ID.' });
      return;
    }
    try {
      const item = await getWorkout(id);
      if (!item) {
        res.status(404).json({ error: 'Workout routine not found.' });
        return;
      }
      res.json({ workout: item });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load workout.',
      });
    }
  });

  app.post('/api/v1/workouts', async (req, res) => {
    const profileId = getProfileIdParam(req);
    let workout: Workout;
    try {
      workout = parseWorkoutBody(req.body, profileId);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid workout data.' });
      return;
    }

    try {
      const saved = await saveWorkout(workout);
      res.status(201).json({ workout: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save workout.',
      });
    }
  });

  app.put('/api/v1/workouts/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid workout ID.' });
      return;
    }
    const profileId = getProfileIdParam(req);

    let workout: Workout;
    try {
      workout = parseWorkoutBody(req.body, profileId, id);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid workout data.' });
      return;
    }

    try {
      const saved = await saveWorkout(workout);
      res.json({ workout: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update workout.',
      });
    }
  });

  app.delete('/api/v1/workouts/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid workout ID.' });
      return;
    }

    try {
      const deleted = await deleteWorkout(id);
      if (!deleted) {
        res.status(404).json({ error: 'Workout routine not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to delete workout.',
      });
    }
  });

  // ==========================================
  // Sessions CRUD
  // ==========================================
  app.get('/api/v1/sessions', async (req, res) => {
    try {
      const profileId = getProfileIdParam(req);
      const items = await listSessions(profileId);
      res.json({ sessions: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load sessions.',
      });
    }
  });

  app.post('/api/v1/sessions', async (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid session payload.' });
      return;
    }
    const profileId = getProfileIdParam(req);
    const body = req.body as Record<string, unknown>;
    const workoutTitle =
      typeof body.workoutTitle === 'string' ? body.workoutTitle.trim().slice(0, 80) : '';
    if (!workoutTitle) {
      res.status(400).json({ error: 'Workout title is required to log a session.' });
      return;
    }

    const session: WorkoutSession = {
      id:
        typeof body.id === 'string' && validateIdParam(body.id)
          ? body.id.trim()
          : createId(),
      profileId,
      workoutId:
        typeof body.workoutId === 'string' && validateIdParam(body.workoutId)
          ? body.workoutId.trim()
          : null,
      workoutTitle,
      durationSeconds: clampInt(body.durationSeconds, 0, 86400, 0),
      exercisesCompleted: clampInt(body.exercisesCompleted, 0, 500, 0),
      setsCompleted: clampInt(body.setsCompleted, 0, 5000, 0),
      notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '',
      completedAt:
        typeof body.completedAt === 'string' ? body.completedAt : new Date().toISOString(),
    };

    try {
      const saved = await saveSession(session);
      res.status(201).json({ session: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save session log.',
      });
    }
  });

  app.delete('/api/v1/sessions/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }

    try {
      const deleted = await deleteSession(id);
      if (!deleted) {
        res.status(404).json({ error: 'Session entry not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to delete session entry.',
      });
    }
  });

  // ==========================================
  // Weekly / Monthly Schedules CRUD
  // ==========================================
  app.get('/api/v1/schedules', async (req, res) => {
    try {
      const profileId = getProfileIdParam(req);
      const items = await listSchedules(profileId);
      res.json({ schedules: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load schedules.',
      });
    }
  });

  app.post('/api/v1/schedules', async (req, res) => {
    const profileId = getProfileIdParam(req);
    const obj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const workoutId = validateIdParam(obj.workoutId);
    if (!workoutId) {
      res.status(400).json({ error: 'Valid workoutId is required.' });
      return;
    }
    const scheduleType = normalizeScheduleType(obj.scheduleType);
    const dayOfWeek = scheduleType === 'weekly' ? clampInt(obj.dayOfWeek, 0, 6, 1) : null;
    const scheduledDate =
      scheduleType === 'monthly' &&
      typeof obj.scheduledDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(obj.scheduledDate.trim())
        ? obj.scheduledDate.trim()
        : null;

    if (scheduleType === 'monthly' && !scheduledDate) {
      res.status(400).json({ error: 'Monthly schedule entries require a YYYY-MM-DD date.' });
      return;
    }

    const entry: ScheduleEntry = {
      id: typeof obj.id === 'string' && validateIdParam(obj.id) ? obj.id.trim() : createId(),
      profileId,
      scheduleType,
      dayOfWeek,
      scheduledDate,
      workoutId,
      notes: typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 140) : '',
      sortOrder: clampInt(obj.sortOrder, 0, 500, 0),
      createdAt: new Date().toISOString(),
    };

    try {
      const saved = await saveSchedule(entry);
      res.status(201).json({ schedule: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save schedule entry.',
      });
    }
  });

  app.delete('/api/v1/schedules/:id', async (req, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid schedule ID.' });
      return;
    }
    const profileId = getProfileIdParam(req);
    try {
      const deleted = await deleteSchedule(id, profileId);
      if (!deleted) {
        res.status(404).json({ error: 'Schedule entry not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to delete schedule entry.',
      });
    }
  });

  // ==========================================
  // JSON Backup Export & Import (profile-scoped)
  // ==========================================
  app.get('/api/v1/backup', async (req, res) => {
    try {
      const profileId = getProfileIdParam(req);
      const [workouts, sessions, groups, schedules] = await Promise.all([
        listWorkouts(profileId),
        listSessions(profileId),
        listGroups(profileId),
        listSchedules(profileId),
      ]);
      res.json({
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        workouts,
        sessions,
        groups,
        schedules,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to export backup.',
      });
    }
  });

  app.post('/api/v1/backup', async (req, res) => {
    try {
      const profileId = getProfileIdParam(req);
      const body = req.body as { payload?: unknown; mode?: unknown };
      const mode = body?.mode === 'replace' ? 'replace' : 'merge';
      const payload = sanitizeBackupPayload(body?.payload);
      const counts = await importBackupData(
        payload.workouts,
        payload.sessions,
        payload.groups ?? [],
        payload.schedules ?? [],
        mode,
        profileId
      );
      res.json(counts);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Invalid backup payload.',
      });
    }
  });

  // Local Zero-API-Key Text Parser & Goal Routine Generator
  app.post('/api/v1/import/routine', (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid import request.' });
      return;
    }
    const { descriptionText, variationSeed } = req.body as Record<string, unknown>;
    if (typeof descriptionText !== 'string' || !descriptionText.trim()) {
      res.status(400).json({ error: 'Paste or type a workout description first.' });
      return;
    }

    const seed =
      typeof variationSeed === 'number' && Number.isFinite(variationSeed)
        ? Math.trunc(variationSeed)
        : 0;

    const result = parseOrGenerateRoutine(descriptionText, seed);
    if (result.exercises.length === 0) {
      res.status(422).json({
        error:
          result.hints[0]?.reason ??
          'Could not parse exercises from that text. Try "30s pushups" or "Squats 4x10 60s rest".',
        hints: result.hints,
      });
      return;
    }

    res.json(result);
  });

  // Frontend Vite middleware (dev) or static bundle (prod)
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'), (err) => {
        if (err) next(err);
      });
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`IronDeck server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start IronDeck server:', err);
  process.exit(1);
});
