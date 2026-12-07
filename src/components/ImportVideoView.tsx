import { useMemo, useState } from 'react';
import { AlertCircle, Save, Shuffle, SlidersHorizontal } from 'lucide-react';
import {
  Workout,
  createId,
  estimateWorkoutSeconds,
  formatDurationShort,
} from '../domain/types';
import { parseOrGenerateRoutine } from '../domain/routine-parser';

interface ImportVideoViewProps {
  onOpenInBuilder: (draftWorkout: Workout) => void;
  onSaveDirectly: (workout: Workout) => Promise<void>;
}

const SAMPLE_STRENGTH_TEXT = `Timed & Strength Mix
- 30s pushups
- 15s break
- 5x1 Kettlebell squat, 90s rest (deep brace)
- Dumbbell bench press: 4 sets of 10 reps, 90s rest
- 1 min forearm plank`;

const SAMPLE_CIRCUIT_TEXT = `5-Round Calisthenics & Bell Circuit
5 rounds: 30s pushups, 15s break, dips 10, kettlebell squat 10, 60s rest between rounds`;

const SAMPLE_GOAL_TEXT = `20 min dumbbell upper body strength`;

export function ImportVideoView({ onOpenInBuilder, onSaveDirectly }: ImportVideoViewProps) {
  const [descriptionText, setDescriptionText] = useState('');
  const [variationSeed, setVariationSeed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Instant synchronous parsing & goal generation as the user types (zero API keys)
  const parsed = useMemo(
    () => parseOrGenerateRoutine(descriptionText, variationSeed),
    [descriptionText, variationSeed]
  );

  const buildDraftWorkout = (): Workout => {
    const now = new Date().toISOString();
    return {
      id: createId(),
      title: parsed.title || 'Imported Routine',
      description: parsed.description,
      structure: parsed.structure,
      roundsCount: parsed.roundsCount,
      roundRestSeconds: parsed.roundRestSeconds,
      exercises: parsed.exercises.map(({ matchedCatalog: _matched, ...exercise }) => ({
        ...exercise,
        id: createId(),
      })),
      createdAt: now,
      updatedAt: now,
    };
  };

  const handleSaveNow = async () => {
    if (parsed.exercises.length === 0) return;
    setSaveError(null);
    setSaving(true);
    try {
      await onSaveDirectly(buildDraftWorkout());
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save imported routine.');
      setSaving(false);
    }
  };

  const hasExercises = parsed.exercises.length > 0;
  const isCircuit = parsed.structure === 'circuit';
  const workCount = useMemo(
    () => parsed.exercises.filter((ex) => ex.mode !== 'break').length,
    [parsed.exercises]
  );
  const breakCount = parsed.exercises.length - workCount;

  const estSeconds = useMemo(
    () =>
      hasExercises
        ? estimateWorkoutSeconds({
            structure: parsed.structure,
            roundsCount: parsed.roundsCount,
            roundRestSeconds: parsed.roundRestSeconds,
            exercises: parsed.exercises,
          })
        : 0,
    [hasExercises, parsed.structure, parsed.roundsCount, parsed.roundRestSeconds, parsed.exercises]
  );

  return (
    <section className="space-y-8">
      {/* Header */}
      <div className="space-y-2 border-b border-iron pb-6 max-w-3xl">
        <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
          Build from Description
        </h1>
        <p className="text-sm text-ash sm:text-base">
          Paste workout notes, circuit rounds, timed breaks, or a training goal. Everything parses live locally as you type with zero external API keys.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Live description editor + quick examples + parse hints */}
        <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-5 lg:col-span-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="routine-description-input"
                className="text-sm font-semibold text-chalk"
              >
                Workout Notes or Goal
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDescriptionText(SAMPLE_STRENGTH_TEXT);
                    setSaveError(null);
                  }}
                  className="min-h-[34px] rounded-sm border border-iron bg-well px-2.5 text-xs font-semibold text-ash transition-colors hover:border-iron-bright hover:text-chalk whitespace-nowrap cursor-pointer"
                >
                  Strength + Break
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDescriptionText(SAMPLE_CIRCUIT_TEXT);
                    setSaveError(null);
                  }}
                  className="min-h-[34px] rounded-sm border border-iron bg-well px-2.5 text-xs font-semibold text-ash transition-colors hover:border-iron-bright hover:text-chalk whitespace-nowrap cursor-pointer"
                >
                  5-Round Circuit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDescriptionText(SAMPLE_GOAL_TEXT);
                    setVariationSeed(0);
                    setSaveError(null);
                  }}
                  className="min-h-[34px] rounded-sm border border-iron bg-well px-2.5 text-xs font-semibold text-ash transition-colors hover:border-iron-bright hover:text-chalk whitespace-nowrap cursor-pointer"
                >
                  Goal Prompt
                </button>
              </div>
            </div>

            <textarea
              id="routine-description-input"
              rows={9}
              value={descriptionText}
              onChange={(e) => {
                setDescriptionText(e.target.value);
                if (saveError) setSaveError(null);
              }}
              maxLength={12000}
              placeholder={`Paste timed or rep exercises:\n30s pushups\n15s break\n5x1 Kettlebell squat\n1 min plank\n\nOr a repeating circuit:\n30s pushups, 15s break, 30s squats repeat 5 times\n\nOr type a goal:\n20 min kettlebell full body HIIT`}
              className="w-full rounded-sm border border-iron bg-well p-3.5 text-sm leading-relaxed text-chalk placeholder:text-ash/55 transition-colors hover:border-iron-bright focus:border-amber-crt"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ash font-mono tabular-nums">
              <span>Live parser active</span>
              <div className="flex items-center gap-3">
                {descriptionText.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDescriptionText('');
                      setSaveError(null);
                    }}
                    className="font-sans text-xs font-semibold text-ash hover:text-chalk cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <span>{descriptionText.length}/12000</span>
              </div>
            </div>
          </div>

          {/* Compact syntax reference */}
          <div className="border-t border-iron/70 pt-3.5 text-xs text-ash leading-relaxed">
            <span className="font-semibold text-chalk">Recognized formats:</span>{' '}
            <span className="font-mono text-chalk/85">30s pushups</span> ·{' '}
            <span className="font-mono text-chalk/85">pushups for 30s</span> ·{' '}
            <span className="font-mono text-chalk/85">5x1 kettlebell squat</span> ·{' '}
            <span className="font-mono text-chalk/85">30s break</span> ·{' '}
            <span className="font-mono text-chalk/85">pushup 10, dips 10, squat 10 repeat 5 times</span>
          </div>

          {/* Per-line parse hints */}
          {parsed.hints.length > 0 && (
            <div
              role="status"
              className="rounded-sm border border-amber-crt/40 bg-amber-crt/5 p-3.5 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-crt">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {parsed.hints.length === 1
                    ? '1 line could not be parsed'
                    : `${parsed.hints.length} lines could not be parsed`}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-ash">
                {parsed.hints.slice(0, 4).map((hint) => (
                  <li key={`${hint.lineNumber}-${hint.rawText}`} className="leading-relaxed">
                    <span className="font-mono text-chalk mr-1.5">Line {hint.lineNumber}:</span>
                    <span className="text-chalk/85">“{hint.rawText}”</span> — {hint.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="rounded-sm border border-rust bg-rust/10 px-4 py-3 text-xs font-semibold leading-relaxed text-chalk"
            >
              {saveError}
            </div>
          )}
        </div>

        {/* Right column: Instant live routine preview */}
        <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-5 lg:col-span-6">
          {hasExercises ? (
            <div className="space-y-5">
              <div className="space-y-2 border-b border-iron pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-sage-ox">
                    {parsed.mode === 'generated'
                      ? 'Built from training goal'
                      : isCircuit
                        ? 'Parsed circuit routine'
                        : 'Parsed from notes'}
                  </span>

                  {parsed.mode === 'generated' && (
                    <button
                      type="button"
                      onClick={() => setVariationSeed((s) => s + 1)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
                    >
                      <Shuffle className="h-3.5 w-3.5 text-amber-crt" aria-hidden="true" />
                      Shuffle Exercises
                    </button>
                  )}
                </div>

                <h2 className="font-display text-3xl font-bold text-chalk leading-tight">
                  {parsed.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-ash tabular-nums">
                  {isCircuit && (
                    <>
                      <span className="font-semibold text-amber-crt">
                        Circuit · {parsed.roundsCount}{' '}
                        {parsed.roundsCount === 1 ? 'round' : 'rounds'}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>
                    {workCount} {workCount === 1 ? 'exercise' : 'exercises'}
                  </span>
                  {breakCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-sage-ox">
                        {breakCount} {breakCount === 1 ? 'break' : 'breaks'}
                      </span>
                    </>
                  )}
                  {isCircuit && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {parsed.roundRestSeconds > 0
                          ? `${formatDurationShort(parsed.roundRestSeconds)} round break`
                          : 'No round break'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>~{formatDurationShort(estSeconds)}</span>
                </div>

                <p className="text-xs text-ash">{parsed.sourceSummary}</p>
              </div>

              <ol className="divide-y divide-iron/70 max-h-[380px] overflow-y-auto pr-1">
                {parsed.exercises.map((ex, idx) => (
                  <li key={`${ex.name}-${idx}`} className="py-3 space-y-1">
                    <div className="flex items-baseline justify-between gap-4">
                      <span
                        className={`text-sm font-semibold ${
                          ex.mode === 'break' ? 'text-sage-ox' : 'text-chalk'
                        }`}
                      >
                        <span
                          className={`mr-2 font-mono text-xs tabular-nums ${
                            ex.mode === 'break' ? 'text-sage-ox' : 'text-amber-crt'
                          }`}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {ex.name}
                      </span>
                      <span className="shrink-0 font-mono text-xs text-ash tabular-nums">
                        {ex.mode === 'break' ? (
                          <span className="text-sage-ox">
                            Break · {formatDurationShort(ex.durationSeconds)}
                          </span>
                        ) : isCircuit ? (
                          <>
                            {ex.mode === 'timer'
                              ? formatDurationShort(ex.durationSeconds)
                              : `${ex.reps} ${ex.reps === 1 ? 'rep' : 'reps'}`}
                            {ex.restSeconds > 0 ? ` / ${ex.restSeconds}s break` : ''}
                          </>
                        ) : (
                          <>
                            {ex.mode === 'timer'
                              ? ex.setsCount === 1
                                ? formatDurationShort(ex.durationSeconds)
                                : `${ex.setsCount} × ${formatDurationShort(ex.durationSeconds)}`
                              : `${ex.setsCount} × ${ex.reps} reps`}
                            {ex.restSeconds > 0 ? ` / ${ex.restSeconds}s rest` : ''}
                          </>
                        )}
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
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? 'Saving...' : 'Save to My Routines'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInBuilder(buildDraftWorkout())}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2.5 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright whitespace-nowrap cursor-pointer"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  Review in Builder
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-4">
              <h2 className="font-display text-2xl font-bold text-chalk">Live Preview</h2>
              <p className="text-sm text-ash">
                Start typing or tap an example on the left to see your routine assemble in real time.
              </p>
              <ol className="space-y-3 text-sm text-ash pt-1">
                <li>
                  <span className="font-mono text-xs text-amber-crt mr-2">01</span>
                  <strong className="text-chalk font-semibold">Exact exercise names:</strong> Preserves equipment and variation names like “5x1 Kettlebell squat”, “Weighted dips”, or “kb press” without stripping modifiers.
                </li>
                <li>
                  <span className="font-mono text-xs text-amber-crt mr-2">02</span>
                  <strong className="text-chalk font-semibold">Repeating circuits & breaks:</strong> Describe back-to-back circuits (“pushup 10, dips 10, squat 10 repeat 5 times”) and timed breaks (“30s break”, “60s rest between rounds”).
                </li>
                <li>
                  <span className="font-mono text-xs text-amber-crt mr-2">03</span>
                  <strong className="text-chalk font-semibold">Goal generator:</strong> Describe a time limit, equipment, and focus (e.g., “20 min dumbbell upper body”) and shuffle exercises until it fits your session.
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
