import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Clock,
  Copy,
  Folder,
  Hourglass,
  Layers,
  Plus,
  Repeat,
  Save,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  Exercise,
  ExerciseMode,
  Workout,
  WorkoutGroup,
  WorkoutStructure,
  clampInt,
  createEmptyExercise,
  createId,
  estimateWorkoutSeconds,
  formatDurationShort,
  normalizeWorkoutStructure,
  validateWorkoutDraft,
} from '../domain/types';

interface RoutineBuilderProps {
  initialWorkout: Workout | null;
  groups: WorkoutGroup[];
  onCreateGroup: (name: string) => Promise<WorkoutGroup>;
  onSave: (workout: Workout) => Promise<void>;
  onCancel: () => void;
}

export function RoutineBuilder({
  initialWorkout,
  groups,
  onCreateGroup,
  onSave,
  onCancel,
}: RoutineBuilderProps) {
  const isEditing = initialWorkout !== null;

  const initialStructure = normalizeWorkoutStructure(initialWorkout?.structure);
  const [title, setTitle] = useState(initialWorkout?.title ?? '');
  const [description, setDescription] = useState(initialWorkout?.description ?? '');
  const [groupId, setGroupId] = useState<string | null>(initialWorkout?.groupId ?? null);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [autoAdvance, setAutoAdvance] = useState<boolean>(Boolean(initialWorkout?.autoAdvance));
  const [structure, setStructure] = useState<WorkoutStructure>(initialStructure);
  const [roundsCount, setRoundsCount] = useState<number>(
    initialStructure === 'circuit' ? clampInt(initialWorkout?.roundsCount ?? 5, 1, 50, 5) : 5
  );
  const [roundRestSeconds, setRoundRestSeconds] = useState<number>(
    initialStructure === 'circuit'
      ? clampInt(initialWorkout?.roundRestSeconds ?? 60, 0, 600, 60)
      : 60
  );
  const [exercises, setExercises] = useState<Exercise[]>(() =>
    initialWorkout && initialWorkout.exercises.length > 0
      ? initialWorkout.exercises.map((e) => ({ ...e }))
      : [createEmptyExercise('sets', initialStructure), createEmptyExercise('timer', initialStructure)]
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleQuickCreateGroup = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    try {
      const created = await onCreateGroup(trimmed);
      setGroupId(created.id);
      setNewGroupName('');
      setCreatingGroup(false);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Could not create workout group.');
    }
  };

  const isCircuit = structure === 'circuit';

  const effectiveRounds = isCircuit ? clampInt(roundsCount, 1, 50, 1) : 1;
  const effectiveRoundRest = isCircuit ? clampInt(roundRestSeconds, 0, 600, 0) : 0;

  const estimatedSeconds = useMemo(
    () =>
      estimateWorkoutSeconds({
        structure,
        roundsCount: effectiveRounds,
        roundRestSeconds: effectiveRoundRest,
        exercises,
      }),
    [structure, effectiveRounds, effectiveRoundRest, exercises]
  );

  const workExerciseCount = useMemo(
    () => exercises.filter((ex) => ex.mode !== 'break').length,
    [exercises]
  );
  const breakCount = exercises.length - workExerciseCount;

  const handleStructureChange = (nextStructure: WorkoutStructure) => {
    if (nextStructure === structure) return;
    setStructure(nextStructure);
    if (nextStructure === 'circuit') {
      if (roundsCount < 2) setRoundsCount(5);
      // If all exercises are still unnamed defaults, zero out per-exercise rest for back-to-back flow
      setExercises((prev) =>
        prev.every((ex) => ex.name.trim() === '')
          ? prev.map((ex) => ({ ...ex, setsCount: 1, restSeconds: 0 }))
          : prev
      );
    } else {
      setExercises((prev) =>
        prev.map((ex) =>
          ex.mode === 'break'
            ? ex
            : {
                ...ex,
                setsCount: ex.setsCount <= 1 ? 3 : ex.setsCount,
              }
        )
      );
    }
    if (validationError) setValidationError(null);
  };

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
      prev.map((ex) => {
        if (ex.id !== id) return ex;
        if (mode === 'break') {
          return {
            ...ex,
            mode: 'break',
            name: ex.name.trim() ? ex.name : 'Rest Break',
            setsCount: 1,
            reps: 1,
            durationSeconds: ex.mode === 'break' ? ex.durationSeconds : 60,
            restSeconds: 0,
          };
        }
        const wasBreak = ex.mode === 'break';
        return {
          ...ex,
          mode,
          name: wasBreak && ex.name.trim().toLowerCase() === 'rest break' ? '' : ex.name,
          setsCount: isCircuit ? 1 : wasBreak ? 3 : ex.setsCount,
          reps: wasBreak ? 10 : ex.reps,
          durationSeconds: wasBreak ? 45 : ex.durationSeconds,
          restSeconds: isCircuit
            ? wasBreak
              ? 0
              : ex.restSeconds
            : mode === 'timer' && (wasBreak || ex.restSeconds === 60)
              ? 20
              : wasBreak
                ? 60
                : ex.restSeconds,
        };
      })
    );
  };

  const addExercise = (mode: ExerciseMode) => {
    setExercises((prev) => [...prev, createEmptyExercise(mode, structure)]);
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
    const cleanedExercises = exercises.map((ex) => {
      if (ex.mode === 'break') {
        return {
          ...ex,
          name: ex.name.trim() || 'Rest Break',
          notes: ex.notes.trim(),
          setsCount: 1,
          reps: 1,
          durationSeconds: clampInt(ex.durationSeconds, 5, 3600, 60),
          restSeconds: 0,
        };
      }
      return {
        ...ex,
        name: ex.name.trim(),
        notes: ex.notes.trim(),
        setsCount: isCircuit ? 1 : clampInt(ex.setsCount, 1, 50, 3),
        reps: clampInt(ex.reps, 1, 500, 10),
        durationSeconds: clampInt(ex.durationSeconds, 5, 3600, 45),
        restSeconds: clampInt(ex.restSeconds, 0, 600, isCircuit ? 0 : 30),
      };
    });

    const finalRoundsCount = isCircuit ? clampInt(roundsCount, 1, 50, 3) : 1;
    const finalRoundRest = isCircuit ? clampInt(roundRestSeconds, 0, 600, 0) : 0;

    const err = validateWorkoutDraft({
      title,
      description,
      structure,
      roundsCount: finalRoundsCount,
      roundRestSeconds: finalRoundRest,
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
        groupId,
        title: title.trim(),
        description: description.trim(),
        structure,
        roundsCount: finalRoundsCount,
        roundRestSeconds: finalRoundRest,
        autoAdvance,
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

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-ash tabular-nums">
          {isCircuit && (
            <>
              <span className="text-amber-crt font-semibold">
                {effectiveRounds} {effectiveRounds === 1 ? 'round' : 'rounds'}
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>
            {workExerciseCount} {workExerciseCount === 1 ? 'exercise' : 'exercises'}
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
                {effectiveRoundRest > 0
                  ? `${formatDurationShort(effectiveRoundRest)} round break`
                  : 'No round break'}
              </span>
            </>
          )}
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

      {/* Routine Metadata & Flow Mode */}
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
              placeholder="e.g., 5-Round Circuit or Upper Body Strength"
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

        {/* Workout Group & Hands-Free Auto-Flow */}
        <div className="grid grid-cols-1 gap-5 border-t border-iron/70 pt-5 md:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="builder-group-select" className="inline-flex items-center gap-1.5 text-sm font-semibold text-chalk">
                <Folder className="h-4 w-4 text-amber-crt" aria-hidden="true" />
                Workout Group <span className="font-normal text-ash">(optional)</span>
              </label>
              <button
                type="button"
                onClick={() => setCreatingGroup((prev) => !prev)}
                className="text-xs font-semibold text-amber-crt hover:text-amber-bright whitespace-nowrap cursor-pointer"
              >
                {creatingGroup ? 'Cancel' : '+ New Group'}
              </button>
            </div>

            {creatingGroup ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickCreateGroup();
                    }
                  }}
                  maxLength={60}
                  placeholder="e.g., Push / Pull / Legs or Home Kettlebell"
                  className="min-h-[44px] flex-1 rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 focus:border-amber-crt"
                />
                <button
                  type="button"
                  onClick={() => void handleQuickCreateGroup()}
                  disabled={!newGroupName.trim()}
                  className="min-h-[44px] rounded-sm bg-amber-crt px-4 text-xs font-semibold text-accent-ink hover:bg-amber-bright disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  Create
                </button>
              </div>
            ) : (
              <select
                id="builder-group-select"
                value={groupId ?? ''}
                onChange={(e) => setGroupId(e.target.value || null)}
                className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk transition-colors hover:border-iron-bright focus:border-amber-crt"
              >
                <option value="">Ungrouped</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 rounded-sm border border-iron bg-well px-4 py-3">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-chalk">
                <Zap className="h-4 w-4 text-amber-crt" aria-hidden="true" />
                Automatic Workout (Hands-Free)
              </div>
              <p className="text-xs text-ash">
                Move automatically from exercise to break to next exercise without tapping.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoAdvance}
              onClick={() => setAutoAdvance((v) => !v)}
              className={`min-h-[40px] shrink-0 rounded-sm border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                autoAdvance
                  ? 'border-amber-crt bg-amber-crt text-accent-ink'
                  : 'border-iron bg-surface text-ash hover:border-iron-bright hover:text-chalk'
              }`}
            >
              {autoAdvance ? 'Auto On' : 'Manual'}
            </button>
          </div>
        </div>

        {/* Workout Flow Selector: Standard vs Circuit */}
        <div className="border-t border-iron/70 pt-5 space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-chalk">Workout Flow</div>
              <p className="text-xs text-ash">
                {isCircuit
                  ? 'Run exercises back-to-back in sequence, then repeat the full sequence for each round.'
                  : 'Finish all sets of an exercise before advancing to the next exercise.'}
              </p>
            </div>

            <div
              role="group"
              aria-label="Workout flow"
              className="inline-flex self-start rounded-sm border border-iron bg-well p-1"
            >
              <button
                type="button"
                onClick={() => handleStructureChange('standard')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  !isCircuit ? 'bg-amber-crt text-accent-ink' : 'text-ash hover:text-chalk'
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                Standard (Set by Set)
              </button>
              <button
                type="button"
                onClick={() => handleStructureChange('circuit')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isCircuit ? 'bg-amber-crt text-accent-ink' : 'text-ash hover:text-chalk'
                }`}
              >
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                Circuit (Repeating Rounds)
              </button>
            </div>
          </div>

          {isCircuit && (
            <div className="grid grid-cols-1 gap-4 rounded-sm border border-amber-crt/35 bg-amber-crt/5 p-4 sm:grid-cols-2 lg:grid-cols-12">
              <label className="space-y-1.5 lg:col-span-3">
                <span className="block text-xs font-semibold text-chalk">Repeat Rounds</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  inputMode="numeric"
                  value={roundsCount}
                  onChange={(e) =>
                    setRoundsCount(e.target.value === '' ? 1 : Number(e.target.value))
                  }
                  className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                />
              </label>

              <label className="space-y-1.5 lg:col-span-4">
                <span className="block text-xs font-semibold text-chalk">
                  Break Between Rounds (sec)
                </span>
                <input
                  type="number"
                  min={0}
                  max={600}
                  step={5}
                  inputMode="numeric"
                  value={roundRestSeconds}
                  onChange={(e) =>
                    setRoundRestSeconds(e.target.value === '' ? 0 : Number(e.target.value))
                  }
                  className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                />
              </label>

              <div className="flex items-end lg:col-span-5">
                <p className="text-xs text-ash leading-relaxed pb-1">
                  Set round break to <span className="font-mono text-chalk">0</span> to jump
                  straight into the next round, or add timed breaks inside the sequence below.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Exercises & Breaks Section */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-chalk">
              {isCircuit ? 'Sequence per Round' : 'Exercises & Breaks'}
            </h2>
            <p className="text-xs text-ash">
              {isCircuit
                ? 'Steps run in order once per round, then the whole sequence repeats.'
                : 'Mix rep-based sets, timed intervals, and optional timed breaks in any order.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => addExercise('sets')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-surface px-3.5 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Add Sets Exercise
            </button>
            <button
              type="button"
              onClick={() => addExercise('timer')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-surface px-3.5 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Clock className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Add Timer Exercise
            </button>
            <button
              type="button"
              onClick={() => addExercise('break')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-surface px-3.5 py-2 text-xs font-semibold text-chalk transition-colors hover:border-sage-ox hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Hourglass className="h-4 w-4 text-sage-ox" aria-hidden="true" />
              Add Timed Break
            </button>
          </div>
        </div>

        {exercises.length === 0 ? (
          <div className="deck-panel rounded-sm p-8 text-center space-y-3">
            <p className="text-sm text-ash">
              This routine has no steps yet. Add a sets exercise, timed interval, or timed break to begin.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {exercises.map((exercise, index) => {
              const isBreak = exercise.mode === 'break';
              return (
                <div
                  key={exercise.id}
                  className={`deck-panel rounded-sm p-4 sm:p-5 space-y-4 ${
                    isBreak ? 'border-sage-ox/45' : ''
                  }`}
                >
                  {/* Step top row: index, name, mode switch, reorder/remove */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                    <div className="flex flex-1 items-center gap-3">
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums w-6 shrink-0 ${
                          isBreak ? 'text-sage-ox' : 'text-amber-crt'
                        }`}
                      >
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <label className="flex-1">
                        <span className="sr-only">Step {index + 1} name</span>
                        <input
                          type="text"
                          value={exercise.name}
                          onChange={(e) => updateExercise(exercise.id, 'name', e.target.value)}
                          maxLength={80}
                          placeholder={
                            isBreak
                              ? 'Break label (e.g., Water & Recovery Break)'
                              : exercise.mode === 'timer'
                                ? 'Exercise name (e.g., Forearm Plank)'
                                : 'Exercise name (e.g., Kettlebell Squat)'
                          }
                          className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm font-semibold text-chalk placeholder:font-normal placeholder:text-ash/60 transition-colors hover:border-iron-bright focus:border-amber-crt"
                        />
                      </label>
                    </div>

                    {/* Interactive mode selector + ordering actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
                      <div
                        role="group"
                        aria-label={`Mode for step ${index + 1}`}
                        className="inline-flex rounded-sm border border-iron bg-well p-1"
                      >
                        <button
                          type="button"
                          onClick={() => switchMode(exercise.id, 'sets')}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            exercise.mode === 'sets'
                              ? 'bg-amber-crt text-accent-ink'
                              : 'text-ash hover:text-chalk'
                          }`}
                        >
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                          Sets
                        </button>
                        <button
                          type="button"
                          onClick={() => switchMode(exercise.id, 'timer')}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            exercise.mode === 'timer'
                              ? 'bg-amber-crt text-accent-ink'
                              : 'text-ash hover:text-chalk'
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          Timer
                        </button>
                        <button
                          type="button"
                          onClick={() => switchMode(exercise.id, 'break')}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            exercise.mode === 'break'
                              ? 'bg-sage-ox text-white'
                              : 'text-ash hover:text-chalk'
                          }`}
                        >
                          <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />
                          Break
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveExercise(index, -1)}
                          disabled={index === 0}
                          aria-label="Move step up"
                          title="Move up"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveExercise(index, 1)}
                          disabled={index === exercises.length - 1}
                          aria-label="Move step down"
                          title="Move down"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateExercise(index)}
                          aria-label="Duplicate step"
                          title="Duplicate step"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk cursor-pointer"
                        >
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeExercise(exercise.id)}
                          aria-label="Remove step"
                          title="Remove step"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-rust hover:text-rust cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Numeric parameters + optional coaching note */}
                  {isBreak ? (
                    <div className="grid grid-cols-1 gap-3 border-t border-iron/70 pt-4 sm:grid-cols-12">
                      <label className="space-y-1.5 sm:col-span-4 lg:col-span-3">
                        <span className="block text-xs font-semibold text-sage-ox">
                          Break Duration (sec)
                        </span>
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
                          className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-sage-ox"
                        />
                      </label>

                      <label className="space-y-1.5 sm:col-span-8 lg:col-span-9">
                        <span className="block text-xs font-semibold text-ash">
                          Break Note <span className="font-normal text-ash/70">(optional)</span>
                        </span>
                        <input
                          type="text"
                          value={exercise.notes}
                          onChange={(e) => updateExercise(exercise.id, 'notes', e.target.value)}
                          maxLength={180}
                          placeholder="e.g., Grab water, shake out arms, reset weight"
                          className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 focus:border-sage-ox"
                        />
                      </label>
                    </div>
                  ) : isCircuit ? (
                    <div className="grid grid-cols-2 gap-3 border-t border-iron/70 pt-4 sm:grid-cols-4 lg:grid-cols-12">
                      {exercise.mode === 'sets' ? (
                        <label className="space-y-1.5 lg:col-span-2">
                          <span className="block text-xs font-semibold text-ash">
                            Reps / Round
                          </span>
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
                          <span className="block text-xs font-semibold text-ash">
                            Work (sec)
                          </span>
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

                      <label className="space-y-1.5 lg:col-span-3">
                        <span className="block text-xs font-semibold text-ash">
                          Break After (sec)
                        </span>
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
                          title="Optional timed break after this exercise (0 = go straight to next)"
                          className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk tabular-nums focus:border-amber-crt"
                        />
                      </label>

                      <label className="space-y-1.5 col-span-2 sm:col-span-4 lg:col-span-7">
                        <span className="block text-xs font-semibold text-ash">
                          Cue / Weight Note{' '}
                          <span className="font-normal text-ash/70">(optional)</span>
                        </span>
                        <input
                          type="text"
                          value={exercise.notes}
                          onChange={(e) => updateExercise(exercise.id, 'notes', e.target.value)}
                          maxLength={180}
                          placeholder="e.g., 16kg bell, smooth cadence"
                          className="min-h-[44px] w-full rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 focus:border-amber-crt"
                        />
                      </label>
                    </div>
                  ) : (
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
                          <span className="block text-xs font-semibold text-ash">
                            Work (sec)
                          </span>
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
                          Cue / Weight Note{' '}
                          <span className="font-normal text-ash/70">(optional)</span>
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
                  )}
                </div>
              );
            })}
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
          className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-6 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Routine'}
        </button>
      </div>
    </form>
  );
}
