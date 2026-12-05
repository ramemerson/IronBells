import { GoogleGenAI, Type } from '@google/genai';
import {
  Exercise,
  clampInt,
  createId,
  sanitizeExercise,
} from '../domain/types.ts';

export interface RoutineImportResult {
  sourceSummary: string;
  title: string;
  description: string;
  exercises: Exercise[];
}

function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable routine generation from text.'
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ROUTINE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    foundWorkout: {
      type: Type.BOOLEAN,
      description: 'True if at least one concrete workout exercise can be derived from the description.',
    },
    title: {
      type: Type.STRING,
      description: 'Concise workout routine title (under 60 characters).',
    },
    description: {
      type: Type.STRING,
      description: 'Short 1-sentence summary of the routine focus or equipment.',
    },
    sourceSummary: {
      type: Type.STRING,
      description: 'Brief 1-sentence note confirming what was parsed or built from the description.',
    },
    exercises: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Exercise name.',
          },
          mode: {
            type: Type.STRING,
            description: 'Either "sets" for rep-based exercises or "timer" for timed holds/intervals.',
          },
          setsCount: {
            type: Type.INTEGER,
            description: 'Number of sets (for sets mode) or rounds (for timer mode), 1-20.',
          },
          reps: {
            type: Type.INTEGER,
            description: 'Target reps per set (use 1 if mode is timer).',
          },
          durationSeconds: {
            type: Type.INTEGER,
            description: 'Work timer seconds per round (use 45 if mode is sets).',
          },
          restSeconds: {
            type: Type.INTEGER,
            description: 'Rest timer seconds between sets/rounds (0-300).',
          },
          notes: {
            type: Type.STRING,
            description: 'Optional form cue, tempo, or weight guidance mentioned in the text.',
          },
        },
        required: ['name', 'mode', 'setsCount', 'reps', 'durationSeconds', 'restSeconds', 'notes'],
      },
    },
  },
  required: ['foundWorkout', 'title', 'description', 'sourceSummary', 'exercises'],
};

const EXTRACTION_SYSTEM_INSTRUCTION = `You are a strength and conditioning routine builder for IronDeck.
Given a user's workout description, pasted notes, caption, or goal, build a clean, structured IronDeck routine.
Rules:
- If the user pastes specific exercises (e.g. from a video description, notebook, or coach message), preserve their exact exercises, order, sets, reps, timers, and rest intervals.
- If the user writes a brief goal or rough description (e.g. "20 min dumbbell upper body with a plank finisher"), construct a practical, well-structured routine matching their description.
- Use mode "timer" for any timed hold, interval, or cardio block (e.g. 45s plank, 30s on / 15s off sprints).
- Use mode "sets" for rep-based exercises (e.g. 4x10 squats, 3 sets of 12 push-ups).
- Fill in sensible restSeconds whenever omitted (60s for strength sets, 20s for timed intervals, 0s if explicitly a superset/no-rest).
- If the input is completely unrelated to workouts or empty gibberish, set foundWorkout to false and explain briefly in sourceSummary.`;

export async function extractRoutineFromDescription(
  rawText: string
): Promise<RoutineImportResult> {
  const descriptionText = rawText.trim().slice(0, 12000);
  if (descriptionText.length < 4) {
    throw new Error('Enter a workout description, pasted notes, or goal to build a routine.');
  }

  const ai = getGeminiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Build a structured IronDeck workout routine from the following description:\n\n${descriptionText}`,
    config: {
      systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: ROUTINE_RESPONSE_SCHEMA,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Could not generate a routine right now. Please try again.');
  }

  let parsed: {
    foundWorkout?: boolean;
    title?: string;
    description?: string;
    sourceSummary?: string;
    exercises?: unknown[];
  };

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Could not parse the generated workout structure. Please try again.');
  }

  const exercises: Exercise[] = Array.isArray(parsed.exercises)
    ? parsed.exercises
        .map((item) => sanitizeExercise(item))
        .filter((item): item is Exercise => item !== null)
        .map((ex) => ({
          ...ex,
          id: createId(),
          setsCount: clampInt(ex.setsCount, 1, 50, 3),
          reps: clampInt(ex.reps, 1, 500, 10),
          durationSeconds: clampInt(ex.durationSeconds, 5, 3600, 45),
          restSeconds: clampInt(ex.restSeconds, 0, 600, ex.mode === 'timer' ? 20 : 60),
        }))
    : [];

  if (parsed.foundWorkout === false || exercises.length === 0) {
    const detail =
      typeof parsed.sourceSummary === 'string' && parsed.sourceSummary.trim()
        ? parsed.sourceSummary.trim()
        : 'Could not identify workout details in that text. Include exercise names, sets/timers, or a training focus.';
    throw new Error(detail);
  }

  return {
    sourceSummary:
      typeof parsed.sourceSummary === 'string' && parsed.sourceSummary.trim()
        ? parsed.sourceSummary.trim().slice(0, 220)
        : 'Built structured routine from your description.',
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim().slice(0, 80)
        : 'Generated Workout Routine',
    description:
      typeof parsed.description === 'string' ? parsed.description.trim().slice(0, 200) : '',
    exercises,
  };
}
