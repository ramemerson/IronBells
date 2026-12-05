import { useEffect, useState } from 'react';
import { ClipboardList, Dumbbell, Plus, X } from 'lucide-react';
import { Workout } from './domain/types';
import { useWorkoutStore } from './hooks/useWorkoutStore';
import { RoutinesView } from './components/RoutinesView';
import { RoutineBuilder } from './components/RoutineBuilder';
import { LiveRunner } from './components/LiveRunner';
import { HistoryView } from './components/HistoryView';

type AppView = 'routines' | 'builder' | 'runner' | 'history';

export default function App() {
  const store = useWorkoutStore();
  const [view, setView] = useState<AppView>('routines');
  const [editingWorkout, setEditingWorkout] = useState<Workout | null>(null);
  const [activeWorkout, setActiveWorkout] = useState<Workout | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  const openNewBuilder = () => {
    setEditingWorkout(null);
    setView('builder');
  };

  const openEditBuilder = (workout: Workout) => {
    setEditingWorkout(workout);
    setView('builder');
  };

  const startWorkout = (workout: Workout) => {
    setActiveWorkout(workout);
    setView('runner');
  };

  const handleSaveWorkout = async (workout: Workout) => {
    const isEdit = editingWorkout !== null;
    await store.saveWorkout(workout);
    setEditingWorkout(null);
    setView('routines');
    setToast(isEdit ? `Updated "${workout.title}".` : `Saved "${workout.title}" to this device.`);
  };

  const handleDuplicateWorkout = async (workout: Workout) => {
    const copy = await store.duplicateWorkout(workout);
    setToast(`Duplicated "${copy.title}".`);
  };

  const handleDeleteWorkout = async (id: string) => {
    await store.deleteWorkout(id);
    setToast('Routine removed.');
  };

  const handleSeedStarters = async () => {
    await store.seedStarterWorkouts();
    setToast('Starter routines added to this device.');
  };

  const handleCompleteSession = async (summary: {
    workoutId: string;
    workoutTitle: string;
    durationSeconds: number;
    exercisesCompleted: number;
    setsCompleted: number;
    notes: string;
  }) => {
    await store.logSession(summary);
    setActiveWorkout(null);
    setView('history');
    setToast(`Logged "${summary.workoutTitle}".`);
  };

  const isRunningWorkout = view === 'runner' && activeWorkout !== null;

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-chalk">
      {/* Top Bar: strict 3-zone contract on desktop, compact bar on mobile */}
      {!isRunningWorkout && (
        <header className="sticky top-0 z-30 border-b border-iron bg-canvas/95 backdrop-blur-sm">
          <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6 lg:px-8">
            {/* Zone 1: Single-element brand wordmark */}
            <button
              type="button"
              onClick={() => setView('routines')}
              className="font-display text-2xl font-bold tracking-wide text-chalk transition-colors hover:text-amber-crt whitespace-nowrap shrink-0 cursor-pointer"
            >
              IronDeck
            </button>

            {/* Zone 2: Clean single-line text nav links (desktop) */}
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-8 text-sm font-semibold"
            >
              <button
                type="button"
                onClick={() => setView('routines')}
                aria-current={view === 'routines' ? 'page' : undefined}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'routines' || view === 'builder'
                    ? 'text-chalk border-b-2 border-amber-crt'
                    : 'text-ash hover:text-chalk'
                }`}
              >
                Routines
              </button>
              <button
                type="button"
                onClick={() => setView('history')}
                aria-current={view === 'history' ? 'page' : undefined}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'history'
                    ? 'text-chalk border-b-2 border-amber-crt'
                    : 'text-ash hover:text-chalk'
                }`}
              >
                History
              </button>
            </nav>

            {/* Zone 3: Single primary action */}
            <div className="shrink-0">
              <button
                type="button"
                onClick={openNewBuilder}
                className="inline-flex min-h-[38px] sm:min-h-[42px] items-center justify-center gap-1.5 rounded-sm bg-amber-crt px-3.5 sm:px-4 text-xs sm:text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Routine
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Main Content Container */}
      <main
        className={`mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 lg:px-8 ${
          isRunningWorkout ? 'py-5 sm:py-8' : 'py-6 sm:py-10 pb-24 md:pb-12'
        }`}
      >
        {/* Localized storage error banner */}
        {store.error && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-4 rounded-sm border border-rust bg-rust/10 px-4 py-3 text-sm text-chalk"
          >
            <span>{store.error}</span>
            <button
              type="button"
              onClick={store.clearError}
              aria-label="Dismiss error"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center text-ash hover:text-chalk cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Confirmation toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 flex items-center justify-between gap-4 rounded-sm border border-sage-ox/60 bg-sage-ox/10 px-4 py-3 text-sm font-semibold text-chalk"
          >
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center text-ash hover:text-chalk cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {view === 'routines' && (
          <RoutinesView
            workouts={store.workouts}
            sessions={store.sessions}
            loading={store.loading}
            onStartWorkout={startWorkout}
            onCreateNew={openNewBuilder}
            onEditWorkout={openEditBuilder}
            onDuplicateWorkout={handleDuplicateWorkout}
            onDeleteWorkout={handleDeleteWorkout}
            onSeedStarters={handleSeedStarters}
          />
        )}

        {view === 'builder' && (
          <RoutineBuilder
            initialWorkout={editingWorkout}
            onSave={handleSaveWorkout}
            onCancel={() => {
              setEditingWorkout(null);
              setView('routines');
            }}
          />
        )}

        {isRunningWorkout && activeWorkout && (
          <LiveRunner
            workout={activeWorkout}
            onCompleteSession={handleCompleteSession}
            onExit={() => {
              setActiveWorkout(null);
              setView('routines');
            }}
          />
        )}

        {view === 'history' && (
          <HistoryView
            sessions={store.sessions}
            loading={store.loading}
            onDeleteSession={store.deleteSession}
            onExportBackup={store.exportBackup}
            onImportBackup={store.importBackupJson}
            onGoToRoutines={() => setView('routines')}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (hidden during active workout runner, keeps aggregate sticky <= 15%) */}
      {!isRunningWorkout && (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-30 border-t border-iron bg-canvas/95 backdrop-blur-sm pb-safe md:hidden"
        >
          <div className="grid h-14 grid-cols-3 items-center">
            <button
              type="button"
              onClick={() => setView('routines')}
              aria-current={view === 'routines' ? 'page' : undefined}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                view === 'routines' ? 'text-amber-crt' : 'text-ash hover:text-chalk'
              }`}
            >
              <Dumbbell className="h-5 w-5" aria-hidden="true" />
              <span>Routines</span>
            </button>

            <button
              type="button"
              onClick={openNewBuilder}
              aria-current={view === 'builder' ? 'page' : undefined}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                view === 'builder' ? 'text-amber-crt' : 'text-ash hover:text-chalk'
              }`}
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
              <span>New</span>
            </button>

            <button
              type="button"
              onClick={() => setView('history')}
              aria-current={view === 'history' ? 'page' : undefined}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                view === 'history' ? 'text-amber-crt' : 'text-ash hover:text-chalk'
              }`}
            >
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
              <span>History</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
