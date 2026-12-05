import { FormEvent, useState } from 'react';
import { ArrowRight, Loader2, Save } from 'lucide-react';
import {
  Workout,
  createId,
  estimateWorkoutSeconds,
  formatDurationShort,
} from '../domain/types';
import { useAuth } from '../context/AuthContext';
import { RoutineImportResponse, importRoutineFromText } from '../lib/api';

interface ImportVideoViewProps {
  onOpenInBuilder: (draftWorkout: Workout) => void;
  onSaveDirectly: (workout: Workout) => Promise<void>;
}

const SAMPLE_STRENGTH_TEXT = `Upper Body Push/Pull
- Dumbbell bench press: 4 sets of 10 reps, 90s rest (control the descent)
- One-arm dumbbell row: 4 sets of 12 reps, 60s rest
- Overhead shoulder press: 3 sets of 10 reps, 75s rest
- Forearm plank finisher: 3 rounds of 45 seconds work, 30s rest`;

const SAMPLE_HIIT_TEXT = `15-minute bodyweight conditioning circuit:
3 rounds of jump squats 40s on / 20s rest, push-ups 35s on / 25s rest, mountain climbers 40s on / 20s rest, hollow body hold 30s on / 20s rest.`;

export function ImportVideoView({ onOpenInBuilder, onSaveDirectly }: ImportVideoViewProps) {
  const { getIdToken } = useAuth();
  const [descriptionText, setDescriptionText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RoutineImportResponse | null>(null);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (descriptionText.trim().length < 4) {
      setError('Enter or paste a workout description to build a routine.');
      return;
    }

    setExtracting(true);
    try {
      const token = await getIdToken();
      const extracted = await importRoutineFromText(token, descriptionText.trim());
      setResult(extracted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create a routine from that text.');
      setResult(null);
    } finally {
      setExtracting(false);
    }
  };

  const buildDraftWorkout = (extracted: RoutineImportResponse): Workout => {
    const now = new Date().toISOString();
    return {
      id: createId(),
      title: extracted.title,
      description: extracted.description,
      exercises: extracted.exercises,
      createdAt: now,
      updatedAt: now,
    };
  };

  const handleSaveNow = async () => {
    if (!result) return;
    setSaving(true);
    try {
      await onSaveDirectly(buildDraftWorkout(result));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save imported routine.');
      setSaving(false);
    }
  };

  return (
    <section className="space-y-8">
      {/* Header */}
      <div className="space-y-2 border-b border-iron pb-6 max-w-3xl">
        <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
          Build from Description
        </h1>
        <p className="text-sm text-ash sm:text-base">
          Paste a workout description, notes, or training goal below. IronDeck parses exercises, sets, reps, timed intervals, and rest periods into a ready-to-run routine.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Description text form */}
        <form
          onSubmit={handleGenerate}
          className="deck-panel rounded-sm p-5 sm:p-6 space-y-5 lg:col-span-6"
          noValidate
        >
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="routine-description-input" className="text-sm font-semibold text-chalk">
                Workout Description
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDescriptionText(SAMPLE_STRENGTH_TEXT);
                    setError(null);
                  }}
                  className="min-h-[34px] rounded-sm border border-iron bg-well px-2.5 text-xs font-semibold text-ash transition-colors hover:border-iron-bright hover:text-chalk whitespace-nowrap cursor-pointer"
                >
                  Strength Example
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDescriptionText(SAMPLE_HIIT_TEXT);
                    setError(null);
                  }}
                  className="min-h-[34px] rounded-sm border border-iron bg-well px-2.5 text-xs font-semibold text-ash transition-colors hover:border-iron-bright hover:text-chalk whitespace-nowrap cursor-pointer"
                >
                  HIIT Example
                </button>
              </div>
            </div>

            <textarea
              id="routine-description-input"
              rows={9}
              value={descriptionText}
              onChange={(e) => {
                setDescriptionText(e.target.value);
                if (error) setError(null);
              }}
              maxLength={12000}
              placeholder="Paste a video description, workout breakdown, or describe what you want to train (e.g., 4x10 goblet squats with 75s rest, 3x45s forearm planks with 30s rest)..."
              className="w-full rounded-sm border border-iron bg-well p-3.5 text-sm leading-relaxed text-chalk placeholder:text-ash/60 transition-colors hover:border-iron-bright focus:border-amber-crt"
            />
            <div className="flex items-center justify-between text-xs text-ash font-mono tabular-nums">
              <span>Supports rep-based sets, timed intervals, or plain goals</span>
              <span>{descriptionText.length}/12000</span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-sm border border-rust bg-rust/10 px-4 py-3 text-xs font-semibold leading-relaxed text-chalk"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={extracting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {extracting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Building Routine...
              </>
            ) : (
              <>
                Create Routine
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </form>

        {/* Right column: Extracted routine preview */}
        <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-5 lg:col-span-6">
          {extracting ? (
            <div className="space-y-4 py-10 text-center">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-amber-crt" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="font-display text-2xl font-bold text-chalk">
                  Structuring your routine
                </h2>
                <p className="text-xs text-ash">
                  Identifying exercises, sets, reps, timers, and rest intervals.
                </p>
              </div>
            </div>
          ) : result ? (
            <div className="space-y-5">
              <div className="space-y-1.5 border-b border-iron pb-4">
                <div className="font-mono text-xs text-sage-ox">Routine ready</div>
                <h2 className="font-display text-3xl font-bold text-chalk leading-tight">
                  {result.title}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono text-ash tabular-nums">
                  <span>
                    {result.exercises.length}{' '}
                    {result.exercises.length === 1 ? 'exercise' : 'exercises'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    ~{formatDurationShort(estimateWorkoutSeconds({ exercises: result.exercises }))}
                  </span>
                </div>
                {result.description && (
                  <p className="pt-1 text-sm text-chalk/85">{result.description}</p>
                )}
                <p className="text-xs text-ash">{result.sourceSummary}</p>
              </div>

              <ol className="divide-y divide-iron/70 max-h-[380px] overflow-y-auto pr-1">
                {result.exercises.map((ex, idx) => (
                  <li key={ex.id} className="py-3 space-y-1">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-sm font-semibold text-chalk">
                        <span className="mr-2 font-mono text-xs text-amber-crt tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {ex.name}
                      </span>
                      <span className="shrink-0 font-mono text-xs text-ash tabular-nums">
                        {ex.mode === 'timer'
                          ? `${ex.setsCount} × ${formatDurationShort(ex.durationSeconds)}`
                          : `${ex.setsCount} × ${ex.reps} reps`}
                        {ex.restSeconds > 0 ? ` / ${ex.restSeconds}s rest` : ''}
                      </span>
                    </div>
                    {ex.notes && <p className="pl-6 text-xs text-ash">{ex.notes}</p>}
                  </li>
                ))}
              </ol>

              <div className="flex flex-col gap-2.5 border-t border-iron pt-4 sm:flex-row">
                <button
                  type="button"
                  onClick={handleSaveNow}
                  disabled={saving}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? 'Saving...' : 'Save to My Routines'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInBuilder(buildDraftWorkout(result))}
                  className="inline-flex min-h-[46px] items-center justify-center rounded-sm border border-iron bg-well px-4 py-2.5 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright whitespace-nowrap cursor-pointer"
                >
                  Review in Builder
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-4">
              <h2 className="font-display text-2xl font-bold text-chalk">
                Tips for Best Results
              </h2>
              <ol className="space-y-3 text-sm text-ash">
                <li>
                  <span className="font-mono text-xs text-amber-crt mr-2">01</span>
                  <strong className="text-chalk font-semibold">Paste raw workout notes:</strong> Copy descriptions from training plans, captions, or notebooks—IronDeck automatically separates rep-based sets from timed intervals.
                </li>
                <li>
                  <span className="font-mono text-xs text-amber-crt mr-2">02</span>
                  <strong className="text-chalk font-semibold">Or describe a goal:</strong> Write something like “25 min kettlebell full-body with 45s work / 20s rest” and it will draft a complete routine.
                </li>
                <li>
                  <span className="font-mono text-xs text-amber-crt mr-2">03</span>
                  <strong className="text-chalk font-semibold">Tweak before training:</strong> Save the parsed routine straight to your profile or open it in the Routine Builder to adjust sets, timers, or rest periods.
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
