import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Hourglass,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  SkipForward,
  Volume2,
  VolumeX,
  X,
  Zap,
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
  isRoundRest?: boolean;
}

function formatStepUpNext(ex: Exercise): string {
  if (ex.mode === 'break' || ex.mode === 'timer') {
    return `${ex.name} · ${formatDurationShort(ex.durationSeconds)}`;
  }
  return `${ex.name} · ${ex.reps} ${ex.reps === 1 ? 'rep' : 'reps'}`;
}

function getAutoPaceMs(ex: Exercise): number {
  return Math.max(15, Math.round(ex.reps * 2.5)) * 1000;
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
  const strokeColor =
    accent === 'amber' ? 'var(--color-amber-crt)' : 'var(--color-sage-ox)';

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
          stroke="var(--color-elevated)"
          strokeWidth={stroke}
        />
        {/* Retro segmented tick marks */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius - 13}
          fill="none"
          stroke="var(--color-iron)"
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
  const isCircuit = workout.structure === 'circuit';
  const totalRounds = isCircuit ? Math.max(1, workout.roundsCount || 1) : 1;

  const [phase, setPhase] = useState<RunnerPhase>('active');
  const [exerciseIdx, setExerciseIdx] = useState(0);
  // In circuit mode: current circuit round (0..totalRounds-1).
  // In standard mode: current timer round (0..currentExercise.setsCount-1).
  const [activeRoundIdx, setActiveRoundIdx] = useState(0);

  // Standard mode completion map: exerciseId -> boolean[]
  const [completedMap, setCompletedMap] = useState<Record<string, boolean[]>>(() => {
    const map: Record<string, boolean[]> = {};
    for (const ex of workout.exercises) {
      map[ex.id] = Array.from(
        { length: ex.mode === 'break' ? 1 : Math.max(1, ex.setsCount) },
        () => false
      );
    }
    return map;
  });

  // Circuit mode completion grid: [roundIdx][exerciseIdx] -> boolean
  const [circuitCompleted, setCircuitCompleted] = useState<boolean[][]>(() =>
    Array.from({ length: totalRounds }, () =>
      Array.from({ length: workout.exercises.length }, () => false)
    )
  );

  // Hands-free automatic workout progression (from exercise -> break -> next exercise)
  const [autoAdvance, setAutoAdvance] = useState<boolean>(Boolean(workout.autoAdvance));

  // Drift-free countdown clock state (shared across timer work, standalone break, auto-pace sets, and rest intervals)
  const firstExercise = workout.exercises[0];
  const initialWorkMs = !firstExercise
    ? 0
    : firstExercise.mode === 'timer' || firstExercise.mode === 'break'
      ? firstExercise.durationSeconds * 1000
      : workout.autoAdvance
        ? getAutoPaceMs(firstExercise)
        : 0;

  const [timerTotalMs, setTimerTotalMs] = useState<number>(initialWorkMs);
  const [timerRemainingMs, setTimerRemainingMs] = useState<number>(initialWorkMs);
  const [timerEndAt, setTimerEndAt] = useState<number | null>(() =>
    workout.autoAdvance && initialWorkMs > 0 ? Date.now() + initialWorkMs : null
  );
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
  const queueItemRefs = useRef<Record<string, HTMLLIElement | null>>({});

  // Keep phone screen awake while actively training
  useWakeLock(phase !== 'completed');

  const currentExercise: Exercise | undefined = workout.exercises[exerciseIdx];
  const currentSetFlags = currentExercise ? completedMap[currentExercise.id] ?? [] : [];
  const isCurrentCircuitStepDone =
    isCircuit && Boolean(circuitCompleted[activeRoundIdx]?.[exerciseIdx]);

  // Overall progress counts (excluding standalone breaks from work totals)
  const progressTotals = useMemo(() => {
    const workIndices = workout.exercises
      .map((ex, i) => (ex.mode !== 'break' ? i : -1))
      .filter((i) => i >= 0);

    if (isCircuit) {
      const totalSets = totalRounds * workIndices.length;
      let doneSets = 0;
      let completedRounds = 0;

      for (let r = 0; r < totalRounds; r++) {
        let roundAllDone = workIndices.length > 0;
        for (const i of workIndices) {
          if (circuitCompleted[r]?.[i]) {
            doneSets += 1;
          } else {
            roundAllDone = false;
          }
        }
        if (roundAllDone) completedRounds += 1;
      }

      let doneExercises = 0;
      for (const i of workIndices) {
        const allRoundsDone = Array.from({ length: totalRounds }).every((_, r) =>
          Boolean(circuitCompleted[r]?.[i])
        );
        if (allRoundsDone) doneExercises += 1;
      }

      return {
        totalSets,
        doneSets,
        totalWorkExercises: workIndices.length,
        doneExercises,
        completedRounds,
      };
    }

    let totalSets = 0;
    let doneSets = 0;
    let doneExercises = 0;

    for (const i of workIndices) {
      const ex = workout.exercises[i];
      const flags = completedMap[ex.id] ?? [];
      totalSets += flags.length;
      const completedInEx = flags.filter(Boolean).length;
      doneSets += completedInEx;
      if (flags.length > 0 && completedInEx === flags.length) {
        doneExercises += 1;
      }
    }

    return {
      totalSets,
      doneSets,
      totalWorkExercises: workIndices.length,
      doneExercises,
      completedRounds: 0,
    };
  }, [workout.exercises, completedMap, circuitCompleted, isCircuit, totalRounds]);

  // Compute human-readable "Up next" preview for active circuit step or standalone break
  const upNextDescription = useMemo(() => {
    if (isCircuit) {
      if (exerciseIdx + 1 < workout.exercises.length) {
        const nextEx = workout.exercises[exerciseIdx + 1];
        if (nextEx.mode === 'break') {
          return `${nextEx.name} (${formatDurationShort(nextEx.durationSeconds)})`;
        }
        const detail =
          nextEx.mode === 'timer'
            ? formatDurationShort(nextEx.durationSeconds)
            : `${nextEx.reps} ${nextEx.reps === 1 ? 'rep' : 'reps'}`;
        return `${nextEx.name} · ${detail}`;
      }
      if (activeRoundIdx + 1 < totalRounds) {
        const firstEx = workout.exercises[0];
        if (workout.roundRestSeconds > 0 && currentExercise?.mode !== 'break') {
          return `${formatDurationShort(workout.roundRestSeconds)} round break → Round ${activeRoundIdx + 2}`;
        }
        return `Round ${activeRoundIdx + 2} · ${firstEx?.name ?? 'Start'}`;
      }
      return 'Finish workout';
    }

    if (exerciseIdx + 1 < workout.exercises.length) {
      const nextEx = workout.exercises[exerciseIdx + 1];
      return nextEx.name;
    }
    return 'Finish workout';
  }, [
    isCircuit,
    exerciseIdx,
    activeRoundIdx,
    totalRounds,
    workout.exercises,
    workout.roundRestSeconds,
    currentExercise?.mode,
  ]);

  // Update elapsed workout clock every 500ms while active/resting
  useEffect(() => {
    if (phase === 'completed') return;
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - sessionStartRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [phase]);

  // Keep the active step scrolled into view inside the right-hand Routine Queue
  useEffect(() => {
    if (!currentExercise) return;
    const node = queueItemRefs.current[currentExercise.id];
    if (node) {
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [currentExercise, activeRoundIdx]);

  const loadExercise = useCallback(
    (nextIdx: number, nextRound = 0, autoStart = false) => {
      const ex = workout.exercises[nextIdx];
      if (!ex) return;
      setPhase('active');
      setExerciseIdx(nextIdx);
      setActiveRoundIdx(nextRound);
      setPendingNext(null);
      lastBeepSecondRef.current = null;

      const shouldAutoStart = autoStart || autoAdvance;

      if (ex.mode === 'timer' || ex.mode === 'break') {
        const ms = ex.durationSeconds * 1000;
        setTimerTotalMs(ms);
        setTimerRemainingMs(ms);
        if (shouldAutoStart) {
          setTimerEndAt(Date.now() + ms);
          if (ex.mode === 'break') {
            playRestStart(muted);
          }
        } else {
          setTimerEndAt(null);
        }
      } else if (autoAdvance) {
        const ms = getAutoPaceMs(ex);
        setTimerTotalMs(ms);
        setTimerRemainingMs(ms);
        setTimerEndAt(Date.now() + ms);
      } else {
        setTimerTotalMs(0);
        setTimerRemainingMs(0);
        setTimerEndAt(null);
      }
    },
    [workout.exercises, muted, autoAdvance]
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

  // Determine what follows after completing a step in CIRCUIT mode
  const resolveAfterCircuitStepComplete = useCallback(
    (roundIdx: number, exIdx: number) => {
      const ex = workout.exercises[exIdx];
      if (!ex) return;

      const nextExIdx = exIdx + 1;
      if (nextExIdx < workout.exercises.length) {
        const nextEx = workout.exercises[nextExIdx];

        if (ex.mode === 'break') {
          playWorkStart(muted);
          loadExercise(
            nextExIdx,
            roundIdx,
            autoAdvance || nextEx.mode === 'break' || nextEx.mode === 'timer'
          );
          return;
        }

        if (nextEx.mode === 'break') {
          // Enter standalone break directly without double-resting
          loadExercise(nextExIdx, roundIdx, true);
          return;
        }

        if (ex.restSeconds > 0) {
          startRest(ex.restSeconds, {
            exerciseIndex: nextExIdx,
            roundIndex: roundIdx,
            autoStartTimer: autoAdvance || nextEx.mode === 'timer',
            label: `Round ${roundIdx + 1} · ${formatStepUpNext(nextEx)}`,
          });
          return;
        }

        // Back-to-back immediate transition
        loadExercise(
          nextExIdx,
          roundIdx,
          autoAdvance || (ex.mode === 'timer' && nextEx.mode === 'timer')
        );
        return;
      }

      // Finished last step in this round — check if more rounds remain
      const nextRoundIdx = roundIdx + 1;
      if (nextRoundIdx < totalRounds) {
        const firstEx = workout.exercises[0];
        if (!firstEx) {
          finishWorkoutNow();
          return;
        }

        if (ex.mode === 'break') {
          playWorkStart(muted);
          loadExercise(
            0,
            nextRoundIdx,
            autoAdvance || firstEx.mode === 'break' || firstEx.mode === 'timer'
          );
          return;
        }

        if (firstEx.mode === 'break') {
          loadExercise(0, nextRoundIdx, true);
          return;
        }

        if (workout.roundRestSeconds > 0) {
          startRest(workout.roundRestSeconds, {
            exerciseIndex: 0,
            roundIndex: nextRoundIdx,
            autoStartTimer: autoAdvance || firstEx.mode === 'timer',
            label: `Round ${nextRoundIdx + 1} of ${totalRounds} · ${formatStepUpNext(firstEx)}`,
            isRoundRest: true,
          });
          return;
        }

        loadExercise(
          0,
          nextRoundIdx,
          autoAdvance || (ex.mode === 'timer' && firstEx.mode === 'timer')
        );
        return;
      }

      finishWorkoutNow();
    },
    [
      workout.exercises,
      workout.roundRestSeconds,
      totalRounds,
      muted,
      autoAdvance,
      loadExercise,
      startRest,
      finishWorkoutNow,
    ]
  );

  // Determine what follows after completing a set/round/break in STANDARD mode
  const resolveAfterStandardComplete = useCallback(
    (exIndex: number, updatedFlags: boolean[], finishedRoundIdx?: number) => {
      const ex = workout.exercises[exIndex];
      if (!ex) return;

      if (ex.mode === 'break') {
        const nextExIndex = exIndex + 1;
        if (nextExIndex < workout.exercises.length) {
          const nextEx = workout.exercises[nextExIndex];
          playWorkStart(muted);
          loadExercise(
            nextExIndex,
            0,
            autoAdvance || nextEx.mode === 'break' || nextEx.mode === 'timer'
          );
        } else {
          finishWorkoutNow();
        }
        return;
      }

      const allDoneInEx = updatedFlags.every(Boolean);

      if (!allDoneInEx) {
        const nextRound =
          typeof finishedRoundIdx === 'number'
            ? updatedFlags.findIndex((done, i) => !done && i > finishedRoundIdx)
            : updatedFlags.findIndex((done) => !done);
        const targetRound =
          nextRound >= 0 ? nextRound : updatedFlags.findIndex((done) => !done);

        startRest(ex.restSeconds, {
          exerciseIndex: exIndex,
          roundIndex: targetRound >= 0 ? targetRound : 0,
          autoStartTimer: autoAdvance || ex.mode === 'timer',
          label: `${ex.name} · ${ex.mode === 'timer' ? 'Round' : 'Set'} ${targetRound + 1} of ${ex.setsCount}`,
        });
        return;
      }

      const nextExIndex = exIndex + 1;
      if (nextExIndex < workout.exercises.length) {
        const nextEx = workout.exercises[nextExIndex];
        if (nextEx.mode === 'break') {
          loadExercise(nextExIndex, 0, true);
        } else {
          startRest(ex.restSeconds, {
            exerciseIndex: nextExIndex,
            roundIndex: 0,
            autoStartTimer: autoAdvance || nextEx.mode === 'timer',
            label: formatStepUpNext(nextEx),
          });
        }
      } else {
        finishWorkoutNow();
      }
    },
    [workout.exercises, muted, autoAdvance, loadExercise, startRest, finishWorkoutNow]
  );

  // Mark current step complete (used by timer/break auto-zero and manual complete buttons)
  const completeActiveTimedStep = useCallback(() => {
    if (!currentExercise) return;

    if (isCircuit) {
      setCircuitCompleted((prev) =>
        prev.map((row, r) =>
          r === activeRoundIdx
            ? row.map((flag, i) => (i === exerciseIdx ? true : flag))
            : row
        )
      );
      resolveAfterCircuitStepComplete(activeRoundIdx, exerciseIdx);
      return;
    }

    const prevFlags = completedMap[currentExercise.id] ?? [];
    const targetIdx = currentExercise.mode === 'break' ? 0 : activeRoundIdx;
    const nextFlags = prevFlags.map((flag, idx) => (idx === targetIdx ? true : flag));
    setCompletedMap((prev) => ({
      ...prev,
      [currentExercise.id]: nextFlags,
    }));
    resolveAfterStandardComplete(exerciseIdx, nextFlags, targetIdx);
  }, [
    currentExercise,
    isCircuit,
    activeRoundIdx,
    exerciseIdx,
    completedMap,
    resolveAfterCircuitStepComplete,
    resolveAfterStandardComplete,
  ]);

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
              pendingNext.autoStartTimer || autoAdvance
            );
          } else {
            setPhase('active');
          }
        } else if (
          phase === 'active' &&
          currentExercise &&
          (currentExercise.mode === 'timer' || currentExercise.mode === 'break')
        ) {
          completeActiveTimedStep();
        } else if (
          phase === 'active' &&
          currentExercise &&
          currentExercise.mode === 'sets' &&
          autoAdvance
        ) {
          if (isCircuit) {
            setCircuitCompleted((prev) =>
              prev.map((row, r) =>
                r === activeRoundIdx
                  ? row.map((flag, i) => (i === exerciseIdx ? true : flag))
                  : row
              )
            );
            playSetCheck(muted);
            resolveAfterCircuitStepComplete(activeRoundIdx, exerciseIdx);
          } else {
            const prevFlags = completedMap[currentExercise.id] ?? [];
            const nextUnchecked = prevFlags.findIndex((done) => !done);
            if (nextUnchecked >= 0) {
              const nextFlags = prevFlags.map((flag, idx) =>
                idx === nextUnchecked ? true : flag
              );
              setCompletedMap((prev) => ({
                ...prev,
                [currentExercise.id]: nextFlags,
              }));
              playSetCheck(muted);
              resolveAfterStandardComplete(exerciseIdx, nextFlags, nextUnchecked);
            } else if (exerciseIdx < workout.exercises.length - 1) {
              loadExercise(exerciseIdx + 1, 0, true);
            } else {
              finishWorkoutNow();
            }
          }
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
    autoAdvance,
    isCircuit,
    activeRoundIdx,
    exerciseIdx,
    completedMap,
    workout.exercises.length,
    loadExercise,
    currentExercise,
    completeActiveTimedStep,
    resolveAfterCircuitStepComplete,
    resolveAfterStandardComplete,
    finishWorkoutNow,
  ]);

  const handleToggleAutoAdvance = () => {
    unlockAudio();
    const next = !autoAdvance;
    setAutoAdvance(next);
    if (phase !== 'active' || !currentExercise) return;

    if (next) {
      if (currentExercise.mode === 'timer' || currentExercise.mode === 'break') {
        if (timerEndAt === null) {
          const ms =
            timerRemainingMs > 0 ? timerRemainingMs : currentExercise.durationSeconds * 1000;
          if (timerTotalMs <= 0) setTimerTotalMs(ms);
          setTimerEndAt(Date.now() + ms);
        }
      } else {
        const ms = timerRemainingMs > 0 ? timerRemainingMs : getAutoPaceMs(currentExercise);
        setTimerTotalMs(ms);
        setTimerRemainingMs(ms);
        setTimerEndAt(Date.now() + ms);
      }
    } else if (currentExercise.mode === 'sets') {
      setTimerEndAt(null);
      setTimerTotalMs(0);
      setTimerRemainingMs(0);
    }
  };

  // Handlers for Standard Sets mode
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
      resolveAfterStandardComplete(exerciseIdx, nextFlags, setIndex);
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

  // Handlers for Circuit Sets step
  const handleCompleteCircuitStep = () => {
    if (!currentExercise) return;
    unlockAudio();
    setCircuitCompleted((prev) =>
      prev.map((row, r) =>
        r === activeRoundIdx
          ? row.map((flag, i) => (i === exerciseIdx ? true : flag))
          : row
      )
    );
    playSetCheck(muted);
    resolveAfterCircuitStepComplete(activeRoundIdx, exerciseIdx);
  };

  const handleToggleCircuitStepDone = () => {
    if (!currentExercise) return;
    unlockAudio();
    const wasDone = Boolean(circuitCompleted[activeRoundIdx]?.[exerciseIdx]);
    setCircuitCompleted((prev) =>
      prev.map((row, r) =>
        r === activeRoundIdx
          ? row.map((flag, i) => (i === exerciseIdx ? !wasDone : flag))
          : row
      )
    );
    if (!wasDone) {
      playSetCheck(muted);
    }
  };

  // Handlers for Timer mode, Break mode, and Rest phase
  const handleToggleTimerRun = () => {
    unlockAudio();
    if (timerEndAt !== null) {
      const remaining = Math.max(0, timerEndAt - Date.now());
      setTimerRemainingMs(remaining);
      setTimerEndAt(null);
    } else {
      const ms =
        timerRemainingMs > 0
          ? timerRemainingMs
          : currentExercise && (currentExercise.mode === 'timer' || currentExercise.mode === 'break')
            ? currentExercise.durationSeconds * 1000
            : 30000;
      if (timerTotalMs <= 0) setTimerTotalMs(ms);
      setTimerEndAt(Date.now() + ms);
      if (phase === 'active' && ms === timerTotalMs) {
        if (currentExercise?.mode === 'break') {
          playRestStart(muted);
        } else {
          playWorkStart(muted);
        }
      }
    }
  };

  const handleResetTimer = () => {
    if (!currentExercise || (currentExercise.mode !== 'timer' && currentExercise.mode !== 'break')) {
      return;
    }
    const ms = currentExercise.durationSeconds * 1000;
    setTimerEndAt(null);
    setTimerTotalMs(ms);
    setTimerRemainingMs(ms);
    lastBeepSecondRef.current = null;
  };

  const handleCompleteTimerManually = () => {
    if (!currentExercise) return;
    unlockAudio();
    setTimerEndAt(null);
    lastBeepSecondRef.current = null;
    if (currentExercise.mode === 'timer') {
      playSetCheck(muted);
    }
    completeActiveTimedStep();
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

  // Manual step navigation (Prev / Next)
  const canGoPrev = isCircuit ? activeRoundIdx > 0 || exerciseIdx > 0 : exerciseIdx > 0;
  const hasNextManual = isCircuit
    ? exerciseIdx < workout.exercises.length - 1 || activeRoundIdx < totalRounds - 1
    : exerciseIdx < workout.exercises.length - 1;

  const handleManualPrev = () => {
    if (isCircuit) {
      if (exerciseIdx > 0) {
        loadExercise(exerciseIdx - 1, activeRoundIdx, false);
      } else if (activeRoundIdx > 0) {
        loadExercise(workout.exercises.length - 1, activeRoundIdx - 1, false);
      }
      return;
    }
    if (exerciseIdx > 0) {
      loadExercise(exerciseIdx - 1, 0, false);
    }
  };

  const handleManualNext = () => {
    if (isCircuit) {
      if (exerciseIdx < workout.exercises.length - 1) {
        loadExercise(exerciseIdx + 1, activeRoundIdx, false);
      } else if (activeRoundIdx < totalRounds - 1) {
        loadExercise(0, activeRoundIdx + 1, false);
      } else {
        finishWorkoutNow();
      }
      return;
    }
    if (exerciseIdx < workout.exercises.length - 1) {
      loadExercise(exerciseIdx + 1, 0, false);
    } else {
      finishWorkoutNow();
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
              Save this workout to your session log to track your active time and streak.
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
                {isCircuit
                  ? `${progressTotals.completedRounds}/${totalRounds}`
                  : `${progressTotals.doneExercises}/${progressTotals.totalWorkExercises}`}
              </div>
              <div className="text-xs text-ash mt-1">
                {isCircuit ? 'Rounds finished' : 'Exercises done'}
              </div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-chalk tabular-nums sm:text-3xl">
                {progressTotals.doneSets}/{progressTotals.totalSets}
              </div>
              <div className="text-xs text-ash mt-1">
                {isCircuit ? 'Circuit steps' : 'Sets & rounds'}
              </div>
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
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-6 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-50 whitespace-nowrap cursor-pointer"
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
            {isCircuit ? (
              <>
                <span className="font-semibold text-amber-crt">
                  Round {activeRoundIdx + 1} of {totalRounds}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Step {exerciseIdx + 1} of {workout.exercises.length}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {progressTotals.doneSets}/{progressTotals.totalSets} done
                </span>
              </>
            ) : (
              <>
                <span>
                  Step {exerciseIdx + 1} of {workout.exercises.length}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {progressTotals.doneSets}/{progressTotals.totalSets} sets done
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Elapsed {formatClock(elapsedSeconds)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleAutoAdvance}
            aria-pressed={autoAdvance}
            title="Automatically advance from exercise to break to next exercise without tapping"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              autoAdvance
                ? 'border-amber-crt bg-amber-crt/15 text-amber-crt'
                : 'border-iron bg-well text-ash hover:border-iron-bright hover:text-chalk'
            }`}
          >
            <Zap className="h-4 w-4" aria-hidden="true" />
            <span>{autoAdvance ? 'Auto-Flow On' : 'Auto-Flow'}</span>
          </button>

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
              className="min-h-[44px] rounded-sm bg-rust px-4 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              Exit Workout
            </button>
          </div>
        </div>
      )}

      {/* Main 2-column desktop split: Primary active console (left) + Queue (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Focal Anchor: Active Exercise, Standalone Break, or Rest Console */}
        <div className="deck-panel rounded-sm p-5 sm:p-7 space-y-6 lg:col-span-8">
          {phase === 'rest' ? (
            /* REST PHASE CONSOLE (between sets, between circuit exercises, or between circuit rounds) */
            <div className="space-y-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-iron pb-4">
                <div>
                  <div className="text-xs font-semibold text-sage-ox">
                    {pendingNext?.isRoundRest ? 'Between-Round Break' : 'Rest Interval'}
                  </div>
                  <h2 className="font-display text-3xl font-bold text-chalk sm:text-4xl">
                    {pendingNext?.isRoundRest
                      ? `Round ${activeRoundIdx + 1} Complete`
                      : 'Recover & Reset'}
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
                accent="sage"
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
                  className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-sm bg-amber-crt px-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  Skip Break
                </button>
              </div>
            </div>
          ) : currentExercise ? (
            /* ACTIVE STEP CONSOLE */
            <div className="space-y-6">
              {/* Step header */}
              <div className="space-y-2 border-b border-iron pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-mono tabular-nums ${
                      currentExercise.mode === 'break' ? 'text-sage-ox' : 'text-amber-crt'
                    }`}
                  >
                    {currentExercise.mode === 'break' ? (
                      <>
                        <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />
                        {isCircuit
                          ? `Timed Break · Round ${activeRoundIdx + 1} of ${totalRounds}`
                          : 'Timed Break'}
                      </>
                    ) : isCircuit ? (
                      <>
                        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                        Round {activeRoundIdx + 1} of {totalRounds} · Step {exerciseIdx + 1} of{' '}
                        {workout.exercises.length}
                      </>
                    ) : currentExercise.mode === 'timer' ? (
                      `Timed Interval · Round ${Math.min(activeRoundIdx + 1, currentExercise.setsCount)} of ${currentExercise.setsCount}`
                    ) : (
                      `Sets & Reps · ${currentSetFlags.filter(Boolean).length} of ${currentExercise.setsCount} completed`
                    )}
                  </span>

                  {currentExercise.mode === 'break' ? (
                    <span className="text-xs font-mono text-ash">
                      Up next: <span className="text-chalk">{upNextDescription}</span>
                    </span>
                  ) : currentExercise.restSeconds > 0 ? (
                    <span className="text-xs font-mono text-ash tabular-nums">
                      {isCircuit ? 'Break after' : 'Rest'}:{' '}
                      {formatDurationShort(currentExercise.restSeconds)}
                    </span>
                  ) : null}
                </div>

                <h2 className="font-display text-3xl font-bold tracking-tight text-chalk sm:text-4xl">
                  {currentExercise.name}
                </h2>

                {currentExercise.notes && (
                  <p className="text-sm text-ash">{currentExercise.notes}</p>
                )}
              </div>

              {currentExercise.mode === 'break' ? (
                /* STANDALONE TIMED BREAK BODY */
                <div className="space-y-6">
                  <CircularGauge
                    progress={gaugeProgress}
                    timeText={formatClock(timerRemainingMs / 1000)}
                    caption={
                      isRunning
                        ? 'Break timer running'
                        : timerRemainingMs === timerTotalMs
                          ? 'Ready to start break'
                          : 'Paused'
                    }
                    accent="sage"
                  />

                  <div className="grid grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => handleAddRestSeconds(15)}
                      className="inline-flex min-h-[54px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-well px-3 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="h-4 w-4 text-sage-ox" aria-hidden="true" />
                      15s
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleTimerRun}
                      className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-3 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      {isRunning ? (
                        <>
                          <Pause className="h-4 w-4" aria-hidden="true" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                          {timerRemainingMs < timerTotalMs ? 'Resume' : 'Start'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleCompleteTimerManually}
                      className="inline-flex min-h-[54px] items-center justify-center gap-1.5 rounded-sm bg-sage-ox px-3 text-sm font-semibold text-white transition-colors hover:opacity-90 active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <SkipForward className="h-4 w-4" aria-hidden="true" />
                      Skip Break
                    </button>
                  </div>
                </div>
              ) : currentExercise.mode === 'timer' ? (
                /* TIMER EXERCISE BODY (Standard & Circuit) */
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

                  {/* Standard timer round indicator strip */}
                  {!isCircuit && (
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
                  )}

                  {/* Primary thumb-zone timer controls */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <button
                      type="button"
                      onClick={handleToggleTimerRun}
                      className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 text-base font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] sm:col-span-6 whitespace-nowrap cursor-pointer"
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
                      onClick={handleCompleteTimerManually}
                      className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 text-sm font-semibold text-chalk transition-colors hover:border-sage-ox hover:text-sage-ox sm:col-span-3 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Mark Done
                    </button>
                  </div>
                </div>
              ) : isCircuit ? (
                /* CIRCUIT REPS STEP BODY */
                <div className="space-y-6">
                  <div className="rounded-sm border border-iron bg-well px-5 py-7 text-center space-y-2">
                    <div className="font-mono text-xs uppercase tracking-wider text-ash">
                      Target Reps · Round {activeRoundIdx + 1}
                    </div>
                    <div className="font-mono text-6xl font-semibold tracking-tight text-amber-crt tabular-nums">
                      {currentExercise.reps}
                    </div>
                    <div className="text-sm font-semibold text-chalk">
                      {currentExercise.reps === 1 ? 'rep' : 'reps'}
                    </div>
                    <div className="pt-2 text-xs font-mono text-ash">
                      Up next: <span className="text-chalk">{upNextDescription}</span>
                    </div>
                  </div>

                  {autoAdvance && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-amber-crt/40 bg-amber-crt/10 px-4 py-2.5">
                      <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-amber-crt tabular-nums">
                        <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                        {isRunning
                          ? `Auto-advancing in ${formatClock(timerRemainingMs / 1000)}`
                          : `Auto-Flow paused · ${formatClock(timerRemainingMs / 1000)}`}
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleTimerRun}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-amber-crt/50 bg-well px-3 text-xs font-semibold text-chalk hover:border-amber-crt whitespace-nowrap cursor-pointer"
                      >
                        {isRunning ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            Pause Auto
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            Resume Auto
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Primary single-thumb CTA */}
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <button
                      type="button"
                      onClick={handleCompleteCircuitStep}
                      className="inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 text-base font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <Check className="h-5 w-5" aria-hidden="true" />
                      {exerciseIdx < workout.exercises.length - 1
                        ? 'Complete & Next Step'
                        : activeRoundIdx < totalRounds - 1
                          ? `Complete Round ${activeRoundIdx + 1}`
                          : 'Complete Final Step'}
                    </button>

                    {isCurrentCircuitStepDone && (
                      <button
                        type="button"
                        onClick={handleToggleCircuitStepDone}
                        className="inline-flex min-h-[56px] items-center justify-center rounded-sm border border-sage-ox/60 bg-sage-ox/10 px-4 text-xs font-semibold text-sage-ox transition-colors hover:bg-sage-ox/20 whitespace-nowrap cursor-pointer"
                      >
                        Logged · Undo
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                /* STANDARD SETS EXERCISE BODY */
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
                                  ? 'border-sage-ox bg-sage-ox text-white'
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
                              <div className="text-sm font-semibold">Set {sIdx + 1}</div>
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

                  {autoAdvance && nextUncheckedSetIndex >= 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-amber-crt/40 bg-amber-crt/10 px-4 py-2.5">
                      <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-amber-crt tabular-nums">
                        <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                        {isRunning
                          ? `Auto-completing Set ${nextUncheckedSetIndex + 1} in ${formatClock(timerRemainingMs / 1000)}`
                          : `Auto-Flow paused · ${formatClock(timerRemainingMs / 1000)}`}
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleTimerRun}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-amber-crt/50 bg-well px-3 text-xs font-semibold text-chalk hover:border-amber-crt whitespace-nowrap cursor-pointer"
                      >
                        {isRunning ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            Pause Auto
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            Resume Auto
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Primary single-thumb CTA */}
                  <button
                    type="button"
                    onClick={handleCompleteNextSet}
                    className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 text-base font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                  >
                    <Check className="h-5 w-5" aria-hidden="true" />
                    {nextUncheckedSetIndex >= 0
                      ? `Complete Set ${nextUncheckedSetIndex + 1}`
                      : exerciseIdx < workout.exercises.length - 1
                        ? 'Next Step'
                        : 'Finish Workout'}
                  </button>
                </div>
              )}

              {/* Prev / Next step manual navigation */}
              <div className="flex items-center justify-between gap-3 border-t border-iron pt-4">
                <button
                  type="button"
                  onClick={handleManualPrev}
                  disabled={!canGoPrev}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-iron bg-well px-4 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright disabled:opacity-35 whitespace-nowrap cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </button>

                <button
                  type="button"
                  onClick={handleManualNext}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-iron bg-well px-4 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright whitespace-nowrap cursor-pointer"
                >
                  {hasNextManual ? (
                    <>
                      {isCircuit && exerciseIdx === workout.exercises.length - 1
                        ? `Round ${activeRoundIdx + 2}`
                        : 'Next Step'}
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

        {/* Scrollable Exercise Queue Panel (capped to viewport height on desktop) */}
        <aside className="deck-panel flex max-h-[55dvh] flex-col gap-4 rounded-sm p-5 lg:sticky lg:top-20 lg:col-span-4 lg:max-h-[calc(100dvh-6.5rem)]">
          <div className="flex shrink-0 items-baseline justify-between border-b border-iron pb-3">
            <h3 className="font-display text-xl font-bold text-chalk">
              {isCircuit ? `Round ${activeRoundIdx + 1} Queue` : 'Routine Queue'}
            </h3>
            <span className="font-mono text-xs text-ash tabular-nums">
              {isCircuit
                ? `${progressTotals.completedRounds}/${totalRounds} rounds`
                : `${progressTotals.doneExercises}/${progressTotals.totalWorkExercises} done`}
            </span>
          </div>

          {/* Circuit round selector strip */}
          {isCircuit && (
            <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-iron/70 pb-3">
              {Array.from({ length: totalRounds }).map((_, rIdx) => {
                const workDoneInRound = workout.exercises.every(
                  (ex, exI) => ex.mode === 'break' || Boolean(circuitCompleted[rIdx]?.[exI])
                );
                const isSelectedRound = rIdx === activeRoundIdx;

                return (
                  <button
                    key={rIdx}
                    type="button"
                    onClick={() => loadExercise(0, rIdx, false)}
                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-sm border px-2.5 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                      workDoneInRound
                        ? isSelectedRound
                          ? 'border-sage-ox bg-sage-ox text-white'
                          : 'border-sage-ox/60 bg-sage-ox/15 text-sage-ox'
                        : isSelectedRound
                          ? 'border-amber-crt bg-amber-crt/15 text-chalk'
                          : 'border-iron bg-well text-ash hover:border-iron-bright hover:text-chalk'
                    }`}
                  >
                    {workDoneInRound && <Check className="h-3 w-3" aria-hidden="true" />}
                    R{rIdx + 1}
                  </button>
                );
              })}
            </div>
          )}

          <ol className="min-h-0 flex-1 divide-y divide-iron/70 overflow-y-auto overscroll-contain pr-1">
            {workout.exercises.map((ex, idx) => {
              const isBreak = ex.mode === 'break';
              const isActive = idx === exerciseIdx && phase !== 'rest';

              let isAllDone = false;
              let statusLabel = '';

              if (isCircuit) {
                isAllDone = Boolean(circuitCompleted[activeRoundIdx]?.[idx]);
                statusLabel = isAllDone ? 'Done' : isActive ? 'Active' : 'Pending';
              } else {
                const flags = completedMap[ex.id] ?? [];
                const doneCount = flags.filter(Boolean).length;
                isAllDone = flags.length > 0 && doneCount === flags.length;
                statusLabel = isAllDone
                  ? 'Done'
                  : isBreak
                    ? isActive
                      ? 'Active'
                      : 'Pending'
                    : `${doneCount}/${flags.length}`;
              }

              return (
                <li
                  key={ex.id}
                  ref={(el) => {
                    queueItemRefs.current[ex.id] = el;
                  }}
                >
                  <button
                    type="button"
                    onClick={() => loadExercise(idx, isCircuit ? activeRoundIdx : 0, false)}
                    className={`flex min-h-[52px] w-full items-center justify-between gap-3 px-2 py-3 text-left transition-colors cursor-pointer ${
                      isActive ? 'bg-elevated text-chalk' : 'text-chalk/85 hover:bg-well'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            isAllDone
                              ? 'text-sage-ox'
                              : isActive
                                ? isBreak
                                  ? 'text-sage-ox font-semibold'
                                  : 'text-amber-crt font-semibold'
                                : 'text-ash'
                          }`}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`truncate text-sm font-semibold ${
                            isBreak && !isAllDone ? 'text-sage-ox' : ''
                          }`}
                        >
                          {ex.name}
                        </span>
                      </div>
                      <div className="pl-6 font-mono text-xs text-ash tabular-nums">
                        {isBreak
                          ? `Break · ${formatDurationShort(ex.durationSeconds)}`
                          : isCircuit
                            ? ex.mode === 'timer'
                              ? formatDurationShort(ex.durationSeconds)
                              : `${ex.reps} ${ex.reps === 1 ? 'rep' : 'reps'}`
                            : ex.mode === 'timer'
                              ? `${ex.setsCount} × ${formatDurationShort(ex.durationSeconds)}`
                              : `${ex.setsCount} × ${ex.reps} reps`}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 font-mono text-xs tabular-nums ${
                        isAllDone
                          ? 'text-sage-ox font-semibold'
                          : isActive
                            ? isBreak
                              ? 'text-sage-ox font-semibold'
                              : 'text-amber-crt font-semibold'
                            : 'text-ash'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          {isCircuit && workout.roundRestSeconds > 0 && (
            <div className="shrink-0 border-t border-iron/70 pt-3 font-mono text-xs text-ash tabular-nums">
              Round break: {formatDurationShort(workout.roundRestSeconds)} between rounds
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
