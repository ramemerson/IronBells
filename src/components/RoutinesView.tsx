import { useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  Play,
  Plus,
  Search,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  Profile,
  Workout,
  WorkoutGroup,
  WorkoutSession,
  computeSessionStats,
  estimateWorkoutSeconds,
  formatDurationShort,
} from '../domain/types';
import type { RoutinesViewMode } from '../hooks/useThemePreferences';

interface RoutinesViewProps {
  workouts: Workout[];
  groups: WorkoutGroup[];
  sessions: WorkoutSession[];
  profiles: Profile[];
  activeProfile: Profile;
  loading: boolean;
  viewMode: RoutinesViewMode;
  onChangeViewMode: (mode: RoutinesViewMode) => void;
  onSelectProfile: (profileId: string) => void;
  onCreateGroup: (name: string) => Promise<WorkoutGroup>;
  onDeleteGroup: (id: string) => Promise<void>;
  onStartWorkout: (workout: Workout) => void;
  onCreateNew: () => void;
  onEditWorkout: (workout: Workout) => void;
  onDuplicateWorkout: (workout: Workout) => Promise<void>;
  onDeleteWorkout: (id: string) => Promise<void>;
  onSeedStarters: () => Promise<void>;
}

type GroupFilter = 'all' | 'ungrouped' | string;

export function RoutinesView({
  workouts,
  groups,
  sessions,
  profiles,
  activeProfile,
  loading,
  viewMode,
  onChangeViewMode,
  onSelectProfile,
  onCreateGroup,
  onDeleteGroup,
  onStartWorkout,
  onCreateNew,
  onEditWorkout,
  onDuplicateWorkout,
  onDeleteWorkout,
  onSeedStarters,
}: RoutinesViewProps) {
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<GroupFilter>('all');
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const stats = useMemo(() => computeSessionStats(sessions), [sessions]);

  const groupNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) map.set(g.id, g.name);
    return map;
  }, [groups]);

  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let ungrouped = 0;
    for (const w of workouts) {
      if (w.groupId && groupNameById.has(w.groupId)) {
        counts.set(w.groupId, (counts.get(w.groupId) ?? 0) + 1);
      } else {
        ungrouped += 1;
      }
    }
    return { counts, ungrouped };
  }, [workouts, groupNameById]);

  const activeGroupFilter: GroupFilter =
    selectedGroup !== 'all' &&
    selectedGroup !== 'ungrouped' &&
    !groupNameById.has(selectedGroup)
      ? 'all'
      : selectedGroup;

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return workouts.filter((w) => {
      if (activeGroupFilter === 'ungrouped') {
        if (w.groupId && groupNameById.has(w.groupId)) return false;
      } else if (activeGroupFilter !== 'all') {
        if (w.groupId !== activeGroupFilter) return false;
      }

      if (!trimmed) return true;
      const gName = w.groupId ? groupNameById.get(w.groupId)?.toLowerCase() ?? '' : '';
      return (
        w.title.toLowerCase().includes(trimmed) ||
        w.description.toLowerCase().includes(trimmed) ||
        gName.includes(trimmed) ||
        w.exercises.some((ex) => ex.name.toLowerCase().includes(trimmed))
      );
    });
  }, [workouts, query, activeGroupFilter, groupNameById]);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedStarters();
    } finally {
      setSeeding(false);
    }
  };

  const handleDuplicate = async (workout: Workout) => {
    setBusyId(workout.id);
    try {
      await onDuplicateWorkout(workout);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await onDeleteWorkout(id);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateGroupSubmit = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    setGroupBusy(true);
    try {
      const created = await onCreateGroup(trimmed);
      setNewGroupName('');
      setAddingGroup(false);
      setSelectedGroup(created.id);
    } finally {
      setGroupBusy(false);
    }
  };

  const handleDeleteGroupConfirm = async (groupId: string) => {
    setGroupBusy(true);
    try {
      await onDeleteGroup(groupId);
      if (selectedGroup === groupId) setSelectedGroup('all');
      setConfirmDeleteGroupId(null);
    } finally {
      setGroupBusy(false);
    }
  };

  return (
    <section className="space-y-8">
      {/* Page intro & compact unboxed stats row */}
      <div className="flex flex-col gap-6 border-b border-iron pb-6 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
              Workout Routines
            </h1>
            {profiles.length > 1 && (
              <label className="inline-flex items-center gap-2 rounded-sm border border-iron bg-well px-2.5 py-1">
                <User className="h-3.5 w-3.5 text-amber-crt shrink-0" aria-hidden="true" />
                <span className="sr-only">Active local profile</span>
                <select
                  value={activeProfile.id}
                  onChange={(e) => onSelectProfile(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-chalk focus:outline-none cursor-pointer"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id} className="bg-surface text-chalk">
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="text-sm text-ash sm:text-base">
            Build standard sets, repeating circuit rounds, timed intervals, and hands-free auto-flow workouts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-left">
          <div>
            <div className="font-mono text-2xl font-semibold text-chalk tabular-nums">
              {workouts.length}
            </div>
            <div className="text-xs text-ash">Saved routines</div>
          </div>
          <div className="h-8 w-px bg-iron" aria-hidden="true" />
          <div>
            <div className="font-mono text-2xl font-semibold text-chalk tabular-nums">
              {stats.totalSessions}
            </div>
            <div className="text-xs text-ash">Sessions logged</div>
          </div>
          <div className="h-8 w-px bg-iron" aria-hidden="true" />
          <div>
            <div className="font-mono text-2xl font-semibold text-amber-crt tabular-nums">
              {stats.streakDays}d
            </div>
            <div className="text-xs text-ash">Active streak</div>
          </div>
        </div>
      </div>

      {/* Workout Groups filter & inline creator */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedGroup('all')}
            aria-pressed={activeGroupFilter === 'all'}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeGroupFilter === 'all'
                ? 'border-amber-crt bg-amber-crt text-accent-ink'
                : 'border-iron bg-well text-ash hover:border-iron-bright hover:text-chalk'
            }`}
          >
            All ({workouts.length})
          </button>

          {groups.map((group) => {
            const count = groupCounts.counts.get(group.id) ?? 0;
            const isSelected = activeGroupFilter === group.id;
            return (
              <div key={group.id} className="inline-flex items-stretch">
                <button
                  type="button"
                  onClick={() => setSelectedGroup(group.id)}
                  aria-pressed={isSelected}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-l-sm border px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isSelected
                      ? 'border-amber-crt bg-amber-crt text-accent-ink'
                      : 'border-iron bg-well text-ash hover:border-iron-bright hover:text-chalk'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{group.name}</span>
                  <span className="font-mono opacity-80">({count})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteGroupId(group.id)}
                  aria-label={`Delete group ${group.name}`}
                  title={`Delete group ${group.name}`}
                  className={`inline-flex min-h-[38px] items-center justify-center rounded-r-sm border border-l-0 px-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-amber-crt bg-amber-crt/90 text-accent-ink hover:bg-rust hover:border-rust hover:text-white'
                      : 'border-iron bg-well text-ash hover:border-rust hover:text-rust'
                  }`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}

          {groups.length > 0 && groupCounts.ungrouped > 0 && (
            <button
              type="button"
              onClick={() => setSelectedGroup('ungrouped')}
              aria-pressed={activeGroupFilter === 'ungrouped'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGroupFilter === 'ungrouped'
                  ? 'border-amber-crt bg-amber-crt text-accent-ink'
                  : 'border-iron bg-well text-ash hover:border-iron-bright hover:text-chalk'
              }`}
            >
              Ungrouped ({groupCounts.ungrouped})
            </button>
          )}

          {addingGroup ? (
            <div className="inline-flex items-center gap-1.5">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCreateGroupSubmit();
                  } else if (e.key === 'Escape') {
                    setAddingGroup(false);
                    setNewGroupName('');
                  }
                }}
                maxLength={60}
                placeholder="Group name..."
                autoFocus
                className="min-h-[38px] w-44 rounded-sm border border-amber-crt bg-well px-3 text-xs text-chalk placeholder:text-ash/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={groupBusy || !newGroupName.trim()}
                onClick={() => void handleCreateGroupSubmit()}
                className="min-h-[38px] rounded-sm bg-amber-crt px-3 text-xs font-semibold text-accent-ink hover:bg-amber-bright disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingGroup(false);
                  setNewGroupName('');
                }}
                className="min-h-[38px] rounded-sm border border-iron bg-well px-2.5 text-xs font-semibold text-ash hover:text-chalk cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingGroup(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border border-dashed border-iron bg-surface px-3 text-xs font-semibold text-ash transition-colors hover:border-amber-crt hover:text-chalk whitespace-nowrap cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5 text-amber-crt" aria-hidden="true" />
              New Group
            </button>
          )}
        </div>

        {confirmDeleteGroupId && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-rust bg-rust/10 px-4 py-2.5">
            <span className="text-xs font-semibold text-chalk">
              Delete group “{groupNameById.get(confirmDeleteGroupId)}”? Routines inside stay saved as Ungrouped.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteGroupId(null)}
                className="min-h-[36px] rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-chalk hover:border-iron-bright cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={groupBusy}
                onClick={() => void handleDeleteGroupConfirm(confirmDeleteGroupId)}
                className="min-h-[36px] rounded-sm bg-rust px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                Delete Group
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Search toolbar + Grid/List view toggle when routines exist */}
      {workouts.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="relative flex-1 max-w-md">
            <span className="sr-only">Search routines or exercises</span>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ash"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter routines or exercises..."
              className="min-h-[44px] w-full rounded-sm border border-iron bg-well pl-10 pr-4 text-sm text-chalk placeholder:text-ash/70 transition-colors hover:border-iron-bright focus:border-amber-crt"
            />
          </label>

          <div className="flex items-center justify-between gap-4 sm:justify-end">
            <div className="text-xs text-ash font-mono tabular-nums whitespace-nowrap">
              Showing {filtered.length} of {workouts.length}{' '}
              {workouts.length === 1 ? 'routine' : 'routines'}
            </div>

            <div
              role="group"
              aria-label="Routines view layout"
              className="inline-flex rounded-sm border border-iron bg-well p-1 shrink-0"
            >
              <button
                type="button"
                onClick={() => onChangeViewMode('grid')}
                aria-pressed={viewMode === 'grid'}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-amber-crt text-accent-ink'
                    : 'text-ash hover:text-chalk'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                Grid
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode('list')}
                aria-pressed={viewMode === 'list'}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-amber-crt text-accent-ink'
                    : 'text-ash hover:text-chalk'
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                List
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[0, 1].map((n) => (
            <div
              key={n}
              className="deck-panel rounded-sm p-6 space-y-5 animate-pulse"
              aria-hidden="true"
            >
              <div className="h-7 w-2/3 rounded-sm bg-elevated" />
              <div className="h-4 w-1/2 rounded-sm bg-elevated" />
              <div className="space-y-2.5 border-t border-iron pt-4">
                <div className="h-4 w-full rounded-sm bg-elevated" />
                <div className="h-4 w-5/6 rounded-sm bg-elevated" />
                <div className="h-4 w-4/6 rounded-sm bg-elevated" />
              </div>
              <div className="h-11 w-full rounded-sm bg-elevated" />
            </div>
          ))}
        </div>
      ) : workouts.length === 0 ? (
        /* Empty state with direct creation & starter seed actions */
        <div className="deck-panel rounded-sm p-8 sm:p-12">
          <div className="max-w-xl space-y-4">
            <h2 className="font-display text-3xl font-bold text-chalk">
              No routines saved yet
            </h2>
            <p className="text-sm leading-relaxed text-ash sm:text-base">
              Create your first custom workout from scratch, generate one from a pasted description in the Import tab, or load two starter routines to try the live runner right away.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Routine
              </button>
              <button
                type="button"
                onClick={handleSeed}
                disabled={seeding}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-iron bg-well px-5 py-2.5 text-sm font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {seeding ? 'Loading Starters...' : 'Load Starter Routines'}
              </button>
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="deck-panel rounded-sm p-8 text-center space-y-3">
          <p className="text-base font-semibold text-chalk">
            {query.trim()
              ? `No routines match “${query}”`
              : 'No routines assigned to this group yet'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {query.trim() && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="inline-flex min-h-[44px] items-center justify-center rounded-sm border border-iron px-4 py-2 text-sm font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
              >
                Clear Search
              </button>
            )}
            {activeGroupFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedGroup('all')}
                className="inline-flex min-h-[44px] items-center justify-center rounded-sm border border-iron px-4 py-2 text-sm font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
              >
                Show All Groups
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'list' ? (
        /* Compact List View */
        <div className="deck-panel rounded-sm divide-y divide-iron">
          {filtered.map((workout) => {
            const estSeconds = estimateWorkoutSeconds(workout);
            const isCircuit = workout.structure === 'circuit';
            const workExercises = workout.exercises.filter((e) => e.mode !== 'break');
            const breakSteps = workout.exercises.filter((e) => e.mode === 'break').length;
            const groupLabel = workout.groupId ? groupNameById.get(workout.groupId) : null;
            const isConfirmingDelete = confirmDeleteId === workout.id;
            const isBusy = busyId === workout.id;

            const exercisePreview = workout.exercises
              .slice(0, 5)
              .map((ex) => ex.name)
              .join(' · ');

            return (
              <article
                key={workout.id}
                className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between transition-colors hover:bg-elevated/40"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="font-display text-2xl font-bold tracking-tight text-chalk leading-tight">
                      {workout.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono text-ash tabular-nums">
                      {groupLabel && (
                        <>
                          <span className="font-semibold text-chalk">{groupLabel}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {workout.autoAdvance && (
                        <>
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-crt">
                            <Zap className="h-3 w-3" aria-hidden="true" />
                            Auto-Flow
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {isCircuit ? (
                        <>
                          <span className="font-semibold text-amber-crt">
                            Circuit · {workout.roundsCount}{' '}
                            {workout.roundsCount === 1 ? 'round' : 'rounds'}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      ) : null}
                      <span>
                        {workExercises.length}{' '}
                        {workExercises.length === 1 ? 'exercise' : 'exercises'}
                      </span>
                      {breakSteps > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sage-ox">
                            {breakSteps} {breakSteps === 1 ? 'break' : 'breaks'}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>~{formatDurationShort(estSeconds)}</span>
                    </div>
                  </div>

                  {exercisePreview && (
                    <p className="truncate text-xs text-ash">
                      {exercisePreview}
                      {workout.exercises.length > 5
                        ? ` · +${workout.exercises.length - 5} more`
                        : ''}
                    </p>
                  )}
                </div>

                {/* Row actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-rust mr-1">Remove?</span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] rounded-sm border border-iron bg-well px-3.5 py-2 text-xs font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(workout.id)}
                        disabled={isBusy}
                        className="min-h-[44px] rounded-sm bg-rust px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartWorkout(workout)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                        Start
                      </button>

                      <button
                        type="button"
                        onClick={() => onEditWorkout(workout)}
                        aria-label={`Edit ${workout.title}`}
                        title="Edit routine"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicate(workout)}
                        disabled={isBusy}
                        aria-label={`Duplicate ${workout.title}`}
                        title="Duplicate routine"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk disabled:opacity-50 cursor-pointer"
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(workout.id)}
                        aria-label={`Delete ${workout.title}`}
                        title="Delete routine"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-rust hover:text-rust cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Routines Grid */
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filtered.map((workout) => {
            const estSeconds = estimateWorkoutSeconds(workout);
            const isCircuit = workout.structure === 'circuit';
            const workExercises = workout.exercises.filter((e) => e.mode !== 'break');
            const setsExercises = workout.exercises.filter((e) => e.mode === 'sets').length;
            const timerExercises = workout.exercises.filter((e) => e.mode === 'timer').length;
            const breakSteps = workout.exercises.filter((e) => e.mode === 'break').length;
            const groupLabel = workout.groupId ? groupNameById.get(workout.groupId) : null;
            const isConfirmingDelete = confirmDeleteId === workout.id;
            const isBusy = busyId === workout.id;

            return (
              <article
                key={workout.id}
                className="deck-panel flex flex-col justify-between rounded-sm p-5 sm:p-6 transition-colors hover:border-iron-bright"
              >
                <div className="space-y-4">
                  {/* Title & unboxed typographic metadata */}
                  <div className="space-y-1.5">
                    <h2 className="font-display text-2xl font-bold tracking-tight text-chalk sm:text-[1.75rem] leading-tight">
                      {workout.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ash font-mono tabular-nums">
                      {groupLabel && (
                        <>
                          <span className="font-semibold text-chalk">{groupLabel}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {workout.autoAdvance && (
                        <>
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-crt">
                            <Zap className="h-3 w-3" aria-hidden="true" />
                            Auto-Flow
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {isCircuit ? (
                        <>
                          <span className="font-semibold text-amber-crt">
                            Circuit · {workout.roundsCount}{' '}
                            {workout.roundsCount === 1 ? 'round' : 'rounds'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {workExercises.length}{' '}
                            {workExercises.length === 1 ? 'exercise' : 'exercises'}
                          </span>
                          {workout.roundRestSeconds > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatDurationShort(workout.roundRestSeconds)} round break</span>
                            </>
                          )}
                          {breakSteps > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-sage-ox">
                                {breakSteps} {breakSteps === 1 ? 'break' : 'breaks'}
                              </span>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <span>
                            {workExercises.length}{' '}
                            {workExercises.length === 1 ? 'exercise' : 'exercises'}
                          </span>
                          {setsExercises > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{setsExercises} sets</span>
                            </>
                          )}
                          {timerExercises > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {timerExercises} {timerExercises === 1 ? 'timer' : 'timers'}
                              </span>
                            </>
                          )}
                          {breakSteps > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-sage-ox">
                                {breakSteps} {breakSteps === 1 ? 'break' : 'breaks'}
                              </span>
                            </>
                          )}
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>~{formatDurationShort(estSeconds)}</span>
                    </div>
                    {workout.description && (
                      <p className="pt-1 text-sm text-ash line-clamp-2">{workout.description}</p>
                    )}
                  </div>

                  {/* Clean hairline-separated exercise preview */}
                  <ul className="divide-y divide-iron/70 border-t border-iron pt-1">
                    {workout.exercises.slice(0, 4).map((ex, idx) => (
                      <li
                        key={ex.id}
                        className="flex items-baseline justify-between gap-4 py-2 text-sm"
                      >
                        <span
                          className={`truncate ${
                            ex.mode === 'break' ? 'text-sage-ox' : 'text-chalk/90'
                          }`}
                        >
                          <span className="mr-2 font-mono text-xs text-ash tabular-nums">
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
                      </li>
                    ))}
                    {workout.exercises.length > 4 && (
                      <li className="py-2 text-xs text-ash font-mono">
                        +{workout.exercises.length - 4} more{' '}
                        {workout.exercises.length - 4 === 1 ? 'step' : 'steps'}
                      </li>
                    )}
                  </ul>
                </div>

                {/* Primary & secondary action footer */}
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-iron pt-4">
                  {isConfirmingDelete ? (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-rust">
                        Remove this routine?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[44px] rounded-sm border border-iron px-3.5 py-2 text-xs font-semibold text-chalk hover:border-iron-bright whitespace-nowrap cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(workout.id)}
                          disabled={isBusy}
                          className="min-h-[44px] rounded-sm bg-rust px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartWorkout(workout)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                        Start Workout
                      </button>

                      <button
                        type="button"
                        onClick={() => onEditWorkout(workout)}
                        aria-label={`Edit ${workout.title}`}
                        title="Edit routine"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm border border-iron bg-well px-3 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicate(workout)}
                        disabled={isBusy}
                        aria-label={`Duplicate ${workout.title}`}
                        title="Duplicate routine"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-iron-bright hover:text-chalk disabled:opacity-50 cursor-pointer"
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(workout.id)}
                        aria-label={`Delete ${workout.title}`}
                        title="Delete routine"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-iron bg-well text-ash transition-colors hover:border-rust hover:text-rust cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
