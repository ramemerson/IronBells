import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  HeartPulse,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BackupPayload,
  WorkoutSession,
  computeSessionStats,
  formatDateShort,
  formatDurationShort,
  formatTimeShort,
} from '../domain/types';
import {
  buildAppleShortcutPayload,
  buildSessionsHealthCsv,
  buildSessionsTcx,
  triggerFileDownload,
} from '../domain/healthExport';
import { WorkoutCalendar, toLocalDateKey } from './WorkoutCalendar';

interface HistoryViewProps {
  sessions: WorkoutSession[];
  loading: boolean;
  onDeleteSession: (id: string) => Promise<void>;
  onExportBackup: () => Promise<BackupPayload>;
  onImportBackup: (
    rawText: string,
    mode: 'merge' | 'replace'
  ) => Promise<{ workouts: number; sessions: number }>;
  onGoToRoutines: () => void;
}

export function HistoryView({
  sessions,
  loading,
  onDeleteSession,
  onExportBackup,
  onImportBackup,
  onGoToRoutines,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [showHealthGuide, setShowHealthGuide] = useState(false);
  const [healthNotice, setHealthNotice] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => computeSessionStats(sessions), [sessions]);

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (selectedDateKey && toLocalDateKey(s.completedAt) !== selectedDateKey) {
        return false;
      }
      if (!trimmed) return true;
      return (
        s.workoutTitle.toLowerCase().includes(trimmed) ||
        s.notes.toLowerCase().includes(trimmed)
      );
    });
  }, [sessions, query, selectedDateKey]);

  const latestSession = filtered[0] ?? sessions[0] ?? null;
  const latestAppleShortcut = useMemo(
    () => (latestSession ? buildAppleShortcutPayload(latestSession) : null),
    [latestSession]
  );

  const handleExportTcx = (targetSessions: WorkoutSession[], filenamePrefix = 'irondeck-workouts') => {
    if (targetSessions.length === 0) return;
    const xml = buildSessionsTcx(targetSessions);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`${filenamePrefix}-${stamp}.tcx`, xml, 'application/vnd.garmin.tcx+xml');
    setHealthNotice(
      `Downloaded .tcx file with ${targetSessions.length} ${targetSessions.length === 1 ? 'workout' : 'workouts'}. Import into Strava, RunGap, HealthFit, or Health Sync.`
    );
  };

  const handleExportHealthCsv = (targetSessions: WorkoutSession[]) => {
    if (targetSessions.length === 0) return;
    const csv = buildSessionsHealthCsv(targetSessions);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`irondeck-health-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    setHealthNotice(
      `Downloaded Health CSV with ${targetSessions.length} ${targetSessions.length === 1 ? 'workout' : 'workouts'}.`
    );
  };

  const handleExport = async () => {
    setBackupNotice(null);
    try {
      const payload = await onExportBackup();
      const json = JSON.stringify(payload, null, 2);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerFileDownload(`irondeck-backup-${stamp}.json`, json, 'application/json');
      setBackupNotice({
        kind: 'success',
        text: `Exported ${payload.workouts.length} routines and ${payload.sessions.length} logged sessions.`,
      });
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to export device backup.',
      });
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice(null);

    try {
      const text = await file.text();
      const counts = await onImportBackup(text, importMode);
      setBackupNotice({
        kind: 'success',
        text: `Imported ${counts.workouts} routines and ${counts.sessions} sessions (${importMode === 'merge' ? 'merged with' : 'replaced'} profile data).`,
      });
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not import selected backup file.',
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section className="space-y-8">
      {/* Header & Summary Counters */}
      <div className="flex flex-col gap-6 border-b border-iron pb-6 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2 max-w-xl">
          <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
            Session Log
          </h1>
          <p className="text-sm text-ash sm:text-base">
            Track training consistency across the calendar, review completed workouts, and export to Apple Health or Google Health Connect.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <div>
            <div className="font-mono text-2xl font-semibold text-chalk tabular-nums">
              {stats.totalSessions}
            </div>
            <div className="text-xs text-ash">Completed</div>
          </div>
          <div className="h-8 w-px bg-iron" aria-hidden="true" />
          <div>
            <div className="font-mono text-2xl font-semibold text-chalk tabular-nums">
              {stats.totalMinutes}m
            </div>
            <div className="text-xs text-ash">Active time</div>
          </div>
          <div className="h-8 w-px bg-iron" aria-hidden="true" />
          <div>
            <div className="font-mono text-2xl font-semibold text-amber-crt tabular-nums">
              {stats.streakDays}d
            </div>
            <div className="text-xs text-ash">Current streak</div>
          </div>
        </div>
      </div>

      {/* GitHub-style Workout Activity Calendar */}
      <WorkoutCalendar
        sessions={sessions}
        selectedDateKey={selectedDateKey}
        onSelectDateKey={setSelectedDateKey}
      />

      {/* Filter input */}
      {sessions.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="relative flex-1 max-w-md">
            <span className="sr-only">Filter logged sessions</span>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ash"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by routine or note..."
              className="min-h-[44px] w-full rounded-sm border border-iron bg-well pl-10 pr-4 text-sm text-chalk placeholder:text-ash/70 hover:border-iron-bright focus:border-amber-crt"
            />
          </label>

          <div className="flex items-center gap-3 font-mono text-xs text-ash tabular-nums">
            {selectedDateKey && (
              <button
                type="button"
                onClick={() => setSelectedDateKey(null)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border border-amber-crt/50 bg-amber-crt/10 px-2.5 font-sans text-xs font-semibold text-amber-crt hover:bg-amber-crt/15 whitespace-nowrap cursor-pointer"
              >
                <span>Date: {selectedDateKey}</span>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <span>
              Showing {filtered.length} of {sessions.length}
            </span>
          </div>
        </div>
      )}

      {/* Session List */}
      {loading ? (
        <div className="deck-panel rounded-sm divide-y divide-iron animate-pulse" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="p-5 space-y-2">
              <div className="h-5 w-1/3 rounded-sm bg-elevated" />
              <div className="h-4 w-1/2 rounded-sm bg-elevated" />
            </div>
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <div className="deck-panel rounded-sm p-8 sm:p-10 space-y-4">
          <h2 className="font-display text-2xl font-bold text-chalk">
            No completed sessions yet
          </h2>
          <p className="text-sm text-ash max-w-lg">
            Start any workout from your routines library and finish it to log your elapsed time, completed sets, and training notes here. Your calendar will light up for every active day.
          </p>
          <button
            type="button"
            onClick={onGoToRoutines}
            className="inline-flex min-h-[44px] items-center justify-center rounded-sm bg-amber-crt px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright whitespace-nowrap cursor-pointer"
          >
            Go to Routines
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="deck-panel rounded-sm p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-chalk">
            {selectedDateKey
              ? `No sessions logged on ${selectedDateKey}`
              : `No sessions match “${query}”`}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedDateKey(null);
            }}
            className="min-h-[44px] rounded-sm border border-iron px-4 text-xs font-semibold text-chalk hover:border-iron-bright cursor-pointer"
          >
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="deck-panel rounded-sm divide-y divide-iron">
          {filtered.map((session) => {
            const isConfirming = confirmDeleteId === session.id;
            return (
              <div
                key={session.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="space-y-1 min-w-0">
                  <h2 className="font-display text-2xl font-bold text-chalk truncate">
                    {session.workoutTitle}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-ash tabular-nums">
                    <span>{formatDateShort(session.completedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTimeShort(session.completedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-crt">
                      {formatDurationShort(session.durationSeconds)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{session.exercisesCompleted} exercises</span>
                    <span aria-hidden="true">·</span>
                    <span>{session.setsCompleted} sets</span>
                  </div>
                  {session.notes && (
                    <p className="pt-1 text-sm text-chalk/80">{session.notes}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isConfirming ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] rounded-sm border border-iron bg-well px-3.5 text-xs font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteSession(session.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[44px] rounded-sm bg-rust px-3.5 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap cursor-pointer"
                      >
                        Remove
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          handleExportTcx(
                            [session],
                            `irondeck-${session.workoutTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`
                          )
                        }
                        title="Export this workout as .tcx for Health / Strava / RunGap"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-ash transition-colors hover:border-amber-crt hover:text-chalk whitespace-nowrap cursor-pointer"
                      >
                        <Activity className="h-3.5 w-3.5 text-amber-crt" aria-hidden="true" />
                        .TCX
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(session.id)}
                        aria-label={`Delete logged session for ${session.workoutTitle}`}
                        title="Delete session entry"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-rust hover:text-rust cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Apple Health & Google Health Connect Export Panel */}
      <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 max-w-xl">
            <div className="flex items-center gap-2">
              <HeartPulse className="h-5 w-5 text-amber-crt" aria-hidden="true" />
              <h2 className="font-display text-2xl font-bold text-chalk">
                Apple Health & Google Health Connect
              </h2>
            </div>
            <p className="text-sm text-ash">
              Export workouts as standard Training Center XML (<span className="font-mono text-chalk">.tcx</span>), Health CSV, or send your latest session straight into Apple Health via an iOS Shortcut — no Google Cloud Console project required.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => handleExportTcx(filtered)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 py-2 text-xs font-semibold text-accent-ink transition-colors hover:bg-amber-bright disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              Export .TCX ({filtered.length})
            </button>

            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => handleExportHealthCsv(filtered)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Export Health CSV
            </button>

            {latestAppleShortcut && (
              <a
                href={latestAppleShortcut.shortcutUrl}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-amber-crt hover:text-amber-crt whitespace-nowrap"
              >
                <Smartphone className="h-4 w-4 text-amber-crt" aria-hidden="true" />
                Apple Health Shortcut
              </a>
            )}
          </div>
        </div>

        {healthNotice && (
          <div
            role="status"
            className="rounded-sm border border-sage-ox/60 bg-sage-ox/10 px-4 py-2.5 text-xs font-semibold text-chalk"
          >
            {healthNotice}
          </div>
        )}

        <div className="border-t border-iron/70 pt-3">
          <button
            type="button"
            onClick={() => setShowHealthGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ash hover:text-chalk cursor-pointer"
          >
            {showHealthGuide ? (
              <ChevronUp className="h-4 w-4 text-amber-crt" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-amber-crt" aria-hidden="true" />
            )}
            How to sync with Apple Health & Google Health Connect (No Google Cloud project needed)
          </button>

          {showHealthGuide && (
            <div className="mt-3 grid grid-cols-1 gap-4 rounded-sm border border-iron bg-well p-4 text-xs text-ash md:grid-cols-2">
              <div className="space-y-1.5">
                <div className="font-semibold text-chalk">iPhone / Apple Health (Zero Cloud Setup)</div>
                <p className="leading-relaxed">
                  Apple HealthKit is iOS-native only (browsers cannot write to it directly). For 1-tap logging, create a 2-step Apple Shortcut named{' '}
                  <span className="font-mono text-chalk">Log IronDeck Workout</span>:
                </p>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Action 1: <span className="text-chalk">Get Dictionary from Input</span> (Shortcut Input)</li>
                  <li>Action 2: <span className="text-chalk">Log Workout</span> (Strength Training, Duration = <span className="font-mono">durationMinutes</span>, Calories = <span className="font-mono">caloriesKcal</span>)</li>
                </ol>
                <p className="leading-relaxed">
                  Or import any <span className="font-mono text-chalk">.tcx</span> file into <span className="text-chalk">RunGap</span> or <span className="text-chalk">HealthFit</span>.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-chalk">Android / Google Health Connect</div>
                <p className="leading-relaxed">
                  Google deprecated the old web Google Fit REST API in favor of on-device <span className="text-chalk">Android Health Connect</span> — so you do <strong className="text-chalk">not</strong> need a Google Cloud Console project.
                </p>
                <p className="leading-relaxed">
                  Import exported <span className="font-mono text-chalk">.tcx</span> files into <span className="text-chalk">Strava</span> or <span className="text-chalk">Health Sync</span> (both write straight to Google Health Connect). For fully native direct writes without an intermediary app, wrap IronDeck in a lightweight Capacitor Android build using the Health Connect plugin.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* On-Device Backup & Device Transfer Panel */}
      <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 max-w-xl">
            <h2 className="font-display text-2xl font-bold text-chalk">
              Data Backup & Export
            </h2>
            <p className="text-sm text-ash">
              Download a portable JSON backup of this profile’s routines, groups, schedules, and session logs, or import an existing IronDeck JSON file.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Export Backup
            </button>

            <div
              role="group"
              aria-label="Import mode"
              className="inline-flex rounded-sm border border-iron bg-well p-1"
            >
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`min-h-[34px] rounded-sm px-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  importMode === 'merge' ? 'bg-elevated text-chalk' : 'text-ash hover:text-chalk'
                }`}
              >
                Merge
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`min-h-[34px] rounded-sm px-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  importMode === 'replace' ? 'bg-elevated text-chalk' : 'text-ash hover:text-chalk'
                }`}
              >
                Replace
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-4 w-4 text-amber-crt" aria-hidden="true" />
              Import Backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="sr-only"
              aria-label="Choose JSON backup file"
            />
          </div>
        </div>

        {backupNotice && (
          <div
            role="status"
            className={`rounded-sm border px-4 py-2.5 text-xs font-semibold ${
              backupNotice.kind === 'error'
                ? 'border-rust bg-rust/10 text-chalk'
                : 'border-sage-ox/60 bg-sage-ox/10 text-chalk'
            }`}
          >
            {backupNotice.text}
          </div>
        )}
      </div>
    </section>
  );
}
