import { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import {
  ScheduleEntry,
  Workout,
  WorkoutSession,
  estimateWorkoutSeconds,
  formatDurationShort,
} from '../domain/types';

interface ScheduleViewProps {
  workouts: Workout[];
  schedules: ScheduleEntry[];
  sessions: WorkoutSession[];
  onAddSchedule: (
    entry: Omit<ScheduleEntry, 'id' | 'createdAt' | 'profileId'>
  ) => Promise<ScheduleEntry>;
  onDeleteSchedule: (id: string) => Promise<void>;
  onStartWorkout: (workout: Workout) => void;
  onCreateRoutine: () => void;
}

const WEEKDAYS_MON_FIRST = [
  { day: 1, short: 'Mon', full: 'Monday' },
  { day: 2, short: 'Tue', full: 'Tuesday' },
  { day: 3, short: 'Wed', full: 'Wednesday' },
  { day: 4, short: 'Thu', full: 'Thursday' },
  { day: 5, short: 'Fri', full: 'Friday' },
  { day: 6, short: 'Sat', full: 'Saturday' },
  { day: 0, short: 'Sun', full: 'Sunday' },
] as const;

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function ScheduleView({
  workouts,
  schedules,
  sessions,
  onAddSchedule,
  onDeleteSchedule,
  onStartWorkout,
  onCreateRoutine,
}: ScheduleViewProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => toDateKey(today), [today]);
  const todayDow = today.getDay();

  const [mode, setMode] = useState<'weekly' | 'monthly'>('weekly');
  const [monthCursor, setMonthCursor] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  // Per-day inline add form state in Weekly mode
  const [addingDay, setAddingDay] = useState<number | null>(null);
  const [weeklyWorkoutId, setWeeklyWorkoutId] = useState<string>('');
  const [weeklyNote, setWeeklyNote] = useState<string>('');

  // Selected date add form state in Monthly mode
  const [monthlyWorkoutId, setMonthlyWorkoutId] = useState<string>('');
  const [monthlyNote, setMonthlyNote] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const workoutById = useMemo(() => {
    const map = new Map<string, Workout>();
    for (const w of workouts) map.set(w.id, w);
    return map;
  }, [workouts]);

  const weeklyByDay = useMemo(() => {
    const map = new Map<number, ScheduleEntry[]>();
    for (const item of schedules) {
      if (item.scheduleType === 'weekly' && item.dayOfWeek !== null) {
        if (!workoutById.has(item.workoutId)) continue;
        const list = map.get(item.dayOfWeek) ?? [];
        list.push(item);
        map.set(item.dayOfWeek, list);
      }
    }
    return map;
  }, [schedules, workoutById]);

  const monthlyByDate = useMemo(() => {
    const map = new Map<string, ScheduleEntry[]>();
    for (const item of schedules) {
      if (item.scheduleType === 'monthly' && item.scheduledDate) {
        if (!workoutById.has(item.workoutId)) continue;
        const list = map.get(item.scheduledDate) ?? [];
        list.push(item);
        map.set(item.scheduledDate, list);
      }
    }
    return map;
  }, [schedules, workoutById]);

  const completedDates = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      const d = new Date(s.completedAt);
      if (!Number.isNaN(d.getTime())) set.add(toDateKey(d));
    }
    return set;
  }, [sessions]);

  // Combined workouts scheduled for TODAY (monthly pinned + weekly recurring)
  const todaysEntries = useMemo(() => {
    const pinned = monthlyByDate.get(todayKey) ?? [];
    const recurring = weeklyByDay.get(todayDow) ?? [];
    return [...pinned, ...recurring];
  }, [monthlyByDate, weeklyByDay, todayKey, todayDow]);

  // Calendar grid for the visible month (Mon-Sun)
  const monthCells = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Monday = 0 .. Sunday = 6
    const leadingBlanks = (firstOfMonth.getDay() + 6) % 7;

    const cells: Array<{
      dateKey: string | null;
      dayNum: number | null;
      dayOfWeek: number | null;
    }> = [];

    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push({ dateKey: null, dayNum: null, dayOfWeek: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dt = new Date(year, month, d);
      cells.push({
        dateKey: toDateKey(dt),
        dayNum: d,
        dayOfWeek: dt.getDay(),
      });
    }
    return cells;
  }, [monthCursor]);

  const selectedDateObj = useMemo(() => parseDateKey(selectedDateKey), [selectedDateKey]);
  const selectedPinned = monthlyByDate.get(selectedDateKey) ?? [];
  const selectedRecurring = weeklyByDay.get(selectedDateObj.getDay()) ?? [];

  const handleAddWeekly = async (dayOfWeek: number) => {
    const chosenId = weeklyWorkoutId || workouts[0]?.id;
    if (!chosenId) return;
    setBusy(true);
    try {
      await onAddSchedule({
        scheduleType: 'weekly',
        dayOfWeek,
        scheduledDate: null,
        workoutId: chosenId,
        notes: weeklyNote.trim(),
        sortOrder: (weeklyByDay.get(dayOfWeek)?.length ?? 0),
      });
      setWeeklyNote('');
      setAddingDay(null);
    } finally {
      setBusy(false);
    }
  };

  const handleAddMonthly = async () => {
    const chosenId = monthlyWorkoutId || workouts[0]?.id;
    if (!chosenId) return;
    setBusy(true);
    try {
      await onAddSchedule({
        scheduleType: 'monthly',
        dayOfWeek: null,
        scheduledDate: selectedDateKey,
        workoutId: chosenId,
        notes: monthlyNote.trim(),
        sortOrder: selectedPinned.length,
      });
      setMonthlyNote('');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setBusy(true);
    try {
      await onDeleteSchedule(id);
    } finally {
      setBusy(false);
    }
  };

  const monthHeading = monthCursor.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  return (
    <section className="space-y-8">
      {/* Header & Mode Switch */}
      <div className="flex flex-col gap-5 border-b border-iron pb-6 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
            Routine Planner
          </h1>
          <p className="text-sm text-ash sm:text-base">
            Assign workouts to a repeating weekly split or schedule specific dates across your monthly calendar.
          </p>
        </div>

        <div
          role="group"
          aria-label="Planner cadence"
          className="inline-flex self-start rounded-sm border border-iron bg-well p-1 shrink-0"
        >
          <button
            type="button"
            onClick={() => setMode('weekly')}
            aria-pressed={mode === 'weekly'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'weekly' ? 'bg-amber-crt text-accent-ink' : 'text-ash hover:text-chalk'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
            Weekly Split
          </button>
          <button
            type="button"
            onClick={() => setMode('monthly')}
            aria-pressed={mode === 'monthly'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'monthly' ? 'bg-amber-crt text-accent-ink' : 'text-ash hover:text-chalk'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            Monthly Calendar
          </button>
        </div>
      </div>

      {/* Empty routines guard */}
      {workouts.length === 0 ? (
        <div className="deck-panel rounded-sm p-8 sm:p-10 space-y-4">
          <h2 className="font-display text-2xl font-bold text-chalk">
            Create a routine first to plan your week or month
          </h2>
          <p className="text-sm text-ash max-w-xl">
            Once you have at least one saved workout routine, you can map out your weekly split and monthly calendar here.
          </p>
          <button
            type="button"
            onClick={onCreateRoutine}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-sm bg-amber-crt px-5 text-sm font-semibold text-accent-ink hover:bg-amber-bright whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Routine
          </button>
        </div>
      ) : (
        <>
          {/* Today's Plan Banner */}
          <div className="deck-panel rounded-sm p-5 space-y-4 border-amber-crt/40">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-iron pb-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-crt" aria-hidden="true" />
                <h2 className="font-display text-2xl font-bold text-chalk">
                  Today’s Plan
                </h2>
              </div>
              <span className="font-mono text-xs text-ash">
                {today.toLocaleDateString(undefined, {
                  weekday: 'long',
                  month: 'short',
                  day: 'numeric',
                })}
              </span>
            </div>

            {todaysEntries.length === 0 ? (
              <p className="text-sm text-ash">
                Rest day — no workouts scheduled for today. Assign a routine below to add one to today’s schedule.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {todaysEntries.map((entry) => {
                  const workout = workoutById.get(entry.workoutId);
                  if (!workout) return null;
                  const est = estimateWorkoutSeconds(workout);
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-sm border border-iron bg-well px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-chalk">
                          {workout.title}
                        </div>
                        <div className="font-mono text-xs text-ash tabular-nums">
                          {entry.scheduleType === 'monthly' ? 'Scheduled date' : 'Weekly split'} · ~
                          {formatDurationShort(est)}
                          {entry.notes ? ` · ${entry.notes}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onStartWorkout(workout)}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-sm bg-amber-crt px-3.5 text-xs font-semibold text-accent-ink hover:bg-amber-bright whitespace-nowrap cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        Start
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {mode === 'weekly' ? (
            /* WEEKLY SPLIT VIEW */
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {WEEKDAYS_MON_FIRST.map(({ day, full }) => {
                const entries = weeklyByDay.get(day) ?? [];
                const isToday = day === todayDow;
                const isAdding = addingDay === day;

                return (
                  <div
                    key={day}
                    className={`deck-panel flex flex-col justify-between rounded-sm p-5 space-y-4 ${
                      isToday ? 'border-amber-crt/60' : ''
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-baseline justify-between border-b border-iron pb-2.5">
                        <h3 className="font-display text-2xl font-bold text-chalk">
                          {full}
                        </h3>
                        <span
                          className={`font-mono text-xs ${
                            isToday ? 'font-semibold text-amber-crt' : 'text-ash'
                          }`}
                        >
                          {isToday
                            ? 'Today'
                            : entries.length === 0
                              ? 'Rest day'
                              : `${entries.length} ${entries.length === 1 ? 'workout' : 'workouts'}`}
                        </span>
                      </div>

                      {entries.length === 0 ? (
                        <p className="text-xs text-ash py-2">
                          No routines scheduled on {full}s yet.
                        </p>
                      ) : (
                        <ul className="divide-y divide-iron/70">
                          {entries.map((entry) => {
                            const workout = workoutById.get(entry.workoutId);
                            if (!workout) return null;
                            return (
                              <li
                                key={entry.id}
                                className="flex items-center justify-between gap-2 py-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-chalk">
                                    {workout.title}
                                  </div>
                                  <div className="font-mono text-xs text-ash tabular-nums">
                                    ~{formatDurationShort(estimateWorkoutSeconds(workout))}
                                    {entry.notes ? ` · ${entry.notes}` : ''}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onStartWorkout(workout)}
                                    aria-label={`Start ${workout.title}`}
                                    title="Start workout"
                                    className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm bg-amber-crt text-accent-ink hover:bg-amber-bright cursor-pointer"
                                  >
                                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteEntry(entry.id)}
                                    aria-label={`Remove ${workout.title} from ${full}`}
                                    title="Remove from day"
                                    className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-iron bg-well text-ash hover:border-rust hover:text-rust cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {isAdding ? (
                      <div className="space-y-2 border-t border-iron/70 pt-3">
                        <select
                          value={weeklyWorkoutId || workouts[0]?.id || ''}
                          onChange={(e) => setWeeklyWorkoutId(e.target.value)}
                          className="min-h-[40px] w-full rounded-sm border border-iron bg-well px-3 text-xs text-chalk focus:border-amber-crt"
                        >
                          {workouts.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.title}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={weeklyNote}
                          onChange={(e) => setWeeklyNote(e.target.value)}
                          maxLength={140}
                          placeholder="Optional note (e.g., Morning session)"
                          className="min-h-[38px] w-full rounded-sm border border-iron bg-well px-3 text-xs text-chalk placeholder:text-ash/60 focus:border-amber-crt"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAddWeekly(day)}
                            className="min-h-[38px] flex-1 rounded-sm bg-amber-crt px-3 text-xs font-semibold text-accent-ink hover:bg-amber-bright disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            Save to {full}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAddingDay(null);
                              setWeeklyNote('');
                            }}
                            className="min-h-[38px] rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-ash hover:text-chalk cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingDay(day);
                          setWeeklyWorkoutId(workouts[0]?.id ?? '');
                          setWeeklyNote('');
                        }}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-sm border border-dashed border-iron bg-well px-3 text-xs font-semibold text-ash transition-colors hover:border-amber-crt hover:text-chalk cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-amber-crt" aria-hidden="true" />
                        Add Workout
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* MONTHLY CALENDAR VIEW */
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Calendar Grid */}
              <div className="deck-panel rounded-sm p-5 space-y-4 lg:col-span-7">
                <div className="flex items-center justify-between gap-2 border-b border-iron pb-3">
                  <h2 className="font-display text-2xl font-bold text-chalk">
                    {monthHeading}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setMonthCursor(
                          (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                        )
                      }
                      aria-label="Previous month"
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-iron bg-well text-chalk hover:border-iron-bright cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMonthCursor(new Date(today.getFullYear(), today.getMonth(), 1));
                        setSelectedDateKey(todayKey);
                      }}
                      className="min-h-[38px] rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-chalk hover:border-iron-bright cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMonthCursor(
                          (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                        )
                      }
                      aria-label="Next month"
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-iron bg-well text-chalk hover:border-iron-bright cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Weekday column headers */}
                <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[11px] text-ash">
                  {WEEKDAYS_MON_FIRST.map(({ short }) => (
                    <div key={short} className="py-1">
                      {short}
                    </div>
                  ))}
                </div>

                {/* Day cells */}
                <div className="grid grid-cols-7 gap-1.5">
                  {monthCells.map((cell, idx) => {
                    if (!cell.dateKey || cell.dayNum === null || cell.dayOfWeek === null) {
                      return <div key={`blank-${idx}`} className="min-h-[60px]" />;
                    }
                    const pinnedCount = monthlyByDate.get(cell.dateKey)?.length ?? 0;
                    const weeklyCount = weeklyByDay.get(cell.dayOfWeek)?.length ?? 0;
                    const hasLogged = completedDates.has(cell.dateKey);
                    const isSelected = cell.dateKey === selectedDateKey;
                    const isToday = cell.dateKey === todayKey;

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={() => setSelectedDateKey(cell.dateKey!)}
                        className={`flex min-h-[62px] flex-col items-start justify-between rounded-sm border p-2 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-amber-crt bg-amber-crt/15 text-chalk'
                            : isToday
                              ? 'border-iron-bright bg-elevated/70 text-chalk hover:border-amber-crt/60'
                              : 'border-iron bg-well text-chalk/85 hover:border-iron-bright'
                        }`}
                      >
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            isToday ? 'font-bold text-amber-crt' : 'font-semibold'
                          }`}
                        >
                          {cell.dayNum}
                        </span>

                        <div className="flex flex-wrap items-center gap-1">
                          {pinnedCount > 0 && (
                            <span
                              title={`${pinnedCount} scheduled for this date`}
                              className="h-2 w-2 rounded-full bg-amber-crt"
                            />
                          )}
                          {weeklyCount > 0 && (
                            <span
                              title={`${weeklyCount} from weekly split`}
                              className="h-2 w-2 rounded-full border border-amber-crt/70"
                            />
                          )}
                          {hasLogged && (
                            <span
                              title="Workout logged"
                              className="h-2 w-2 rounded-full bg-sage-ox"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-iron/70 pt-3 text-xs text-ash">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-crt" />
                    Pinned to date
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full border border-amber-crt/70" />
                    Weekly split
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-sage-ox" />
                    Completed session
                  </span>
                </div>
              </div>

              {/* Selected Date Inspector & Add Form */}
              <div className="deck-panel rounded-sm p-5 space-y-5 lg:col-span-5">
                <div className="border-b border-iron pb-3 space-y-1">
                  <div className="font-mono text-xs text-amber-crt">{selectedDateKey}</div>
                  <h3 className="font-display text-2xl font-bold text-chalk">
                    {selectedDateObj.toLocaleDateString(undefined, {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </h3>
                </div>

                {/* Pinned Workouts for this exact date */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-chalk">
                    Scheduled on this date ({selectedPinned.length})
                  </div>
                  {selectedPinned.length === 0 ? (
                    <p className="text-xs text-ash">
                      No date-specific workouts pinned here yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-iron/70 border border-iron rounded-sm bg-well">
                      {selectedPinned.map((entry) => {
                        const workout = workoutById.get(entry.workoutId);
                        if (!workout) return null;
                        return (
                          <li
                            key={entry.id}
                            className="flex items-center justify-between gap-2 px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-chalk">
                                {workout.title}
                              </div>
                              <div className="font-mono text-xs text-ash tabular-nums">
                                ~{formatDurationShort(estimateWorkoutSeconds(workout))}
                                {entry.notes ? ` · ${entry.notes}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onStartWorkout(workout)}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-sm bg-amber-crt px-2.5 text-xs font-semibold text-accent-ink hover:bg-amber-bright cursor-pointer"
                              >
                                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                Start
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteEntry(entry.id)}
                                aria-label={`Remove ${workout.title}`}
                                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-iron bg-surface text-ash hover:border-rust hover:text-rust cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Recurring Weekly Workouts on this weekday */}
                {selectedRecurring.length > 0 && (
                  <div className="space-y-2 border-t border-iron/70 pt-4">
                    <div className="text-xs font-semibold text-ash">
                      Recurring Weekly Split (
                      {selectedDateObj.toLocaleDateString(undefined, { weekday: 'long' })}s)
                    </div>
                    <ul className="space-y-2">
                      {selectedRecurring.map((entry) => {
                        const workout = workoutById.get(entry.workoutId);
                        if (!workout) return null;
                        return (
                          <li
                            key={entry.id}
                            className="flex items-center justify-between gap-2 rounded-sm border border-iron/70 bg-well/60 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-chalk">
                                {workout.title}
                              </div>
                              <div className="font-mono text-xs text-ash tabular-nums">
                                ~{formatDurationShort(estimateWorkoutSeconds(workout))}
                                {entry.notes ? ` · ${entry.notes}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onStartWorkout(workout)}
                              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-sm border border-iron bg-surface px-2.5 text-xs font-semibold text-chalk hover:border-amber-crt cursor-pointer"
                            >
                              <Play className="h-3.5 w-3.5 fill-current text-amber-crt" aria-hidden="true" />
                              Start
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {/* Pin Workout to this calendar date */}
                <div className="space-y-2.5 border-t border-iron/70 pt-4">
                  <div className="text-xs font-semibold text-chalk">
                    Add workout to {selectedDateKey}
                  </div>
                  <select
                    value={monthlyWorkoutId || workouts[0]?.id || ''}
                    onChange={(e) => setMonthlyWorkoutId(e.target.value)}
                    className="min-h-[42px] w-full rounded-sm border border-iron bg-well px-3 text-sm text-chalk focus:border-amber-crt"
                  >
                    {workouts.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={monthlyNote}
                    onChange={(e) => setMonthlyNote(e.target.value)}
                    maxLength={140}
                    placeholder="Optional note (e.g., Deload week, outdoor session)"
                    className="min-h-[42px] w-full rounded-sm border border-iron bg-well px-3 text-sm text-chalk placeholder:text-ash/60 focus:border-amber-crt"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAddMonthly()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 text-sm font-semibold text-accent-ink hover:bg-amber-bright disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Schedule on {selectedDateKey}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
