import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Clock,
  Copy,
  Layers,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  Exercise,
  ExerciseMode,
  Workout,
  clampInt,
  createEmptyExercise,
  createId,
  estimateWorkoutSeconds,
  formatDurationShort,
  validateWorkoutDraft,
} from '../domain/types';

interface RoutineBuilderProps {
  initialWorkout: Workout | null;
  onSave: (workout: Workout) => Promise<void>;
  onCancel: () => void;
}

export function RoutineBuilder({ initialWorkout, onSave, onCancel }: RoutineBuilderProps) {
  const isEditing = initialWorkout !== null;

  const [title, setTitle] = useState(initialWorkout?.title ?? '');
  const [description, setDescription] = useState(initialWorkout?.description ?? '');
  const [exercises, setExercises] = useState<Exercise[]>(() =>
    initialWorkout && initialWorkout.exercises.length > 0
      ? initialWorkout.exercises.map((e) => ({ ...e }))
      : [createEmptyExercise('sets'), createEmptyExercise('timer')]
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const estimatedSeconds = useMemo(
    () => estimateWorkoutSeconds({ exercises }),
    [exercises]
  );

  const updateExercise = <K extends keyof Exercise>(
    id: string,
    field: K,
    value: Exercise[K]
  ) => {
    setExercises((prev) =>
      prev.map((ex) => (ex.id === id ? { ...ex, [field]: value } : ex))
    );
    if (validationError) setValidationError(null);
  };

  const switchMode = (id: string, mode: ExerciseMode) => {
    setExercises((prev) =>
      prev.map((ex) =>
        ex.id === id
          ? {
              ...ex,
              mode,
              restSeconds: mode === 'timer' && ex.restSeconds === 60 ? 20 : ex.restSeconds,
            }
          : ex
      )
    );
  };

  const addExercise = (mode: ExerciseMode) => {
    setExercises((prev) => [...prev, createEmptyExercise(mode)]);
    if (validationError) setValidationError(null);
  };

  const duplicateExercise = (index: number) => {
    setExercises((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const clone: Exercise = { ...target, id: createId() };
      const next = [...prev];
      next.splice(index + 1, 0, clone);
      return next;
    });
  };

  const removeExercise = (id: string) => {
    setExercises((prev) => prev.filter((ex) => ex.id !== id));
  };

  const moveExercise = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    setExercises((prev) => {
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(targetIndex, 0, item);
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedExercises = exercises.map((ex) => ({
      ...ex,
      name: ex.name.trim(),
      notes: ex.notes.trim(),
      setsCount: clampInt(ex.setsCount, 1, 50, 3),
      reps: clampInt(ex.reps, 1, 500, 10),
      durationSeconds: clampInt(ex.durationSeconds, 5, 3600, 45),
      restSeconds: clampInt(ex.restSeconds, 0, 600, 30),
    }));

    const err = validateWorkoutDraft({
      title,
      description,
      exercises: cleanedExercises,
    });
    if (err) {
      setValidationError(err);
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const workout: Workout = {
        id: initialWorkout?.id ?? createId(),
        title: title.trim(),
        description: description.trim(),
        exercises: cleanedExercises,
        createdAt: initialWorkout?.createdAt ?? now,
        updatedAt: now,
      };
      await onSave(workout);
    } catch (saveErr) {
      setValidationError(
        saveErr instanceof Error ? saveErr.message : 'Unable to save routine.'
      );
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8 pb-16" noValidate>
      {/* Header strip */}
      <div className="flex flex-col gap-4 border-b border-iron pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-ash transition-colors hover:text-chalk cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Routines
          </button>
          <h1 className="font-display text-4xl font-bold tracking-tight text-chalk">
            {isEditing ? 'Edit Routine' : 'New Routine'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-ash tabular-nums">
          <span>
            {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Est. {formatDurationShort(estimatedSeconds)}</span>
        </div>
      </div>

      {/* Inline validation alert */}
      {validationError && (
        <div
          role="alert"
          className="rounded-sm border border-rust bg-rust/10 px-4 py-3 text-sm font-semibold text-chalk"
        >
          <span className="text-rust mr-2">Action needed:</span>
          {validationError}
        </div>
      )}

      {/* Routine Metadata */}
      <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <label className="block space-y-2">
            <span className="block text-sm font-semibold text-chalk">Routine Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (validationError) setValidationError(null);
              }}
              maxLength={80}
              placeholder="e.g., Upper Body Strength or 20-Min Conditioning"
              className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 transition-colors hover:border-iron-bright focus:border-amber-crt"
              required
            />
          </label>

          <label className="block space-y-2">
            <span className="block text-sm font-semibold text-chalk">
              Short Note <span className="font-normal text-ash">(optional)</span>
            </span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="Focus area, gear needed, or pacing target"
              className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 transition-colors hover:border-iron-bright focus:border-amber-crt"
            />
          </label>
        </div>
      </div>

      {/* Exercises Section */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-chalk">Exercises</h2>
            <p className="text-xs text-ash">
              Mix rep-based sets and timed intervals in any order.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => addExercise('sets')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-surface px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Add Sets Exercise
            </button>
            <button
              type="button"
              onClick={() => addExercise('timer')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-surface px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Clock className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Add Timer Exercise
            </button>
          </div>
        </div>

        {exercises.length === 0 ? (
          <div className="deck-panel rounded-sm p-8 text-center space-y-3">
            <p className="text-sm text-ash">
              This routine has no exercises yet. Add a sets or timer block to begin.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {exercises.map((exercise, index) => (
              <div
                key={exercise.id}
                className="deck-panel rounded-sm p-4 sm:p-5 space-y-4"
              >
                {/* Exercise top row: index, name, mode switch, reorder/remove */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                  <div className="flex flex-1 items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-amber-crt tabular-nums w-6 shrink-0">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <label className="flex-1">
                      <span className="sr-only">Exercise {index + 1} name</span>
                      <input
                        type="text"
                        value={exercise.name}
                        onChange={(e) => updateExercise(exercise.id, 'name', e.target.value)}
                        maxLength={80}
                        placeholder={
                          exercise.mode === 'timer'
                            ? 'Exercise name (e.g., Forearm Plank)'
                            : 'Exercise name (e.g., Dumbbell Press)'
                        }
                        className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm font-semibold text-chalk placeholder:font-normal placeholder:text-ash/60 transition-colors hover:border-iron-bright focus:border-amber-crt"
                      />
                    </label>
                  </div>

                  {/* Interactive mode selector + ordering actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
                    <div
                      role="group"
                      aria-label={`Mode for exercise ${index + 1}`}
                      className="inline-flex rounded-sm border border-iron bg-well p-1"
                    >
                      <button
                        type="button"
                        onClick={() => switchMode(exercise.id, 'sets')}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          exercise.mode === 'sets'
                            ? 'bg-amber-crt text-canvas'
                            : 'text-ash hover:text-chalk'
                        }`}
                      >
                        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                        Sets
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMode(exercise.id, 'timer')}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          exercise.mode === 'timer'
                            ? 'bg-amber-crt text-canvas'
                            : 'text-ash hover:text-chalk'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Timer
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveExercise(index, -1)}
                        disabled={index === 0}
                        aria-label="Move exercise up"
                        title="Move up"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveExercise(index, 1)}
                        disabled={index === exercises.length - 1}
                        aria-label="Move exercise down"
                        title="Move down"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateExercise(index)}
                        aria-label="Duplicate exercise"
                        title="Duplicate exercise"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk cursor-pointer"
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeExercise(exercise.id)}
                        aria-label="Remove exercise"
                        title="Remove exercise"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-rust hover:text-rust cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Numeric parameters + optional coaching note */}
                <div className="grid grid-cols-2 gap-3 border-t border-iron/70 pt-4 sm:grid-cols-4 lg:grid-cols-12">
                  <label className="space-y-1.5 lg:col-span-2">
                    <span className="block text-xs font-semibold text-ash">
                      {exercise.mode === 'timer' ? 'Rounds' : 'Sets'}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      inputMode="numeric"
                      value={exercise.setsCount}
                      onChange={(e) =>
                        updateExercise(
                          exercise.id,
                          'setsCount',
                          e.target.value === '' ? 1 : Number(e.target.value)
                        )
                      }
                      className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                    />
                  </label>

                  {exercise.mode === 'sets' ? (
                    <label className="space-y-1.5 lg:col-span-2">
                      <span className="block text-xs font-semibold text-ash">Reps</span>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        inputMode="numeric"
                        value={exercise.reps}
                        onChange={(e) =>
                          updateExercise(
                            exercise.id,
                            'reps',
                            e.target.value === '' ? 1 : Number(e.target.value)
                          )
                        }
                        className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                      />
                    </label>
                  ) : (
                    <label className="space-y-1.5 lg:col-span-2">
                      <span className="block text-xs font-semibold text-ash">Work (sec)</span>
                      <input
                        type="number"
                        min={5}
                        max={3600}
                        step={5}
                        inputMode="numeric"
                        value={exercise.durationSeconds}
                        onChange={(e) =>
                          updateExercise(
                            exercise.id,
                            'durationSeconds',
                            e.target.value === '' ? 5 : Number(e.target.value)
                          )
                        }
                        className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                      />
                    </label>
                  )}

                  <label className="space-y-1.5 col-span-2 sm:col-span-2 lg:col-span-2">
                    <span className="block text-xs font-semibold text-ash">Rest (sec)</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={5}
                      inputMode="numeric"
                      value={exercise.restSeconds}
                      onChange={(e) =>
                        updateExercise(
                          exercise.id,
                          'restSeconds',
                          e.target.value === '' ? 0 : Number(e.target.value)
                        )
                      }
                      className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                    />
                  </label>

                  <label className="space-y-1.5 col-span-2 sm:col-span-4 lg:col-span-6">
                    <span className="block text-xs font-semibold text-ash">
                      Cue / Weight Note <span className="font-normal text-ash/70">(optional)</span>
                    </span>
                    <input
                      type="text"
                      value={exercise.notes}
                      onChange={(e) => updateExercise(exercise.id, 'notes', e.target.value)}
                      maxLength={180}
                      placeholder="e.g., 16kg bell, slow eccentric, keep ribs stacked"
                      className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 focus:border-amber-crt"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Form Footer Actions */}
      <div className="flex flex-col-reverse gap-3 border-t border-iron pt-6 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[46px] items-center justify-center rounded-sm border border-iron bg-well px-6 py-2.5 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright whitespace-nowrap cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-6 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Routine'}
        </button>
      </div>
    </form>
  );
}
