import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  Exercise,
  Workout,
  WorkoutSession,
  clampInt,
  createId,
  sanitizeBackupPayload,
  sanitizeExercise,
  validateWorkoutDraft,
} from './src/domain/types.ts';
import {
  deleteUserSession,
  deleteUserWorkout,
  getUserWorkout,
  importUserBackupData,
  listUserSessions,
  listUserWorkouts,
  saveUserSession,
  saveUserWorkout,
} from './src/db/queries.ts';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import { extractRoutineFromDescription } from './src/lib/video-import.ts';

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

function parseWorkoutBody(body: unknown, forcedId?: string): Workout {
  if (!body || typeof body !== 'object') {
    throw new Error('Request body must be a JSON object.');
  }
  const obj = body as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 200) : '';
  const rawExercises = Array.isArray(obj.exercises) ? obj.exercises : [];
  const exercises: Exercise[] = rawExercises
    .map(sanitizeExercise)
    .filter((ex): ex is Exercise => ex !== null);

  const validationError = validateWorkoutDraft({ title, description, exercises });
  if (validationError) {
    throw new Error(validationError);
  }

  const now = new Date().toISOString();
  const id =
    forcedId ??
    (typeof obj.id === 'string' && validateIdParam(obj.id) ? obj.id.trim() : createId());

  return {
    id,
    title,
    description,
    exercises,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: now,
  };
}

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Lightweight liveness check (no database probe)
  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Authenticated profile endpoint
  app.get('/api/v1/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.user });
  });

  // Workouts CRUD
  app.get('/api/v1/workouts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const items = await listUserWorkouts(req.user!.uid);
      res.json({ workouts: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load workouts.',
      });
    }
  });

  app.get('/api/v1/workouts/:id', requireAuth, async (req: AuthRequest, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid workout ID.' });
      return;
    }
    try {
      const item = await getUserWorkout(req.user!.uid, id);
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

  app.post('/api/v1/workouts', requireAuth, async (req: AuthRequest, res) => {
    let workout: Workout;
    try {
      workout = parseWorkoutBody(req.body);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid workout data.' });
      return;
    }

    try {
      const saved = await saveUserWorkout(req.user!.uid, workout);
      res.status(201).json({ workout: saved });
    } catch (error) {
      if (error instanceof Error && error.message === 'FORBIDDEN_RESOURCE') {
        res.status(403).json({ error: 'You do not have permission to modify that workout.' });
        return;
      }
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save workout.',
      });
    }
  });

  app.put('/api/v1/workouts/:id', requireAuth, async (req: AuthRequest, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid workout ID.' });
      return;
    }

    let workout: Workout;
    try {
      workout = parseWorkoutBody(req.body, id);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid workout data.' });
      return;
    }

    try {
      const saved = await saveUserWorkout(req.user!.uid, workout);
      res.json({ workout: saved });
    } catch (error) {
      if (error instanceof Error && error.message === 'FORBIDDEN_RESOURCE') {
        res.status(403).json({ error: 'You do not have permission to modify that workout.' });
        return;
      }
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update workout.',
      });
    }
  });

  app.delete('/api/v1/workouts/:id', requireAuth, async (req: AuthRequest, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid workout ID.' });
      return;
    }

    try {
      const deleted = await deleteUserWorkout(req.user!.uid, id);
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

  // Sessions CRUD
  app.get('/api/v1/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const items = await listUserSessions(req.user!.uid);
      res.json({ sessions: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load sessions.',
      });
    }
  });

  app.post('/api/v1/sessions', requireAuth, async (req: AuthRequest, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid session payload.' });
      return;
    }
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
      const saved = await saveUserSession(req.user!.uid, session);
      res.status(201).json({ session: saved });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save session log.',
      });
    }
  });

  app.delete('/api/v1/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    const id = validateIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }

    try {
      const deleted = await deleteUserSession(req.user!.uid, id);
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

  // Profile JSON Backup Export & Import
  app.get('/api/v1/backup', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [workouts, sessions] = await Promise.all([
        listUserWorkouts(req.user!.uid),
        listUserSessions(req.user!.uid),
      ]);
      res.json({
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        workouts,
        sessions,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to export profile backup.',
      });
    }
  });

  app.post('/api/v1/backup', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { payload?: unknown; mode?: unknown };
      const mode = body?.mode === 'replace' ? 'replace' : 'merge';
      const payload = sanitizeBackupPayload(body?.payload);
      const counts = await importUserBackupData(
        req.user!.uid,
        payload.workouts,
        payload.sessions,
        mode
      );
      res.json(counts);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Invalid backup payload.',
      });
    }
  });

  // Text Description -> Structured Routine Generator
  app.post('/api/v1/import/routine', requireAuth, async (req: AuthRequest, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid import request.' });
      return;
    }
    const { descriptionText } = req.body as Record<string, unknown>;
    if (typeof descriptionText !== 'string' || !descriptionText.trim()) {
      res.status(400).json({ error: 'Paste or type a workout description first.' });
      return;
    }

    try {
      const result = await extractRoutineFromDescription(descriptionText);
      res.json(result);
    } catch (error) {
      console.error('Routine text import failed:', error);
      const message =
        error instanceof Error ? error.message : 'Could not build a routine from that text.';
      const status =
        message.includes('API key') || message.includes('GEMINI_API_KEY')
          ? 503
          : message.includes('Could not identify workout')
            ? 422
            : 400;
      res.status(status).json({ error: message });
    }
  });

  // Frontend Vite middleware (dev) or static bundle (prod)
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IronDeck server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start IronDeck server:', err);
  process.exit(1);
});
