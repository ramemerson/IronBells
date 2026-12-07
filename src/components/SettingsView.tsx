import { FormEvent, useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  LayoutGrid,
  List,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Users,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  RoutinesViewMode,
  ThemeMode,
  getReadableInkColor,
  normalizeHex,
} from '../hooks/useThemePreferences';
import type { Profile } from '../domain/types';

interface SettingsViewProps {
  themeMode: ThemeMode;
  accentColor: string;
  routinesView: RoutinesViewMode;
  profiles: Profile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onCreateProfile: (name: string, avatarColor: string) => Promise<Profile>;
  onUpdateProfile: (id: string, name: string, avatarColor: string) => Promise<Profile>;
  onDeleteProfile: (id: string) => Promise<void>;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeAccentColor: (hex: string) => void;
  onChangeRoutinesView: (mode: RoutinesViewMode) => void;
  onResetDefaults: () => void;
}

const PROFILE_COLORS = [
  '#E89D24',
  '#38BDF8',
  '#22C55E',
  '#F97316',
  '#A855F7',
  '#EF4444',
] as const;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function SettingsView({
  themeMode,
  accentColor,
  routinesView,
  profiles,
  activeProfileId,
  onSelectProfile,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onChangeThemeMode,
  onChangeAccentColor,
  onChangeRoutinesView,
  onResetDefaults,
}: SettingsViewProps) {
  const [hexInput, setHexInput] = useState(accentColor);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileColor, setNewProfileColor] = useState<string>(PROFILE_COLORS[1]);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingColor, setEditingColor] = useState<string>(PROFILE_COLORS[0]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    setHexInput(accentColor);
  }, [accentColor]);

  const handleHexInputChange = (raw: string) => {
    setHexInput(raw);
    const candidate = raw.startsWith('#') ? raw : `#${raw}`;
    if (/^#[0-9a-fA-F]{6}$/.test(candidate)) {
      onChangeAccentColor(normalizeHex(candidate));
    }
  };

  const handleAddProfile = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newProfileName.trim();
    if (!trimmed) return;
    setProfileBusy(true);
    setProfileError(null);
    try {
      await onCreateProfile(trimmed, newProfileColor);
      setNewProfileName('');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not create profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleSaveRename = async (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setProfileBusy(true);
    setProfileError(null);
    try {
      await onUpdateProfile(id, trimmed, editingColor);
      setEditingProfileId(null);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleDeleteConfirm = async (id: string) => {
    setProfileBusy(true);
    setProfileError(null);
    try {
      await onDeleteProfile(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not delete profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  return (
    <section className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-iron pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
            Settings
          </h1>
          <p className="text-sm text-ash sm:text-base">
            Manage local user profiles stored in your database, switch light/dark mode, and customize button highlight colors.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex min-h-[44px] self-start items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Display Defaults
        </button>
      </div>

      {/* Section 1: Local User Profiles (DB-only, no login) */}
      <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-amber-crt" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold text-chalk">Local User Profiles</h2>
          </div>
          <p className="text-sm text-ash">
            Each profile keeps its own routines, workout groups, weekly/monthly schedules, and session history in your local database—no login server or passwords required.
          </p>
        </div>

        {profileError && (
          <div
            role="alert"
            className="rounded-sm border border-rust bg-rust/10 px-4 py-2.5 text-xs font-semibold text-chalk"
          >
            {profileError}
          </div>
        )}

        <div className="divide-y divide-iron rounded-sm border border-iron bg-well">
          {profiles.map((profile) => {
            const isActive = profile.id === activeProfileId;
            const isEditing = editingProfileId === profile.id;
            const isConfirmingDelete = confirmDeleteId === profile.id;
            const badgeInk = getReadableInkColor(profile.avatarColor);

            return (
              <div
                key={profile.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                {isEditing ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2.5">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      maxLength={60}
                      className="min-h-[40px] flex-1 min-w-[160px] rounded-sm border border-amber-crt bg-surface px-3 text-sm text-chalk focus:outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      {PROFILE_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setEditingColor(hex)}
                          aria-label={`Select color ${hex}`}
                          className={`h-7 w-7 rounded-sm border transition-transform cursor-pointer ${
                            editingColor === hex ? 'scale-110 border-chalk' : 'border-iron'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={profileBusy || !editingName.trim()}
                        onClick={() => void handleSaveRename(profile.id)}
                        className="min-h-[40px] rounded-sm bg-amber-crt px-3.5 text-xs font-semibold text-accent-ink hover:bg-amber-bright disabled:opacity-40 cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProfileId(null)}
                        className="min-h-[40px] rounded-sm border border-iron bg-surface px-3 text-xs font-semibold text-ash hover:text-chalk cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm font-mono text-xs font-bold"
                        style={{ backgroundColor: profile.avatarColor, color: badgeInk }}
                      >
                        {getInitials(profile.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-chalk">
                            {profile.name}
                          </span>
                          {isActive && (
                            <span className="font-mono text-xs font-semibold text-amber-crt">
                              · Active
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-ash">
                          Local profile ID: {profile.id.slice(0, 12)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isConfirmingDelete ? (
                        <>
                          <span className="text-xs font-semibold text-rust">
                            Delete profile & its data?
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] rounded-sm border border-iron bg-surface px-3 text-xs font-semibold text-chalk cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={profileBusy}
                            onClick={() => void handleDeleteConfirm(profile.id)}
                            className="min-h-[40px] rounded-sm bg-rust px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                        </>
                      ) : (
                        <>
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => onSelectProfile(profile.id)}
                              className="min-h-[40px] rounded-sm bg-amber-crt px-3.5 text-xs font-semibold text-accent-ink hover:bg-amber-bright whitespace-nowrap cursor-pointer"
                            >
                              Switch
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProfileId(profile.id);
                              setEditingName(profile.name);
                              setEditingColor(profile.avatarColor);
                            }}
                            aria-label={`Edit profile ${profile.name}`}
                            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-sm border border-iron bg-surface text-ash hover:border-iron-bright hover:text-chalk cursor-pointer"
                          >
                            <Edit3 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          {profiles.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(profile.id)}
                              aria-label={`Delete profile ${profile.name}`}
                              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-sm border border-iron bg-surface text-ash hover:border-rust hover:text-rust cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Add New Local Profile Form */}
        <form
          onSubmit={handleAddProfile}
          className="flex flex-col gap-3 border-t border-iron/70 pt-4 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            maxLength={60}
            placeholder="Add new local user (e.g., Alex, Partner, Guest)..."
            className="min-h-[44px] flex-1 rounded-sm border border-iron bg-well px-3.5 text-sm text-chalk placeholder:text-ash/60 focus:border-amber-crt"
          />

          <div className="flex items-center gap-1.5">
            {PROFILE_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setNewProfileColor(hex)}
                aria-label={`Choose avatar color ${hex}`}
                className={`h-8 w-8 rounded-sm border transition-transform cursor-pointer ${
                  newProfileColor === hex ? 'scale-110 border-chalk' : 'border-iron'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={profileBusy || !newProfileName.trim()}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm bg-amber-crt px-4 text-xs font-semibold text-accent-ink hover:bg-amber-bright disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Profile
          </button>
        </form>
      </div>

      {/* Section 2: Appearance Mode (Light / Dark) */}
      <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold text-chalk">Appearance</h2>
          <p className="text-sm text-ash">
            Switch between pure black dark mode and high-contrast light mode.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onChangeThemeMode('dark')}
            aria-pressed={themeMode === 'dark'}
            className={`flex min-h-[84px] items-start justify-between gap-4 rounded-sm border p-4 text-left transition-colors cursor-pointer ${
              themeMode === 'dark'
                ? 'border-amber-crt bg-elevated/70'
                : 'border-iron bg-well hover:border-iron-bright'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-[#242726] bg-[#000000] text-[#F0ECE4]">
                <Moon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-chalk">Dark Mode</div>
                <p className="text-xs text-ash">
                  Pure black background with low-glare panels for gym and night sessions.
                </p>
              </div>
            </div>
            {themeMode === 'dark' && (
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-amber-crt text-accent-ink">
                <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeThemeMode('light')}
            aria-pressed={themeMode === 'light'}
            className={`flex min-h-[84px] items-start justify-between gap-4 rounded-sm border p-4 text-left transition-colors cursor-pointer ${
              themeMode === 'light'
                ? 'border-amber-crt bg-elevated/70'
                : 'border-iron bg-well hover:border-iron-bright'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-[#D4D4CE] bg-[#F5F5F3] text-[#111211]">
                <Sun className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-chalk">Light Mode</div>
                <p className="text-xs text-ash">
                  Crisp light canvas with deep ink typography for bright daylight readability.
                </p>
              </div>
            </div>
            {themeMode === 'light' && (
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-amber-crt text-accent-ink">
                <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Section 3: Button Highlight Color */}
      <div className="deck-panel rounded-sm p-5 sm:p-6 space-y-6">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold text-chalk">Button Highlight Color</h2>
          <p className="text-sm text-ash">
            Choose a preset highlight or pick any custom color for primary buttons, active tabs, timer arcs, and calendar activity dots.
          </p>
        </div>

        {/* Preset color swatches */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {ACCENT_PRESETS.map((preset) => {
            const isActive = accentColor.toUpperCase() === preset.hex.toUpperCase();
            const swatchInk = getReadableInkColor(preset.hex);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChangeAccentColor(preset.hex)}
                aria-pressed={isActive}
                className={`flex min-h-[60px] items-center gap-3 rounded-sm border p-3 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'border-amber-crt bg-elevated/80'
                    : 'border-iron bg-well hover:border-iron-bright'
                }`}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-black/20"
                  style={{ backgroundColor: preset.hex, color: swatchInk }}
                >
                  {isActive && <Check className="h-4 w-4 stroke-[2.75]" aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-chalk">{preset.name}</div>
                  <div className="font-mono text-[11px] text-ash tabular-nums">{preset.hex}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom hex color picker + Live button preview */}
        <div className="grid grid-cols-1 gap-5 border-t border-iron/70 pt-5 lg:grid-cols-12 lg:items-center">
          <div className="flex flex-wrap items-center gap-3 lg:col-span-6">
            <label className="inline-flex min-h-[44px] items-center gap-2.5 rounded-sm border border-iron bg-well px-3 py-1.5 cursor-pointer hover:border-iron-bright">
              <input
                type="color"
                value={accentColor}
                onChange={(e) => onChangeAccentColor(e.target.value)}
                aria-label="Pick custom highlight color"
                className="h-7 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
              <span className="text-xs font-semibold text-chalk whitespace-nowrap">
                Custom Color
              </span>
            </label>

            <label className="flex items-center gap-2">
              <span className="sr-only">Custom highlight hex code</span>
              <input
                type="text"
                value={hexInput}
                onChange={(e) => handleHexInputChange(e.target.value)}
                onBlur={() => setHexInput(accentColor)}
                maxLength={7}
                placeholder="#E59B2C"
                className="min-h-[44px] w-28 rounded-sm border border-iron bg-well px-3 font-mono text-sm text-chalk uppercase focus:border-amber-crt"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:col-span-6 lg:justify-end">
            <span className="text-xs font-mono text-ash">Preview:</span>
            <button
              type="button"
              onClick={() => {}}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-amber-crt px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-amber-bright whitespace-nowrap cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              Start Workout
            </button>
            <button
              type="button"
              onClick={() => {}}
              className="inline-flex min-h-[44px] items-center justify-center rounded-sm border border-amber-crt bg-amber-crt/10 px-4 py-2 text-xs font-semibold text-amber-crt whitespace-nowrap cursor-pointer"
            >
              Active State
            </button>
          </div>
        </div>
      </div>

      {/* Section 4: Routines Default View */}
      <div className="deck-panel rounded-sm p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold text-chalk">Routines Layout</h2>
            <p className="text-sm text-ash">
              Choose whether your saved routines display as detailed cards or a compact list.
            </p>
          </div>

          <div
            role="group"
            aria-label="Default routines layout"
            className="inline-flex self-start rounded-sm border border-iron bg-well p-1 shrink-0 sm:self-auto"
          >
            <button
              type="button"
              onClick={() => onChangeRoutinesView('grid')}
              aria-pressed={routinesView === 'grid'}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                routinesView === 'grid'
                  ? 'bg-amber-crt text-accent-ink'
                  : 'text-ash hover:text-chalk'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              Grid View
            </button>
            <button
              type="button"
              onClick={() => onChangeRoutinesView('list')}
              aria-pressed={routinesView === 'list'}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-sm px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                routinesView === 'list'
                  ? 'bg-amber-crt text-accent-ink'
                  : 'text-ash hover:text-chalk'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              List View
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
