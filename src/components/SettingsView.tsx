import { useEffect, useState } from 'react';
import { Check, LayoutGrid, List, Moon, Play, RotateCcw, Sun } from 'lucide-react';
import {
  ACCENT_PRESETS,
  RoutinesViewMode,
  ThemeMode,
  getReadableInkColor,
  normalizeHex,
} from '../hooks/useThemePreferences';

interface SettingsViewProps {
  themeMode: ThemeMode;
  accentColor: string;
  routinesView: RoutinesViewMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeAccentColor: (hex: string) => void;
  onChangeRoutinesView: (mode: RoutinesViewMode) => void;
  onResetDefaults: () => void;
}

export function SettingsView({
  themeMode,
  accentColor,
  routinesView,
  onChangeThemeMode,
  onChangeAccentColor,
  onChangeRoutinesView,
  onResetDefaults,
}: SettingsViewProps) {
  const [hexInput, setHexInput] = useState(accentColor);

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

  return (
    <section className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-iron pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-4xl font-bold tracking-tight text-chalk sm:text-5xl">
            Settings
          </h1>
          <p className="text-sm text-ash sm:text-base">
            Customize appearance mode, button highlight color, and default routines layout. Changes save automatically on this device.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex min-h-[44px] self-start items-center justify-center gap-2 rounded-sm border border-iron bg-well px-4 py-2 text-xs font-semibold text-chalk transition-colors hover:border-iron-bright hover:bg-elevated whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Defaults
        </button>
      </div>

      {/* Section 1: Appearance Mode (Light / Dark) */}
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

      {/* Section 2: Button Highlight Color */}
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

      {/* Section 3: Routines Default View */}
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
