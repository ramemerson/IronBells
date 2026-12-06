import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import { WorkoutSession, formatDurationShort } from '../domain/types';

interface WorkoutCalendarProps {
  sessions: WorkoutSession[];
  selectedDateKey: string | null;
  onSelectDateKey: (dateKey: string | null) => void;
}

interface DaySummary {
  dateKey: string;
  date: Date;
  count: number;
  totalDurationSeconds: number;
  titles: string[];
  level: 0 | 1 | 2 | 3 | 4;
  inRange: boolean;
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatReadableDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function computeIntensityLevel(count: number, totalDurationSeconds: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count >= 3 || totalDurationSeconds >= 4500) return 4;
  if (count === 2 || totalDurationSeconds >= 2700) return 3;
  if (totalDurationSeconds >= 1200) return 2;
  return 1;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function WorkoutCalendar({
  sessions,
  selectedDateKey,
  onSelectDateKey,
}: WorkoutCalendarProps) {
  const currentYear = new Date().getFullYear();
  const [rangeMode, setRangeMode] = useState<'rolling' | number>('rolling');
  const [hoveredDay, setHoveredDay] = useState<DaySummary | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Available years from logged sessions (plus current year)
  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    for (const s of sessions) {
      const d = new Date(s.completedAt);
      if (!Number.isNaN(d.getTime())) {
        years.add(d.getFullYear());
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [sessions, currentYear]);

  // Group sessions by local YYYY-MM-DD
  const sessionsByDay = useMemo(() => {
    const map = new Map<
      string,
      { count: number; totalDurationSeconds: number; titles: string[] }
    >();
    for (const s of sessions) {
      const key = toLocalDateKey(s.completedAt);
      if (!key) continue;
      const existing = map.get(key) ?? { count: 0, totalDurationSeconds: 0, titles: [] };
      existing.count += 1;
      existing.totalDurationSeconds += s.durationSeconds;
      if (existing.titles.length < 3) {
        existing.titles.push(s.workoutTitle);
      }
      map.set(key, existing);
    }
    return map;
  }, [sessions]);

  // Build week columns (Sun..Sat) and aligned month labels
  const { weeks, monthLabels, totalWorkoutsInRange, activeDaysInRange, todayKey } = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayStr = toLocalDateKey(today);

    let rangeStart: Date;
    let rangeEnd: Date;

    if (rangeMode === 'rolling') {
      rangeEnd = today;
      rangeStart = new Date(today);
      rangeStart.setDate(today.getDate() - 364);
    } else {
      rangeStart = new Date(rangeMode, 0, 1);
      rangeEnd = new Date(rangeMode, 11, 31);
    }

    // Pad grid start back to Sunday and grid end forward to Saturday
    const gridStart = new Date(rangeStart);
    gridStart.setDate(rangeStart.getDate() - rangeStart.getDay());

    const gridEnd = new Date(rangeEnd);
    gridEnd.setDate(rangeEnd.getDate() + (6 - rangeEnd.getDay()));

    const builtWeeks: DaySummary[][] = [];
    const labels: { weekIndex: number; label: string }[] = [];
    let lastLabeledMonth = -1;
    let workoutsCount = 0;
    let activeDays = 0;

    const cursor = new Date(gridStart);
    let weekIdx = 0;

    while (cursor <= gridEnd) {
      const column: DaySummary[] = [];

      for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
        const cellDate = new Date(cursor);
        const key = toLocalDateKey(cellDate);
        const inRange = cellDate >= rangeStart && cellDate <= rangeEnd;
        const agg = inRange ? sessionsByDay.get(key) : undefined;
        const count = agg?.count ?? 0;
        const totalDurationSeconds = agg?.totalDurationSeconds ?? 0;
        const level = inRange ? computeIntensityLevel(count, totalDurationSeconds) : 0;

        if (inRange && count > 0) {
          workoutsCount += count;
          activeDays += 1;
        }

        // Place month label when the 1st of a month falls in this week (or first week in range)
        if (inRange) {
          const month = cellDate.getMonth();
          if (
            month !== lastLabeledMonth &&
            (cellDate.getDate() <= 7 || weekIdx === 0)
          ) {
            const prevLabel = labels[labels.length - 1];
            if (!prevLabel || weekIdx - prevLabel.weekIndex >= 2) {
              labels.push({ weekIndex: weekIdx, label: MONTH_SHORT[month] });
              lastLabeledMonth = month;
            }
          }
        }

        column.push({
          dateKey: key,
          date: cellDate,
          count,
          totalDurationSeconds,
          titles: agg?.titles ?? [],
          level,
          inRange,
        });

        cursor.setDate(cursor.getDate() + 1);
      }

      builtWeeks.push(column);
      weekIdx += 1;
    }

    return {
      weeks: builtWeeks,
      monthLabels: labels,
      totalWorkoutsInRange: workoutsCount,
      activeDaysInRange: activeDays,
      todayKey: todayStr,
    };
  }, [rangeMode, sessionsByDay]);

  // Scroll to the rightmost (most recent) weeks on mount or range change
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [rangeMode]);

  const selectedDayInfo = useMemo(() => {
    if (!selectedDateKey) return null;
    for (const col of weeks) {
      for (const day of col) {
        if (day.dateKey === selectedDateKey) return day;
      }
    }
    return null;
  }, [weeks, selectedDateKey]);

  const inspectedDay = hoveredDay ?? selectedDayInfo;

  const cellColorClass = (level: 0 | 1 | 2 | 3 | 4) => {
    switch (level) {
      case 0:
        return 'bg-well border border-iron/80 hover:border-iron-bright';
      case 1:
        return 'bg-amber-crt/35 border border-amber-crt/50';
      case 2:
        return 'bg-amber-crt/60 border border-amber-crt/70';
      case 3:
        return 'bg-amber-crt/80 border border-amber-crt/90';
      case 4:
        return 'bg-amber-crt border border-amber-crt';
    }
  };

  return (
    <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-4">
      {/* Calendar Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-amber-crt shrink-0" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold text-chalk">Workout Activity</h2>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono text-ash tabular-nums">
            <span>
              <strong className="text-chalk">{totalWorkoutsInRange}</strong>{' '}
              {totalWorkoutsInRange === 1 ? 'workout' : 'workouts'}{' '}
              {rangeMode === 'rolling' ? 'in the last 12 months' : `in ${rangeMode}`}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {activeDaysInRange} active {activeDaysInRange === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>

        {/* Range selector */}
        <div
          role="group"
          aria-label="Activity calendar range"
          className="inline-flex self-start rounded-sm border border-iron bg-well p-1 overflow-x-auto max-w-full sm:self-auto"
        >
          <button
            type="button"
            onClick={() => setRangeMode('rolling')}
            className={`min-h-[34px] rounded-sm px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              rangeMode === 'rolling'
                ? 'bg-amber-crt text-accent-ink'
                : 'text-ash hover:text-chalk'
            }`}
          >
            Last 12m
          </button>
          {availableYears.slice(0, 3).map((year) => (
            <button
              key={year}
              type="button"
              onClick={() => setRangeMode(year)}
              className={`min-h-[34px] rounded-sm px-2.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rangeMode === year
                  ? 'bg-amber-crt text-accent-ink'
                  : 'text-ash hover:text-chalk'
              }`}
            >
              {year}
            </button>
          ))}
        </div>
      </div>

      {/* GitHub-style Contribution Grid */}
      <div
        ref={scrollRef}
        className="overflow-x-auto pb-2"
        onMouseLeave={() => setHoveredDay(null)}
      >
        <div className="inline-block min-w-max">
          {/* Month labels aligned to week columns */}
          <div className="flex items-end pl-9 mb-1.5 h-4 relative">
            {weeks.map((_, wIdx) => {
              const found = monthLabels.find((m) => m.weekIndex === wIdx);
              return (
                <div
                  key={wIdx}
                  className="w-[14px] mr-[3px] shrink-0 text-[10px] font-mono text-ash leading-none"
                >
                  {found ? found.label : ''}
                </div>
              );
            })}
          </div>

          {/* 7 weekday rows × N week columns */}
          <div className="flex items-start">
            {/* Weekday axis labels */}
            <div className="w-9 pr-2 flex flex-col gap-[3px] shrink-0 text-[10px] font-mono text-ash select-none">
              <span className="h-[14px] leading-[14px]" />
              <span className="h-[14px] leading-[14px]">Mon</span>
              <span className="h-[14px] leading-[14px]" />
              <span className="h-[14px] leading-[14px]">Wed</span>
              <span className="h-[14px] leading-[14px]" />
              <span className="h-[14px] leading-[14px]">Fri</span>
              <span className="h-[14px] leading-[14px]" />
            </div>

            {/* Week columns */}
            <div className="flex gap-[3px]" role="grid" aria-label="Workout activity calendar">
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-[3px]" role="row">
                  {week.map((day) => {
                    if (!day.inRange) {
                      return (
                        <span
                          key={day.dateKey}
                          className="h-[14px] w-[14px] rounded-[3px] opacity-0 pointer-events-none"
                          aria-hidden="true"
                        />
                      );
                    }

                    const isSelected = selectedDateKey === day.dateKey;
                    const isToday = day.dateKey === todayKey;
                    const label =
                      day.count > 0
                        ? `${formatReadableDate(day.date)}: ${day.count} ${day.count === 1 ? 'workout' : 'workouts'} (${formatDurationShort(day.totalDurationSeconds)})`
                        : `${formatReadableDate(day.date)}: No workouts`;

                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        role="gridcell"
                        title={label}
                        aria-label={label}
                        aria-pressed={isSelected}
                        onMouseEnter={() => setHoveredDay(day)}
                        onFocus={() => setHoveredDay(day)}
                        onClick={() =>
                          onSelectDateKey(isSelected ? null : day.dateKey)
                        }
                        className={`relative flex h-[14px] w-[14px] items-center justify-center rounded-[3px] transition-transform hover:scale-110 cursor-pointer ${cellColorClass(
                          day.level
                        )} ${
                          isSelected
                            ? 'ring-2 ring-chalk ring-offset-1 ring-offset-surface z-10'
                            : isToday
                              ? 'ring-1 ring-chalk/60'
                              : ''
                        }`}
                      >
                        {day.count > 0 && (
                          <span
                            className="h-[4px] w-[4px] rounded-full bg-accent-ink/75"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom inspection & legend bar */}
      <div className="flex flex-col gap-3 border-t border-iron/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-h-[24px] flex flex-wrap items-center gap-2 text-xs font-mono text-ash tabular-nums">
          {inspectedDay ? (
            <>
              <span className="font-semibold text-chalk">
                {formatReadableDate(inspectedDay.date)}
              </span>
              <span aria-hidden="true">·</span>
              {inspectedDay.count > 0 ? (
                <span className="text-amber-crt font-semibold">
                  {inspectedDay.count} {inspectedDay.count === 1 ? 'workout' : 'workouts'} (
                  {formatDurationShort(inspectedDay.totalDurationSeconds)})
                  {inspectedDay.titles.length > 0 ? ` — ${inspectedDay.titles.join(', ')}` : ''}
                </span>
              ) : (
                <span>No workouts logged</span>
              )}
              {selectedDateKey && (
                <button
                  type="button"
                  onClick={() => onSelectDateKey(null)}
                  className="ml-1 inline-flex items-center gap-1 rounded-sm border border-iron bg-well px-2 py-0.5 font-sans text-[11px] font-semibold text-chalk hover:border-iron-bright cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  Clear day
                </button>
              )}
            </>
          ) : (
            <span>Hover or select any day to inspect or filter workouts.</span>
          )}
        </div>

        {/* Intensity legend */}
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-ash shrink-0">
          <span>Less</span>
          <span
            className="inline-block h-[12px] w-[12px] rounded-[2px] bg-well border border-iron/80"
            aria-hidden="true"
          />
          <span
            className="inline-block h-[12px] w-[12px] rounded-[2px] bg-amber-crt/35 border border-amber-crt/50"
            aria-hidden="true"
          />
          <span
            className="inline-block h-[12px] w-[12px] rounded-[2px] bg-amber-crt/60 border border-amber-crt/70"
            aria-hidden="true"
          />
          <span
            className="inline-block h-[12px] w-[12px] rounded-[2px] bg-amber-crt/80 border border-amber-crt/90"
            aria-hidden="true"
          />
          <span
            className="inline-block h-[12px] w-[12px] rounded-[2px] bg-amber-crt border border-amber-crt"
            aria-hidden="true"
          />
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
