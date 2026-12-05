import { useState } from 'react';
import { LogIn, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { signInWithGoogle, authError, clearAuthError } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-chalk">
      <header className="border-b border-iron">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <span className="font-display text-2xl font-bold tracking-wide text-chalk whitespace-nowrap">
            IronDeck
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid w-full grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
          {/* Left column: clear product introduction */}
          <div className="space-y-6 lg:col-span-7">
            <h1 className="font-display text-5xl font-bold tracking-tight text-chalk sm:text-6xl leading-[1.02]">
              Train hard. Log clean. Sync everywhere.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-ash sm:text-lg">
              Build custom routines mixing rep-based sets and timed intervals, generate workouts straight from a pasted description or training notes, and keep your session history tied to your profile across mobile and desktop.
            </p>

            <div className="grid grid-cols-1 gap-6 border-t border-iron pt-6 sm:grid-cols-3">
              <div className="space-y-1">
                <div className="font-display text-xl font-bold text-chalk">Sets & Timers</div>
                <p className="text-xs leading-relaxed text-ash">
                  Live countdown gauges, audio cues, automatic rest timers, and one-tap set check-offs.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-display text-xl font-bold text-chalk">Text Import</div>
                <p className="text-xs leading-relaxed text-ash">
                  Paste any workout description or notes to parse structured sets and timers automatically.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-display text-xl font-bold text-chalk">Profile Sync</div>
                <p className="text-xs leading-relaxed text-ash">
                  Routines and completed workouts stay saved to your account across phone and desktop.
                </p>
              </div>
            </div>
          </div>

          {/* Right column: focused Sign-In Console */}
          <div className="lg:col-span-5">
            <div className="deck-panel rounded-sm p-6 sm:p-8 space-y-6">
              <div className="space-y-2 border-b border-iron pb-5">
                <h2 className="font-display text-3xl font-bold text-chalk">Sign In to IronDeck</h2>
                <p className="text-sm text-ash">
                  Use your Google account to access your saved routines, video imports, and personal training log.
                </p>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-3 rounded-sm border border-rust bg-rust/10 px-4 py-3 text-xs font-semibold text-chalk"
                >
                  <span>{authError}</span>
                  <button
                    type="button"
                    onClick={clearAuthError}
                    aria-label="Dismiss sign-in error"
                    className="shrink-0 text-ash hover:text-chalk cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-sm bg-amber-crt px-5 py-3 text-sm font-semibold text-canvas transition-colors hover:bg-amber-bright active:scale-[0.98] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}
              </button>

              <p className="text-xs text-ash leading-relaxed">
                Your workouts and completed sessions are stored privately under your profile and never shared publicly.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
