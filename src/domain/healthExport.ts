import type { WorkoutSession } from './types';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCsv(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Rough MET-based calorie estimate (~6 kcal/min for strength & circuit training) */
export function estimateCalories(durationSeconds: number): number {
  return Math.max(5, Math.round((Math.max(1, durationSeconds) / 60) * 6.2));
}

function getSessionTimes(session: WorkoutSession): { startIso: string; endIso: string } {
  const endDate = new Date(session.completedAt);
  const safeEnd = Number.isNaN(endDate.getTime()) ? new Date() : endDate;
  const startDate = new Date(safeEnd.getTime() - Math.max(60, session.durationSeconds) * 1000);
  return {
    startIso: startDate.toISOString(),
    endIso: safeEnd.toISOString(),
  };
}

/**
 * Generates a standard Training Center XML (.tcx) file compatible with
 * Garmin, Strava, RunGap, and Apple Health / Android Health Connect importer apps.
 */
export function buildSessionsTcx(sessions: WorkoutSession[]): string {
  const activities = sessions
    .map((session) => {
      const { startIso } = getSessionTimes(session);
      const calories = estimateCalories(session.durationSeconds);
      const notes = [
        session.workoutTitle,
        `${session.exercisesCompleted} exercises, ${session.setsCompleted} sets`,
        session.notes,
      ]
        .filter(Boolean)
        .join(' — ');

      return `    <Activity Sport="Other">
      <Id>${escapeXml(startIso)}</Id>
      <Lap StartTime="${escapeXml(startIso)}">
        <TotalTimeSeconds>${Math.max(1, Math.round(session.durationSeconds))}</TotalTimeSeconds>
        <DistanceMeters>0</DistanceMeters>
        <Calories>${calories}</Calories>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
      </Lap>
      <Notes>${escapeXml(notes)}</Notes>
    </Activity>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Activities>
${activities}
  </Activities>
</TrainingCenterDatabase>
`;
}

/**
 * Generates a clean CSV ready for Apple Health / Android Health Connect CSV importer utilities.
 */
export function buildSessionsHealthCsv(sessions: WorkoutSession[]): string {
  const header = [
    'Date',
    'StartISO',
    'EndISO',
    'WorkoutTitle',
    'ActivityType',
    'DurationMinutes',
    'EstimatedCaloriesKcal',
    'ExercisesCompleted',
    'SetsCompleted',
    'Notes',
  ].join(',');

  const rows = sessions.map((session) => {
    const { startIso, endIso } = getSessionTimes(session);
    const durationMinutes = Number((Math.max(1, session.durationSeconds) / 60).toFixed(1));
    const calories = estimateCalories(session.durationSeconds);
    return [
      escapeCsv(startIso.slice(0, 10)),
      escapeCsv(startIso),
      escapeCsv(endIso),
      escapeCsv(session.workoutTitle),
      escapeCsv('Traditional Strength Training'),
      escapeCsv(durationMinutes),
      escapeCsv(calories),
      escapeCsv(session.exercisesCompleted),
      escapeCsv(session.setsCompleted),
      escapeCsv(session.notes),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

/**
 * Builds a compact JSON payload + iOS Shortcuts URL for one-tap logging into Apple Health
 * via a 2-action Apple Shortcut ("Get Dictionary from Input" -> "Log Workout").
 */
export function buildAppleShortcutPayload(session: WorkoutSession): {
  jsonText: string;
  shortcutUrl: string;
} {
  const { startIso, endIso } = getSessionTimes(session);
  const payload = {
    workout: session.workoutTitle,
    activityType: 'Traditional Strength Training',
    startDate: startIso,
    endDate: endIso,
    durationMinutes: Math.max(1, Math.round(session.durationSeconds / 60)),
    caloriesKcal: estimateCalories(session.durationSeconds),
    notes: session.notes,
  };
  const jsonText = JSON.stringify(payload);
  const shortcutUrl = `shortcuts://run-shortcut?name=${encodeURIComponent(
    'Log IronDeck Workout'
  )}&input=text&text=${encodeURIComponent(jsonText)}`;
  return { jsonText, shortcutUrl };
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
