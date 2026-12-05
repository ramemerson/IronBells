import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Exercise, Workout, formatClock, formatDurationShort } from '../domain/types';
import {
  playCountdownTick,
  playRestStart,
  playSetCheck,
  playWorkStart,
  playWorkoutComplete,
  unlockAudio,
} from '../utils/audio';
import { useWakeLock } from '../utils/wakeLock';

interface LiveRunnerProps {
  workout: Workout;
  onCompleteSession: (summary: {
    workoutId: string;
    workoutTitle: string;
    durationSeconds: number;
    exercisesCompleted: number;
    setsCompleted: number;
    notes: string;
  }) => Promise<void>;
  onExit: () => void;
}

type RunnerPhase = 'active' | 'rest' | 'completed';

interface PendingTransition {
  exerciseIndex: number;
  roundIndex: number;
  autoStartTimer: boolean;
  label: string;
}

function CircularGauge({
  progress,
  timeText,
  caption,
  accent,
}: {
  progress: number; // 0..1 remaining fraction
  timeText: string;
  caption: string;
  accent: 'amber' | 'sage';
}) {
  const size = 236;
  const stroke = 7;
  const radius = (size - stroke * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, progress));
  const dashOffset = circumference * (1 - clamped);
  const strokeColor = accent === 'amber' ? '#E59B2C' : '#63A878';

  return (
    <div className="relative mx-auto flex h-[236px] w-[236px] items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        {/* Recessed track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#252B28"
          strokeWidth={stroke}
        />
        {/* Retro segmented tick marks */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius - 13}
          fill="none"
          stroke="#2D3330"
          strokeWidth={2}
          strokeDasharray="2 10"
        />
        {/* Active progress arc */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="butt"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 120ms linear' }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
        <span className="font-mono text-5xl font-semibold tracking-tight text-chalk tabular-nums">
          {timeText}
        </span>
        <span className="mt-1.5 text-xs font-semibold text-ash">{caption}</span>
      </div>
    </div>
  );
}

export function LiveRunner({ workout, onCompleteSession, onExit }: LiveRunnerProps) {
  const [phase, setPhase] = useState<RunnerPhase>('active');
  const [exerciseIdx, setExerciseIdx] = useState(0);
  const [activeRoundIdx, setActiveRoundIdx] = useState(0); // Used for timer exercises

  // Map of exerciseId -> boolean[] of completed sets/rounds
  const [completedMap, setCompletedMap] = useState<Record<string, boolean[]>>(() => {
    const map: Record<string, boolean[]> = {};
    for (const ex of workout.exercises) {
      map[ex.id] = Array.from({ length: Math.max(1, ex.setsCount) }, () => false);
    }
    return map;
  });

  // Drift-free countdown clock state (shared between work timer and rest timer)
  const firstExercise = workout.exercises[0];
  const initialWorkMs =
    firstExercise && firstExercise.mode === 'timer'
      ? firstExercise.durationSeconds * 1000
      : 0;

  const [timerTotalMs, setTimerTotalMs] = useState<number>(initialWorkMs);
  const [timerRemainingMs, setTimerRemainingMs] = useState<number>(initialWorkMs);
  const [timerEndAt, setTimerEndAt] = useState<number | null>(null);
  const [pendingNext, setPendingNext] = useState<PendingTransition | null>(null);

  // Elapsed workout clock
  const sessionStartRef = useRef<number>(Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Audio & UI state
  const [muted, setMuted] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [sessionNote, setSessionNote] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  const lastBeepSecondRef = useRef<number | null>(null);

  // Keep phone screen awake while actively training
  useWakeLock(phase !== 'completed');

  const currentExercise: Exercise | undefined = workout.exercises[exerciseIdx];
  const currentSetFlags = currentExercise
    ? completedMap[currentExercise.id] ?? []
    : [];

  // Overall progress counts
  const progressTotals = useMemo(() => {
    let totalSets = 0;
    let doneSets = 0;
    let doneExercises = 0;

    for (const ex of workout.exercises) {
      const flags = completedMap[ex.id] ?? [];
      totalSets += flags.length;
      const completedInEx = flags.filter(Boolean).length;
      doneSets += completedInEx;
      if (flags.length > 0 && completedInEx === flags.length) {
        doneExercises += 1;
      }
    }

    return { totalSets, doneSets, doneExercises };
  }, [workout.exercises, completedMap]);

  // Update elapsed workout clock every 500ms while active/resting
  useEffect(() => {
    if (phase === 'completed') return;
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - sessionStartRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [phase]);

  const loadExercise = useCallback(
    (nextIdx: number, nextRound = 0, autoStart = false) => {
      const ex = workout.exercises[nextIdx];
      if (!ex) return;
      setPhase('active');
      setExerciseIdx(nextIdx);
      setActiveRoundIdx(nextRound);
      setPendingNext(null);
      lastBeepSecondRef.current = null;

      if (ex.mode === 'timer') {
        const ms = ex.durationSeconds * 1000;
        setTimerTotalMs(ms);
        setTimerRemainingMs(ms);
        if (autoStart) {
          setTimerEndAt(Date.now() + ms);
        } else {
          setTimerEndAt(null);
        }
      } else {
        setTimerTotalMs(0);
        setTimerRemainingMs(0);
        setTimerEndAt(null);
      }
    },
    [workout.exercises]
  );

  const startRest = useCallback(
    (restSec: number, nextTarget: PendingTransition) => {
      if (restSec <= 0) {
        loadExercise(
          nextTarget.exerciseIndex,
          nextTarget.roundIndex,
          nextTarget.autoStartTimer
        );
        return;
      }
      const ms = restSec * 1000;
      setPhase('rest');
      setPendingNext(nextTarget);
      setTimerTotalMs(ms);
      setTimerRemainingMs(ms);
      setTimerEndAt(Date.now() + ms);
      lastBeepSecondRef.current = null;
      playRestStart(muted);
    },
    [loadExercise, muted]
  );

  const finishWorkoutNow = useCallback(() => {
    setTimerEndAt(null);
    setPendingNext(null);
    setElapsedSeconds(Math.max(1, Math.floor((Date.now() - sessionStartRef.current) / 1000)));
    setPhase('completed');
    playWorkoutComplete(muted);
  }, [muted]);

  // Determine what follows after completing a specific round/set of currentExercise
  const resolveAfterSetComplete = useCallback(
    (exIndex: number, updatedFlags: boolean[], finishedRoundIdx?: number) => {
      const ex = workout.exercises[exIndex];
      if (!ex) return;

      const allDoneInEx = updatedFlags.every(Boolean);

      if (!allDoneInEx) {
        // More sets/rounds left in this exercise
        const nextRound =
          typeof finishedRoundIdx === 'number'
            ? updatedFlags.findIndex((done, i) => !done && i > finishedRoundIdx)
            : updatedFlags.findIndex((done) => !done);
        const targetRound = nextRound >= 0 ? nextRound : updatedFlags.findIndex((done) => !done);

        startRest(ex.restSeconds, {
          exerciseIndex: exIndex,
          roundIndex: targetRound >= 0 ? targetRound : 0,
          autoStartTimer: ex.mode === 'timer',
          label: `${ex.name} · ${ex.mode === 'timer' ? 'Round' : 'Set'} ${targetRound + 1} of ${ex.setsCount}`,
        });
        return;
      }

      // Exercise is complete — check if another exercise remains
      const nextExIndex = exIndex + 1;
      if (nextExIndex < workout.exercises.length) {
        const nextEx = workout.exercises[nextExIndex];
        startRest(ex.restSeconds, {
          exerciseIndex: nextExIndex,
          roundIndex: 0,
          autoStartTimer: false,
          label: `Next Exercise: ${nextEx.name}`,
        });
      } else {
        // All sets of the final exercise completed!
        finishWorkoutNow();
      }
    },
    [workout.exercises, startRest, finishWorkoutNow]
  );

  // Drift-free countdown tick loop (100ms resolution)
  useEffect(() => {
    if (timerEndAt === null || phase === 'completed') return;

    const tick = () => {
      const remaining = Math.max(0, timerEndAt - Date.now());
      setTimerRemainingMs(remaining);

      const wholeSeconds = Math.ceil(remaining / 1000);
      if (wholeSeconds > 0 && wholeSeconds <= 3 && lastBeepSecondRef.current !== wholeSeconds) {
        lastBeepSecondRef.current = wholeSeconds;
        playCountdownTick(muted);
      }

      if (remaining <= 0) {
        setTimerEndAt(null);
        lastBeepSecondRef.current = null;

        if (phase === 'rest') {
          playWorkStart(muted);
          if (pendingNext) {
            loadExercise(
              pendingNext.exerciseIndex,
              pendingNext.roundIndex,
              pendingNext.autoStartTimer
            );
          } else {
            setPhase('active');
          }
        } else if (phase === 'active' && currentExercise && currentExercise.mode === 'timer') {
          // Mark current timer round complete
          const prevFlags = completedMap[currentExercise.id] ?? [];
          const nextFlags = prevFlags.map((flag, idx) =>
            idx === activeRoundIdx ? true : flag
          );
          setCompletedMap((prev) => ({
            ...prev,
            [currentExercise.id]: nextFlags,
          }));
          resolveAfterSetComplete(exerciseIdx, nextFlags, activeRoundIdx);
        }
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 100);
    return () => window.clearInterval(intervalId);
  }, [
    timerEndAt,
    phase,
    muted,
    pendingNext,
    loadExercise,
    currentExercise,
    completedMap,
    activeRoundIdx,
    exerciseIdx,
    resolveAfterSetComplete,
  ]);

  // Handlers for Sets mode
  const handleToggleSet = (setIndex: number) => {
    if (!currentExercise) return;
    unlockAudio();
    const prevFlags = completedMap[currentExercise.id] ?? [];
    const wasDone = prevFlags[setIndex];
    const nextFlags = prevFlags.map((flag, i) => (i === setIndex ? !flag : flag));

    setCompletedMap((prev) => ({
      ...prev,
      [currentExercise.id]: nextFlags,
    }));

    if (!wasDone) {
      playSetCheck(muted);
      resolveAfterSetComplete(exerciseIdx, nextFlags, setIndex);
    }
  };

  const handleCompleteNextSet = () => {
    if (!currentExercise) return;
    const nextIdx = currentSetFlags.findIndex((done) => !done);
    if (nextIdx >= 0) {
      handleToggleSet(nextIdx);
    } else if (exerciseIdx < workout.exercises.length - 1) {
      loadExercise(exerciseIdx + 1, 0, false);
    } else {
      finishWorkoutNow();
    }
  };

  // Handlers for Timer mode & Rest mode
  const handleToggleTimerRun = () => {
    unlockAudio();
    if (timerEndAt !== null) {
      // Pause
      const remaining = Math.max(0, timerEndAt - Date.now());
      setTimerRemainingMs(remaining);
      setTimerEndAt(null);
    } else {
      // Start or resume
      const ms =
        timerRemainingMs > 0
          ? timerRemainingMs
          : currentExercise && currentExercise.mode === 'timer'
            ? currentExercise.durationSeconds * 1000
            : 30000;
      if (timerTotalMs <= 0) setTimerTotalMs(ms);
      setTimerEndAt(Date.now() + ms);
      if (phase === 'active' && ms === timerTotalMs) {
        playWorkStart(muted);
      }
    }
  };

  const handleResetTimer = () => {
    if (!currentExercise || currentExercise.mode !== 'timer') return;
    const ms = currentExercise.durationSeconds * 1000;
    setTimerEndAt(null);
    setTimerTotalMs(ms);
    setTimerRemainingMs(ms);
    lastBeepSecondRef.current = null;
  };

  const handleCompleteTimerRoundManually = () => {
    if (!currentExercise || currentExercise.mode !== 'timer') return;
    unlockAudio();
    setTimerEndAt(null);
    const prevFlags = completedMap[currentExercise.id] ?? [];
    const nextFlags = prevFlags.map((flag, i) => (i === activeRoundIdx ? true : flag));
    setCompletedMap((prev) => ({
      ...prev,
      [currentExercise.id]: nextFlags,
    }));
    playSetCheck(muted);
    resolveAfterSetComplete(exerciseIdx, nextFlags, activeRoundIdx);
  };

  const handleAddRestSeconds = (deltaSeconds: number) => {
    const deltaMs = deltaSeconds * 1000;
    setTimerTotalMs((prev) => prev + deltaMs);
    if (timerEndAt !== null) {
      setTimerEndAt((prev) => (prev !== null ? prev + deltaMs : null));
    } else {
      setTimerRemainingMs((prev) => prev + deltaMs);
    }
  };

  const handleSkipRest = () => {
    unlockAudio();
    setTimerEndAt(null);
    lastBeepSecondRef.current = null;
    if (pendingNext) {
      loadExercise(
        pendingNext.exerciseIndex,
        pendingNext.roundIndex,
        pendingNext.autoStartTimer
      );
    } else {
      setPhase('active');
    }
  };

  const handleSaveLog = async () => {
    setSavingLog(true);
    try {
      await onCompleteSession({
        workoutId: workout.id,
        workoutTitle: workout.title,
        durationSeconds: Math.max(1, elapsedSeconds),
        exercisesCompleted: progressTotals.doneExercises,
        setsCompleted: progressTotals.doneSets,
        notes: sessionNote.trim(),
      });
    } finally {
      setSavingLog(false);
    }
  };

  const isRunning = timerEndAt !== null;
  const gaugeProgress = timerTotalMs > 0 ? timerRemainingMs / timerTotalMs : 0;

  if (phase === 'completed') {
    return (
      <section className="mx-auto max-w-2xl space-y-6 py-4">
        <div className="deck-panel rounded-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-sage-ox">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Session Complete
            </div>
            <h1 className="font-display text-4xl font-bold text-chalk sm:text-5xl">
              {workout.title}
            </h1>
            <p className="text-sm text-ash">
              Save this workout to your on-device session log to track your active time and streak.
            </p>
          </div>

          {/* Unboxed tabular summary strip */}
          <div className="grid grid-cols-3 gap-4 border-y border-iron py-5">
            <div>
              <div className="font-mono text-2xl font-semibold text-amber-crt tabular-nums sm:text-3xl">
                {formatClock(elapsedSeconds)}
              </div>
              <div className="text-xs text-ash mt-1">Elapsed time</div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-chalk tabular-nums sm:text-3xl">
                {progressTotals.doneExercises}/{workout.exercises.length}
              </div>
              <div className="text-xs text-ash mt-1">Exercises done</div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-chalk tabular-nums sm:text-3xl">
                {progressTotals.doneSets}/{progressTotals.totalSets}
              </div>
              <div className="text-xs text-ash mt-1">Sets & rounds</div>
            </div>
          </div>

          <label className="block space-y-2">
            <span className="block text-sm font-semibold text-chalk">
              Session Note <span className="font-normal text-ash">(optional)</span>
            </span>
            <textarea
              rows={3}
              maxLength={240}
              value={sessionNote}
              onChange={(e) => setSessionNote(e.target.value)}
              placeholder="How did the weights, pacing, or energy feel today?"
              className="w-full rounded-sm border border-iron bg-well p-3.5 text-sm text-chalk placeholder:text-ash/60 focus:border-amber-crt"
            />
          </label>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onExit}
              className="min-h-[48px] rounded-sm border border-iron bg-well px-5 py-2.5 text-sm font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
            >
              Discard & Return
            </button>
            <button
              type="button"
              onClick={handleSaveLog}
              disabled={savingLog}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-6 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              {savingLog ? 'Saving Log...' : 'Save to Log'}
            </button>
          </div>
        </div>
      </section>
    );
  }

  const nextUncheckedSetIndex = currentSetFlags.findIndex((done) => !done);

  return (
    <section className="space-y-5 pb-10">
      {/* Compact runner status header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-iron pb-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-chalk truncate sm:text-3xl">
            {workout.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono text-ash tabular-nums">
            <span>
              Exercise {exerciseIdx + 1} of {workout.exercises.length}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {progressTotals.doneSets}/{progressTotals.totalSets} sets done
            </span>
            <span aria-hidden="true">·</span>
            <span>Elapsed {formatClock(elapsedSeconds)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              setMuted((m) => !m);
            }}
            aria-label={muted ? 'Unmute audio beeps' : 'Mute audio beeps'}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-sm border border-iron bg-well px-3.5 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright whitespace-nowrap cursor-pointer"
          >
            {muted ? (
              <>
                <VolumeX className="h-4 w-4 text-rust" aria-hidden="true" />
                <span>Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4 text-amber-crt" aria-hidden="true" />
                <span>Sound On</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={finishWorkoutNow}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-iron bg-well px-3.5 text-xs font-semibold text-chalk transition-colors hover:border-sage-ox hover:text-sage-ox whitespace-nowrap cursor-pointer"
          >
            <Flag className="h-4 w-4" aria-hidden="true" />
            <span>Finish</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmExit(true)}
            aria-label="Exit workout"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-rust hover:text-rust cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Inline exit confirmation bar */}
      {confirmExit && (
        <div
          role="alertdialog"
          aria-label="Confirm exit workout"
          className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-rust bg-rust/10 px-4 py-3"
        >
          <span className="text-sm font-semibold text-chalk">
            Leave this live workout without logging it?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmExit(false)}
              className="min-h-[44px] rounded-sm border border-iron bg-well px-4 text-xs font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
            >
              Stay in Workout
            </button>
            <button
              type="button"
              onClick={onExit}
              className="min-h-[44px] rounded-sm bg-rust px-4 text-xs font-semibold text-chalk hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              Exit Workout
            </button>
          </div>
        </div>
      )}

      {/* Main 2-column desktop split: Primary active console (left) + Queue (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Focal Anchor: Active Exercise or Rest Console */}
        <div className="deck-panel rounded-sm p-5 sm:p-7 space-y-6 lg:col-span-8">
          {phase === 'rest' ? (
            /* REST PHASE CONSOLE */
            <div className="space-y-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-iron pb-4">
                <div>
                  <div className="text-xs font-semibold text-amber-crt">Rest Interval</div>
                  <h2 className="font-display text-3xl font-bold text-chalk sm:text-4xl">
                    Recover & Reset
                  </h2>
                </div>
                {pendingNext && (
                  <div className="text-xs font-mono text-ash">
                    Up next: <span className="text-chalk">{pendingNext.label}</span>
                  </div>
                )}
              </div>

              <CircularGauge
                progress={gaugeProgress}
                timeText={formatClock(timerRemainingMs / 1000)}
                caption={isRunning ? 'Resting' : 'Paused'}
                accent="amber"
              />

              {/* Thumb-zone rest controls */}
              <div className="grid grid-cols-3 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleAddRestSeconds(15)}
                  className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-well px-3 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-4 w-4 text-amber-crt" aria-hidden="true" />
                  15s
                </button>
                <button
                  type="button"
                  onClick={handleToggleTimerRun}
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-3 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  {isRunning ? (
                    <>
                      <Pause className="h-4 w-4" aria-hidden="true" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      Resume
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleSkipRest}
                  className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-sm bg-amber-crt px-3 text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  Skip Rest
                </button>
              </div>
            </div>
          ) : currentExercise ? (
            /* ACTIVE EXERCISE CONSOLE */
            <div className="space-y-6">
              {/* Exercise header */}
              <div className="space-y-2 border-b border-iron pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono text-amber-crt tabular-nums">
                    {currentExercise.mode === 'timer'
                      ? `Timed Interval · Round ${Math.min(activeRoundIdx + 1, currentExercise.setsCount)} of ${currentExercise.setsCount}`
                      : `Sets & Reps · ${currentSetFlags.filter(Boolean).length} of ${currentExercise.setsCount} completed`}
                  </span>
                  {currentExercise.restSeconds > 0 && (
                    <span className="text-xs font-mono text-ash tabular-nums">
                      Rest: {formatDurationShort(currentExercise.restSeconds)}
                    </span>
                  )}
                </div>

                <h2 className="font-display text-3xl font-bold tracking-tight text-chalk sm:text-4xl">
                  {currentExercise.name}
                </h2>

                {currentExercise.notes && (
                  <p className="text-sm text-ash">{currentExercise.notes}</p>
                )}
              </div>

              {currentExercise.mode === 'timer' ? (
                /* TIMER EXERCISE BODY */
                <div className="space-y-6">
                  <CircularGauge
                    progress={gaugeProgress}
                    timeText={formatClock(timerRemainingMs / 1000)}
                    caption={
                      isRunning
                        ? 'Work timer running'
                        : timerRemainingMs === timerTotalMs
                          ? 'Ready to start'
                          : 'Paused'
                    }
                    accent="amber"
                  />

                  {/* Round indicator strip */}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {currentSetFlags.map((done, rIdx) => {
                      const isCurrent = rIdx === activeRoundIdx;
                      return (
                        <button
                          key={rIdx}
                          type="button"
                          onClick={() => {
                            setTimerEndAt(null);
                            setActiveRoundIdx(rIdx);
                            const ms = currentExercise.durationSeconds * 1000;
                            setTimerTotalMs(ms);
                            setTimerRemainingMs(ms);
                          }}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm border px-3 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                            done
                              ? 'border-sage-ox/60 bg-sage-ox/15 text-sage-ox'
                              : isCurrent
                                ? 'border-amber-crt bg-amber-crt/15 text-chalk'
                                : 'border-iron bg-well text-ash hover:border-iron-bright'
                          }`}
                        >
                          {done && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          R{rIdx + 1}
                        </button>
                      );
                    })}
                  </div>

                  {/* Primary thumb-zone timer controls */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <button
                      type="button"
                      onClick={handleToggleTimerRun}
                      className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 text-base font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] sm:col-span-6 whitespace-nowrap cursor-pointer"
                    >
                      {isRunning ? (
                        <>
                          <Pause className="h-5 w-5" aria-hidden="true" />
                          Pause Timer
                        </>
                      ) : (
                        <>
                          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                          {timerRemainingMs < timerTotalMs ? 'Resume Timer' : 'Start Timer'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleResetTimer}
                      className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright sm:col-span-3 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      Reset
                    </button>

                    <button
                      type="button"
                      onClick={handleCompleteTimerRoundManually}
                      className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 text-sm font-semibold text-chalk transition-colors hover:border-sage-ox hover:text-sage-ox sm:col-span-3 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Mark Done
                    </button>
                  </div>
                </div>
              ) : (
                /* SETS EXERCISE BODY */
                <div className="space-y-5">
                  <div className="divide-y divide-iron border border-iron rounded-sm bg-well">
                    {currentSetFlags.map((done, sIdx) => {
                      const isNext = sIdx === nextUncheckedSetIndex;
                      return (
                        <button
                          key={sIdx}
                          type="button"
                          onClick={() => handleToggleSet(sIdx)}
                          aria-pressed={done}
                          className={`flex min-h-[58px] w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors cursor-pointer ${
                            done
                              ? 'bg-sage-ox/10 text-chalk'
                              : isNext
                                ? 'bg-elevated/80 text-chalk hover:bg-elevated'
                                : 'text-chalk/85 hover:bg-elevated/50'
                          }`}
                        >
                          <div className="flex items-center gap-3.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border transition-colors ${
                                done
                                  ? 'border-sage-ox bg-sage-ox text-canvas'
                                  : isNext
                                    ? 'border-amber-crt text-amber-crt'
                                    : 'border-iron-bright text-ash'
                              }`}
                            >
                              {done ? (
                                <Check className="h-4 w-4 stroke-[2.75]" aria-hidden="true" />
                              ) : (
                                <span className="font-mono text-xs font-semibold tabular-nums">
                                  {sIdx + 1}
                                </span>
                              )}
                            </span>
                            <div>
                              <div className="text-sm font-semibold">
                                Set {sIdx + 1}
                              </div>
                              <div className="font-mono text-xs text-ash tabular-nums">
                                {currentExercise.reps}{' '}
                                {currentExercise.reps === 1 ? 'rep' : 'reps'}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`font-mono text-xs font-semibold ${
                              done
                                ? 'text-sage-ox'
                                : isNext
                                  ? 'text-amber-crt'
                                  : 'text-ash'
                            }`}
                          >
                            {done ? 'Completed' : isNext ? 'Current' : 'Pending'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Primary single-thumb CTA */}
                  <button
                    type="button"
                    onClick={handleCompleteNextSet}
                    className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 text-base font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                  >
                    <Check className="h-5 w-5" aria-hidden="true" />
                    {nextUncheckedSetIndex >= 0
                      ? `Complete Set ${nextUncheckedSetIndex + 1}`
                      : exerciseIdx < workout.exercises.length - 1
                        ? 'Next Exercise'
                        : 'Finish Workout'}
                  </button>
                </div>
              )}

              {/* Prev / Next exercise manual navigation */}
              <div className="flex items-center justify-between gap-3 border-t border-iron pt-4">
                <button
                  type="button"
                  onClick={() => loadExercise(exerciseIdx - 1, 0, false)}
                  disabled={exerciseIdx === 0}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-iron bg-well px-4 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright disabled:opacity-35 whitespace-nowrap cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </button>

                <button
                  type="button"
                  onClick={() =>
                    exerciseIdx < workout.exercises.length - 1
                      ? loadExercise(exerciseIdx + 1, 0, false)
                      : finishWorkoutNow()
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-iron bg-well px-4 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright whitespace-nowrap cursor-pointer"
                >
                  {exerciseIdx < workout.exercises.length - 1 ? (
                    <>
                      Next Exercise
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      Finish Workout
                      <Flag className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Exercise Queue Panel */}
        <aside className="deck-panel rounded-sm p-5 space-y-3 lg:col-span-4">
          <div className="flex items-baseline justify-between border-b border-iron pb-3">
            <h3 className="font-display text-xl font-bold text-chalk">Routine Queue</h3>
            <span className="font-mono text-xs text-ash tabular-nums">
              {progressTotals.doneExercises}/{workout.exercises.length} done
            </span>
          </div>

          <ol className="divide-y divide-iron/70">
            {workout.exercises.map((ex, idx) => {
              const flags = completedMap[ex.id] ?? [];
              const doneCount = flags.filter(Boolean).length;
              const isAllDone = flags.length > 0 && doneCount === flags.length;
              const isActive = idx === exerciseIdx && phase !== 'rest';

              return (
                <li key={ex.id}>
                  <button
                    type="button"
                    onClick={() => loadExercise(idx, 0, false)}
                    className={`flex min-h-[52px] w-full items-center justify-between gap-3 py-3 px-2 text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-elevated text-chalk'
                        : 'text-chalk/85 hover:bg-well'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            isAllDone
                              ? 'text-sage-ox'
                              : isActive
                                ? 'text-amber-crt font-semibold'
                                : 'text-ash'
                          }`}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate text-sm font-semibold">{ex.name}</span>
                      </div>
                      <div className="pl-6 font-mono text-xs text-ash tabular-nums">
                        {ex.mode === 'timer'
                          ? `${ex.setsCount} × ${formatDurationShort(ex.durationSeconds)}`
                          : `${ex.setsCount} × ${ex.reps} reps`}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 font-mono text-xs tabular-nums ${
                        isAllDone
                          ? 'text-sage-ox font-semibold'
                          : isActive
                            ? 'text-amber-crt font-semibold'
                            : 'text-ash'
                      }`}
                    >
                      {isAllDone ? 'Done' : `${doneCount}/${flags.length}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </section>
  );
}
