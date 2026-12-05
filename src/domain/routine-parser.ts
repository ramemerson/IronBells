import nlp from 'compromise';
import Fuse from 'fuse.js';
import {
  Exercise,
  ExerciseMode,
  clampInt,
  createId,
  estimateWorkoutSeconds,
  formatDurationShort,
} from './types.ts';

export type EquipmentTag =
  | 'bodyweight'
  | 'dumbbell'
  | 'kettlebell'
  | 'barbell'
  | 'pullup'
  | 'gym';

export type FocusTag =
  | 'upper'
  | 'lower'
  | 'push'
  | 'pull'
  | 'legs'
  | 'core'
  | 'full'
  | 'conditioning'
  | 'mobility';

export type StyleTag = 'strength' | 'hypertrophy' | 'hiit' | 'tabata' | 'conditioning' | 'mobility';

export interface CatalogExercise {
  name: string;
  aliases: string[];
  equipment: EquipmentTag[];
  focus: FocusTag[];
  defaultMode: ExerciseMode;
  defaultSets: number;
  defaultReps: number;
  defaultDurationSeconds: number;
  defaultRestSeconds: number;
  cue: string;
}

export interface ParseHint {
  lineNumber: number;
  rawText: string;
  reason: string;
}

export interface ParsedExerciseMeta extends Exercise {
  matchedCatalog: boolean;
}

export interface ParsedRoutineResult {
  mode: 'parsed' | 'generated' | 'empty';
  title: string;
  description: string;
  sourceSummary: string;
  exercises: ParsedExerciseMeta[];
  hints: ParseHint[];
  detectedGoal?: {
    minutes: number;
    equipment: EquipmentTag;
    focus: FocusTag;
    style: StyleTag;
  };
}

export const EXERCISE_CATALOG: CatalogExercise[] = [
  // Push / Chest / Shoulders / Triceps
  {
    name: 'Push-Ups',
    aliases: ['pushup', 'pushups', 'push up', 'push-up', 'standard pushups'],
    equipment: ['bodyweight', 'gym'],
    focus: ['upper', 'push', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 60,
    cue: 'Lock ribs down, lower chest to floor with control.',
  },
  {
    name: 'Diamond Push-Ups',
    aliases: ['close grip pushups', 'tricep pushups', 'diamond pushup'],
    equipment: ['bodyweight'],
    focus: ['upper', 'push'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 60,
    cue: 'Keep elbows tucked tight to your sides.',
  },
  {
    name: 'Pike Push-Ups',
    aliases: ['pike pushup', 'shoulder pushups'],
    equipment: ['bodyweight'],
    focus: ['upper', 'push'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 60,
    cue: 'Hips high, lower crown of head toward floor.',
  },
  {
    name: 'Dips',
    aliases: ['bench dips', 'parallel bar dips', 'tricep dips', 'chest dips'],
    equipment: ['bodyweight', 'pullup', 'gym'],
    focus: ['upper', 'push'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 75,
    cue: 'Depress shoulders and lower to 90 degrees.',
  },
  {
    name: 'Dumbbell Bench Press',
    aliases: ['db bench', 'db bench press', 'dumbbell chest press', 'db press'],
    equipment: ['dumbbell', 'gym'],
    focus: ['upper', 'push', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 75,
    cue: 'Plant feet firmly, 2-second controlled descent.',
  },
  {
    name: 'Incline Dumbbell Press',
    aliases: ['incline db press', 'incline press', 'incline bench'],
    equipment: ['dumbbell', 'gym'],
    focus: ['upper', 'push'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 75,
    cue: '30-degree bench angle, drive dumbbells straight up.',
  },
  {
    name: 'Barbell Bench Press',
    aliases: ['bench press', 'flat bench', 'bb bench', 'bnch press'],
    equipment: ['barbell', 'gym'],
    focus: ['upper', 'push', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 8,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 90,
    cue: 'Retract shoulder blades and touch mid-chest lightly.',
  },
  {
    name: 'Overhead Shoulder Press',
    aliases: ['ohp', 'shoulder press', 'db shoulder press', 'dumbbell overhead press', 'military press', 'overhead press'],
    equipment: ['dumbbell', 'barbell', 'kettlebell', 'gym'],
    focus: ['upper', 'push', 'full'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 75,
    cue: 'Brace glutes and core; avoid arching lower back.',
  },
  {
    name: 'Lateral Raises',
    aliases: ['side raises', 'db lateral raise', 'dumbbell lateral raises', 'lat raises'],
    equipment: ['dumbbell', 'gym'],
    focus: ['upper', 'push'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 14,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 45,
    cue: 'Soft elbows, pause briefly at shoulder height.',
  },
  {
    name: 'Kettlebell Clean & Press',
    aliases: ['kb clean and press', 'kb press', 'kettlebell press'],
    equipment: ['kettlebell'],
    focus: ['upper', 'push', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 8,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 75,
    cue: 'Keep wrist straight in rack position before pressing.',
  },

  // Pull / Back / Biceps
  {
    name: 'Pull-Ups',
    aliases: ['pullup', 'pullups', 'pull up', 'chin-ups', 'chinups', 'chin ups'],
    equipment: ['pullup', 'bodyweight', 'gym'],
    focus: ['upper', 'pull', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 8,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 90,
    cue: 'Full hang at bottom, drive elbows down toward ribs.',
  },
  {
    name: 'Inverted Rows',
    aliases: ['bodyweight rows', 'australian pullups', 'table rows', 'ring rows'],
    equipment: ['bodyweight', 'pullup'],
    focus: ['upper', 'pull', 'full'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 60,
    cue: 'Keep body rigid like a plank, pull chest to bar.',
  },
  {
    name: 'One-Arm Dumbbell Row',
    aliases: ['single arm row', 'db row', 'dumbbell row', 'one arm db row', 'single-arm dumbbell row'],
    equipment: ['dumbbell', 'kettlebell', 'gym'],
    focus: ['upper', 'pull', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 60,
    cue: 'Pull elbow toward hip; squeeze upper back at top.',
  },
  {
    name: 'Bent-Over Rows',
    aliases: ['barbell row', 'bb row', 'bent over row', 'dumbbell bent over row'],
    equipment: ['barbell', 'dumbbell', 'kettlebell', 'gym'],
    focus: ['upper', 'pull', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 75,
    cue: 'Flat back, hinge at hips, pause at top of pull.',
  },
  {
    name: 'Kettlebell Gorilla Rows',
    aliases: ['gorilla rows', 'kb rows', 'kettlebell row'],
    equipment: ['kettlebell', 'dumbbell'],
    focus: ['upper', 'pull', 'full'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 60,
    cue: 'Wide stance, keep torso steady while alternating pulls.',
  },
  {
    name: 'Dumbbell Bicep Curls',
    aliases: ['bicep curls', 'db curls', 'hammer curls', 'curls', 'barbell curls'],
    equipment: ['dumbbell', 'barbell', 'gym'],
    focus: ['upper', 'pull'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 45,
    cue: 'Keep elbows pinned at your sides; slow lowering.',
  },
  {
    name: 'Face Pulls',
    aliases: ['cable face pulls', 'band face pulls', 'rear delt pulls'],
    equipment: ['gym'],
    focus: ['upper', 'pull'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 15,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 45,
    cue: 'Pull toward forehead with thumbs rotated back.',
  },
  {
    name: 'Lat Pulldowns',
    aliases: ['lat pulldown', 'cable pulldown', 'pulldowns'],
    equipment: ['gym'],
    focus: ['upper', 'pull'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 60,
    cue: 'Chest tall, pull bar smoothly to upper collarbone.',
  },
  {
    name: 'Superman Back Extensions',
    aliases: ['supermans', 'superman hold', 'back extensions', 'prone ytw'],
    equipment: ['bodyweight'],
    focus: ['upper', 'pull', 'core'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 25,
    cue: 'Lift chest and legs gently while squeezing upper back.',
  },

  // Lower Body / Legs / Hinge
  {
    name: 'Bodyweight Squats',
    aliases: ['air squats', 'squats', 'bw squats', 'squat'],
    equipment: ['bodyweight'],
    focus: ['lower', 'legs', 'full', 'conditioning'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 15,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 45,
    cue: 'Knees track over toes, reach full hip depth.',
  },
  {
    name: 'Goblet Squats',
    aliases: ['goblet squat', 'db goblet squat', 'kb goblet squat', 'dumbbell squat'],
    equipment: ['dumbbell', 'kettlebell', 'gym'],
    focus: ['lower', 'legs', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 10,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 75,
    cue: 'Hold weight close to chest, stay upright on descent.',
  },
  {
    name: 'Barbell Back Squats',
    aliases: ['back squat', 'barbell squat', 'bb squat', 'front squat'],
    equipment: ['barbell', 'gym'],
    focus: ['lower', 'legs', 'full'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 8,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 120,
    cue: 'Big breath into belly, drive evenly through mid-foot.',
  },
  {
    name: 'Romanian Deadlifts',
    aliases: ['rdl', 'rdls', 'db rdl', 'dumbbell rdl', 'romanian deadlift', 'stiff leg deadlift'],
    equipment: ['dumbbell', 'barbell', 'kettlebell', 'gym'],
    focus: ['lower', 'legs', 'full', 'pull'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 10,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 75,
    cue: 'Soft knees, push hips back until hamstrings load.',
  },
  {
    name: 'Deadlifts',
    aliases: ['deadlift', 'barbell deadlift', 'bb deadlift', 'conventional deadlift', 'sumo deadlift'],
    equipment: ['barbell', 'kettlebell', 'gym'],
    focus: ['lower', 'legs', 'full', 'pull'],
    defaultMode: 'sets',
    defaultSets: 4,
    defaultReps: 6,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 120,
    cue: 'Pull slack out of the bar and push the floor away.',
  },
  {
    name: 'Bulgarian Split Squats',
    aliases: ['split squats', 'split squat', 'bss', 'rear foot elevated split squat'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell', 'gym'],
    focus: ['lower', 'legs', 'full'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 60,
    cue: 'Slight forward torso lean, drive through front heel.',
  },
  {
    name: 'Reverse Lunges',
    aliases: ['lunges', 'walking lunges', 'db lunges', 'dumbbell lunges', 'forward lunges'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell', 'gym'],
    focus: ['lower', 'legs', 'full', 'conditioning'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 45,
    cue: 'Step straight back and tap rear knee softly.',
  },
  {
    name: 'Glute Bridges',
    aliases: ['hip thrusts', 'hip thrust', 'single leg glute bridge', 'glute bridge'],
    equipment: ['bodyweight', 'dumbbell', 'barbell', 'gym'],
    focus: ['lower', 'legs', 'core'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 15,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 45,
    cue: 'Drive through heels and pause 1 second at top.',
  },
  {
    name: 'Standing Calf Raises',
    aliases: ['calf raises', 'calf raise', 'single leg calf raise'],
    equipment: ['bodyweight', 'dumbbell', 'gym'],
    focus: ['lower', 'legs'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 18,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 40,
    cue: 'Full stretch at bottom and peak squeeze at top.',
  },
  {
    name: 'Wall Sit',
    aliases: ['wall sits', 'iso wall sit', 'wall squat hold'],
    equipment: ['bodyweight'],
    focus: ['lower', 'legs', 'conditioning'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 1,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 30,
    cue: 'Thighs parallel to floor, keep hands off knees.',
  },

  // Conditioning / HIIT / Kettlebell Ballistics
  {
    name: 'Kettlebell Swings',
    aliases: ['kb swings', 'kb swing', 'kettlebell swing', 'russian swings'],
    equipment: ['kettlebell', 'dumbbell', 'gym'],
    focus: ['conditioning', 'full', 'lower', 'legs'],
    defaultMode: 'timer',
    defaultSets: 4,
    defaultReps: 15,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 25,
    cue: 'Explosive hip snap; let arms float the bell to chest height.',
  },
  {
    name: 'Jump Squats',
    aliases: ['squat jumps', 'jump squat', 'plyo squats'],
    equipment: ['bodyweight'],
    focus: ['conditioning', 'lower', 'legs', 'full'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 20,
    cue: 'Land quietly on soft knees right into the next rep.',
  },
  {
    name: 'Burpees',
    aliases: ['burpee', 'half burpees', 'chest to floor burpees'],
    equipment: ['bodyweight'],
    focus: ['conditioning', 'full'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 10,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 25,
    cue: 'Keep a repeatable rhythm instead of sprinting round 1.',
  },
  {
    name: 'Mountain Climbers',
    aliases: ['mountain climber', 'cross body mountain climbers'],
    equipment: ['bodyweight'],
    focus: ['conditioning', 'core', 'full'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 20,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 20,
    cue: 'Stack shoulders over wrists and keep hips low.',
  },
  {
    name: 'Jump Rope',
    aliases: ['skipping', 'high knees', 'jumping jacks', 'jump rope or high knees'],
    equipment: ['bodyweight', 'gym'],
    focus: ['conditioning', 'full'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 1,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 20,
    cue: 'Light elastic hops on the balls of your feet.',
  },
  {
    name: 'Dumbbell Thrusters',
    aliases: ['thrusters', 'db thrusters', 'kb thrusters', 'kettlebell thrusters'],
    equipment: ['dumbbell', 'kettlebell', 'barbell', 'gym'],
    focus: ['conditioning', 'full', 'upper', 'lower'],
    defaultMode: 'timer',
    defaultSets: 4,
    defaultReps: 10,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 25,
    cue: 'Use leg drive out of the squat to punch overhead.',
  },
  {
    name: 'Farmer Carry',
    aliases: ['farmers walk', 'farmer walks', 'farmers carry', 'suitcase carry'],
    equipment: ['dumbbell', 'kettlebell', 'gym'],
    focus: ['conditioning', 'core', 'full', 'pull'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 1,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 35,
    cue: 'Tall posture, packed shoulders, brisk controlled steps.',
  },
  {
    name: 'Skater Hops',
    aliases: ['skaters', 'lateral skaters', 'speed skaters'],
    equipment: ['bodyweight'],
    focus: ['conditioning', 'lower', 'legs'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 16,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 20,
    cue: 'Stick each lateral landing briefly before bounding back.',
  },

  // Core
  {
    name: 'Forearm Plank',
    aliases: ['plank', 'plank hold', 'front plank', 'high plank', 'forearm plank hold', 'forearm plank finisher'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell', 'barbell', 'pullup', 'gym'],
    focus: ['core', 'full'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 1,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 30,
    cue: 'Squeeze glutes and pull elbows toward toes.',
  },
  {
    name: 'Side Plank',
    aliases: ['side planks', 'side plank hold'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell', 'gym'],
    focus: ['core'],
    defaultMode: 'timer',
    defaultSets: 2,
    defaultReps: 1,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 20,
    cue: 'Stack hips cleanly; switch sides each round.',
  },
  {
    name: 'Hollow Body Hold',
    aliases: ['hollow hold', 'hollow body', 'hollow rocks'],
    equipment: ['bodyweight', 'pullup', 'gym'],
    focus: ['core', 'full'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 1,
    defaultDurationSeconds: 35,
    defaultRestSeconds: 25,
    cue: 'Press lower back flat into the floor throughout.',
  },
  {
    name: 'Dead Bug',
    aliases: ['dead bugs', 'deadbug'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell'],
    focus: ['core', 'mobility'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 30,
    cue: 'Exhale as opposite arm and leg extend slowly.',
  },
  {
    name: 'Hanging Knee Raises',
    aliases: ['hanging leg raises', 'leg raises', 'lying leg raises', 'toes to bar'],
    equipment: ['pullup', 'bodyweight', 'gym'],
    focus: ['core'],
    defaultMode: 'sets',
    defaultSets: 3,
    defaultReps: 12,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 45,
    cue: 'Curl pelvis slightly at top; avoid swinging.',
  },
  {
    name: 'Russian Twists',
    aliases: ['russian twist', 'weighted twists', 'bicycle crunches', 'crunches'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell'],
    focus: ['core'],
    defaultMode: 'timer',
    defaultSets: 3,
    defaultReps: 20,
    defaultDurationSeconds: 40,
    defaultRestSeconds: 20,
    cue: 'Rotate through your ribcage with steady breathing.',
  },

  // Mobility / Recovery / Warmup
  {
    name: 'World’s Greatest Stretch',
    aliases: ['worlds greatest stretch', 'lunge twist', 'spiderman stretch'],
    equipment: ['bodyweight', 'dumbbell', 'kettlebell', 'barbell', 'pullup', 'gym'],
    focus: ['mobility', 'full'],
    defaultMode: 'timer',
    defaultSets: 2,
    defaultReps: 6,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 15,
    cue: 'Open chest toward front knee and breathe slowly.',
  },
  {
    name: 'Cat-Cow Thoracic Flow',
    aliases: ['cat cow', 'cat-cow', 'thoracic rotations', 'spine mobility'],
    equipment: ['bodyweight'],
    focus: ['mobility', 'core'],
    defaultMode: 'timer',
    defaultSets: 2,
    defaultReps: 10,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 15,
    cue: 'Move segment by segment with full inhales and exhales.',
  },
  {
    name: '90/90 Hip Switches',
    aliases: ['90 90 hips', 'hip switches', 'hip mobility', 'hip openers'],
    equipment: ['bodyweight'],
    focus: ['mobility', 'lower'],
    defaultMode: 'timer',
    defaultSets: 2,
    defaultReps: 10,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 15,
    cue: 'Stay tall through the torso as knees rotate across.',
  },
  {
    name: 'Deep Squat Pry & Hold',
    aliases: ['squat hold', 'deep squat hold', 'hip pry', 'ankle mobility'],
    equipment: ['bodyweight'],
    focus: ['mobility', 'lower'],
    defaultMode: 'timer',
    defaultSets: 2,
    defaultReps: 1,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 15,
    cue: 'Press knees gently outward with elbows, heels grounded.',
  },
  {
    name: 'Shoulder Dislocates & Scapular Circles',
    aliases: ['shoulder mobility', 'arm circles', 'band pull aparts', 'wall angels'],
    equipment: ['bodyweight', 'gym'],
    focus: ['mobility', 'upper'],
    defaultMode: 'timer',
    defaultSets: 2,
    defaultReps: 12,
    defaultDurationSeconds: 45,
    defaultRestSeconds: 15,
    cue: 'Smooth pain-free arcs with relaxed traps.',
  },
];

const exerciseFuse = new Fuse(EXERCISE_CATALOG, {
  keys: [
    { name: 'name', weight: 0.62 },
    { name: 'aliases', weight: 0.38 },
  ],
  threshold: 0.28,
  ignoreLocation: true,
  includeScore: true,
});

interface TagEntry<T extends string> {
  tag: T;
  keywords: string[];
}

const EQUIPMENT_KEYWORDS: TagEntry<EquipmentTag>[] = [
  { tag: 'dumbbell', keywords: ['dumbbell', 'dumbbells', 'db', 'dbs'] },
  { tag: 'kettlebell', keywords: ['kettlebell', 'kettlebells', 'kb', 'kbs'] },
  { tag: 'barbell', keywords: ['barbell', 'barbells', 'bb', 'squat rack'] },
  { tag: 'pullup', keywords: ['pullup bar', 'pull-up bar', 'calisthenics', 'rings'] },
  { tag: 'gym', keywords: ['gym', 'cable', 'machine', 'weights'] },
  { tag: 'bodyweight', keywords: ['bodyweight', 'no equipment', 'home', 'minimal gear', 'travel'] },
];

const FOCUS_KEYWORDS: TagEntry<FocusTag>[] = [
  { tag: 'push', keywords: ['push', 'chest', 'shoulders', 'triceps', 'pecs', 'delts'] },
  { tag: 'pull', keywords: ['pull', 'back', 'biceps', 'lats', 'rows'] },
  { tag: 'upper', keywords: ['upper', 'upper body', 'arms', 'torso'] },
  { tag: 'legs', keywords: ['legs', 'leg day', 'quads', 'glutes', 'hamstrings', 'lower', 'lower body'] },
  { tag: 'core', keywords: ['core', 'abs', 'ab', 'midline', 'plank'] },
  { tag: 'mobility', keywords: ['mobility', 'stretch', 'stretching', 'recovery', 'warmup', 'warm-up', 'cooldown'] },
  { tag: 'conditioning', keywords: ['cardio', 'conditioning', 'sweat', 'metcon', 'endurance'] },
  { tag: 'full', keywords: ['full body', 'total body', 'whole body', 'everything'] },
];

const STYLE_KEYWORDS: TagEntry<StyleTag>[] = [
  { tag: 'tabata', keywords: ['tabata'] },
  { tag: 'hiit', keywords: ['hiit', 'interval', 'intervals', 'circuit', 'emom', 'amrap', 'fat burn'] },
  { tag: 'mobility', keywords: ['mobility', 'stretch', 'stretching', 'recovery', 'warmup', 'flow'] },
  { tag: 'conditioning', keywords: ['conditioning', 'cardio', 'metcon', 'sweat'] },
  { tag: 'hypertrophy', keywords: ['hypertrophy', 'pump', 'muscle', 'volume', 'bodybuilding'] },
  { tag: 'strength', keywords: ['strength', 'heavy', 'strong', 'power', 'lifting'] },
];

function buildTagFuse<T extends string>(entries: TagEntry<T>[]) {
  return new Fuse(entries, {
    keys: ['keywords'],
    threshold: 0.25,
    ignoreLocation: true,
    includeScore: true,
  });
}

const equipmentFuse = buildTagFuse(EQUIPMENT_KEYWORDS);
const focusFuse = buildTagFuse(FOCUS_KEYWORDS);
const styleFuse = buildTagFuse(STYLE_KEYWORDS);

/**
 * Uses compromise NLP to normalize written numbers and colloquial time phrases
 * (e.g., "three sets of twelve" -> "3 sets of 12", "half a minute" -> "30 seconds").
 */
function normalizeNaturalLanguage(raw: string): string {
  const preCleaned = raw
    .replace(/\ba\s+minute\s+and\s+a\s+half\b/gi, '90 seconds')
    .replace(/\bhalf\s+(?:a|an)\s+minute\b/gi, '30 seconds')
    .replace(/\b(?:one|a)\s+min(?:ute)?\b/gi, '1 minute')
    .replace(/×/g, 'x')
    .replace(/[–—]/g, ' - ');

  try {
    const doc = nlp(preCleaned);
    doc.numbers().toNumber();
    return doc.text();
  } catch {
    return preCleaned;
  }
}

function parseDurationToSeconds(amount: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('m')) {
    return Math.round(amount * 60);
  }
  return Math.round(amount);
}

function titleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (/^[A-Z0-9]{2,4}$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function matchCatalogExercise(rawName: string): CatalogExercise | null {
  const cleaned = rawName
    .replace(/\bfinisher\b/gi, '')
    .replace(/\bexercise\b/gi, '')
    .replace(/\bhold\b/gi, 'hold')
    .trim();
  if (cleaned.length < 3) return null;

  const lower = cleaned.toLowerCase();
  const exact = EXERCISE_CATALOG.find(
    (item) =>
      item.name.toLowerCase() === lower ||
      item.aliases.some((alias) => alias.toLowerCase() === lower)
  );
  if (exact) return exact;

  const results = exerciseFuse.search(cleaned);
  if (results.length > 0 && (results[0].score ?? 1) <= 0.28) {
    return results[0].item;
  }
  return null;
}

interface GlobalContext {
  defaultRounds: number | null;
  defaultRestSeconds: number | null;
  isTabata: boolean;
}

function extractRestSeconds(text: string): { restSeconds: number | null; stripped: string } {
  let working = text;
  let restSeconds: number | null = null;

  // Pattern A: "1m30s rest" or "1m 30s rest"
  const compoundRest = working.match(
    /(?:[,;/|-]\s*|\bwith\s+|\b)?(\d+)\s*m(?:in(?:ute)?s?)?\s*(\d+)\s*s(?:ec(?:ond)?s?)?\s*(?:rest|off|break|recovery)\b/i
  );
  if (compoundRest) {
    restSeconds = parseInt(compoundRest[1], 10) * 60 + parseInt(compoundRest[2], 10);
    working = working.replace(compoundRest[0], ' ');
    return { restSeconds: clampInt(restSeconds, 0, 600, 30), stripped: working };
  }

  // Pattern B: "90s rest", "2 min rest", "/ 20s off", "30 sec break"
  const afterNumRest = working.match(
    /(?:[,;/|-]\s*|\bwith\s+|\b)?(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)\s*(?:of\s+)?(?:rest|off|break|recovery)\b/i
  );
  if (afterNumRest) {
    restSeconds = parseDurationToSeconds(parseFloat(afterNumRest[1]), afterNumRest[2]);
    working = working.replace(afterNumRest[0], ' ');
    return { restSeconds: clampInt(restSeconds, 0, 600, 30), stripped: working };
  }

  // Pattern C: "rest 60s", "rest: 1 min", "break 30 sec"
  const beforeNumRest = working.match(
    /(?:[,;/|-]\s*|\b)?(?:rest|break|recovery)\s*:?\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)\b/i
  );
  if (beforeNumRest) {
    restSeconds = parseDurationToSeconds(parseFloat(beforeNumRest[1]), beforeNumRest[2]);
    working = working.replace(beforeNumRest[0], ' ');
    return { restSeconds: clampInt(restSeconds, 0, 600, 30), stripped: working };
  }

  // Pattern D: "no rest"
  if (/\bno\s+rest\b/i.test(working)) {
    working = working.replace(/\bno\s+rest\b/gi, ' ');
    return { restSeconds: 0, stripped: working };
  }

  return { restSeconds: null, stripped: working };
}

function parseSingleExerciseClause(
  rawClause: string,
  globalCtx: GlobalContext
): ParsedExerciseMeta | null {
  const trimmed = rawClause.replace(/^[\s•*\-–—\d.)]+(?=[A-Za-z0-9])/, '').trim();
  if (!trimmed || trimmed.length < 3) return null;

  // Normalize English words to numbers with compromise
  let working = normalizeNaturalLanguage(trimmed);
  const extractedNotes: string[] = [];

  // 1. Extract parenthetical cues "(control the descent)" (skip if purely numeric rest)
  working = working.replace(/\(([^()]{2,120})\)/g, (full, inner: string) => {
    const cleanInner = inner.trim();
    if (/^\d+\s*(?:s|sec|m|min).*(?:rest|off|break)$/i.test(cleanInner)) {
      return ` ${cleanInner} `;
    }
    extractedNotes.push(cleanInner);
    return ' ';
  });

  // 2. Extract weight annotations like "@ 16kg", "@ 135 lbs", "with 20kg"
  const weightMatch = working.match(
    /(?:@|\bwith\s+)(\d+(?:\.\d+)?\s*(?:kg|kgs|lb|lbs|pound|pounds))\b/i
  );
  if (weightMatch) {
    extractedNotes.push(weightMatch[1].trim());
    working = working.replace(weightMatch[0], ' ');
  }

  // 3. Extract rest duration first so it does not collide with work timer
  const { restSeconds: parsedRest, stripped } = extractRestSeconds(working);
  working = stripped;

  let mode: ExerciseMode | null = null;
  let setsCount: number | null = null;
  let reps: number | null = null;
  let durationSeconds: number | null = null;
  let restSeconds: number | null = parsedRest;

  // 4. Tabata shorthand ("Tabata jump rope")
  if (/\btabata\b/i.test(working)) {
    mode = 'timer';
    setsCount = 8;
    durationSeconds = 20;
    restSeconds = restSeconds ?? 10;
    working = working.replace(/\btabata\b/gi, ' ');
  }

  // 5. Timer patterns
  if (mode === null) {
    // 5a: "3x45s", "3 x 1m", "3 rounds of 45 seconds"
    const setsXTime = working.match(
      /\b(\d+)\s*(?:x|sets?\s*(?:of|x)?|rounds?\s*(?:of|x)?)\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)\b(?:\s*(?:work|on|hold))?/i
    );
    if (setsXTime) {
      mode = 'timer';
      setsCount = parseInt(setsXTime[1], 10);
      durationSeconds = parseDurationToSeconds(parseFloat(setsXTime[2]), setsXTime[3]);
      working = working.replace(setsXTime[0], ' ');
    }
  }

  if (mode === null) {
    // 5b: "1m30s" or "1 min 30 sec" work timer
    const compoundWork = working.match(
      /\b(\d+)\s*m(?:in(?:ute)?s?)?\s*(\d+)\s*s(?:ec(?:ond)?s?)?(?:\s*(?:work|on|hold))?\b/i
    );
    if (compoundWork) {
      mode = 'timer';
      durationSeconds = parseInt(compoundWork[1], 10) * 60 + parseInt(compoundWork[2], 10);
      working = working.replace(compoundWork[0], ' ');
    }
  }

  if (mode === null) {
    // 5c: "40s on", "45 seconds work", "45s hold", "45 sec", "1 min"
    const singleTime = working.match(
      /\b(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)\b(?:\s*(?:work|on|hold))?/i
    );
    if (singleTime) {
      const secs = parseDurationToSeconds(parseFloat(singleTime[1]), singleTime[2]);
      // Avoid mistaking "20 min dumbbell upper body" goal prompts as a single exercise
      if (secs <= 300 || /\b(?:hold|plank|wall sit|carry|rope|run|row|bike|sprint|hang)\b/i.test(working)) {
        mode = 'timer';
        durationSeconds = secs;
        working = working.replace(singleTime[0], ' ');
      }
    }
  }

  // Optional trailing "x 3" or "3 rounds" for timer exercises
  if (mode === 'timer' && setsCount === null) {
    const trailingRounds = working.match(/\b(?:x\s*(\d+)|(\d+)\s*(?:rounds?|sets?))\b/i);
    if (trailingRounds) {
      setsCount = parseInt(trailingRounds[1] ?? trailingRounds[2], 10);
      working = working.replace(trailingRounds[0], ' ');
    }
  }

  // 6. Sets & Reps patterns
  if (mode === null) {
    // 6a: "4x10", "4 x 10-12", "4 sets of 10-12 reps", "3 sets x 8"
    const setsXReps = working.match(
      /\b(\d+)\s*(?:x|sets?\s*(?:of|x)?)\s*(\d+)(?:\s*-\s*(\d+))?(?:\s*(?:reps?|each|per\s*side))?\b/i
    );
    if (setsXReps) {
      mode = 'sets';
      setsCount = parseInt(setsXReps[1], 10);
      const low = parseInt(setsXReps[2], 10);
      const high = setsXReps[3] ? parseInt(setsXReps[3], 10) : null;
      reps = high ? Math.round((low + high) / 2) : low;
      if (high) {
        extractedNotes.push(`Target ${low}-${high} reps`);
      }
      working = working.replace(setsXReps[0], ' ');
    }
  }

  if (mode === null) {
    // 6b: "12 reps" or "15 each side"
    const repsOnly = working.match(/\b(\d+)\s*(?:reps?|each\s*side|per\s*side)\b/i);
    if (repsOnly) {
      mode = 'sets';
      reps = parseInt(repsOnly[1], 10);
      working = working.replace(repsOnly[0], ' ');
    }
  }

  // 7. Clean leftover punctuation & filler words to isolate exercise name
  const cleanedName = working
    .replace(/\b(?:did|do|complete|perform|then|with|for|of|work|on|reps?|sets?|rounds?)\b/gi, ' ')
    .replace(/[:;,/|•*]+/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleanedName || cleanedName.length < 2) return null;

  const catalogMatch = matchCatalogExercise(cleanedName);

  // If no explicit numbers were found, only accept as an exercise if it strongly matches the catalog
  // AND the line doesn't read like a goal sentence ("20 min dumbbell upper body")
  if (mode === null) {
    if (!catalogMatch) return null;
    if (/\b(?:min|minute|minutes|workout|routine|plan|program|session)\b/i.test(trimmed)) {
      return null;
    }
    mode = catalogMatch.defaultMode;
  }

  const finalSets = clampInt(
    setsCount ??
      (globalCtx.isTabata
        ? 8
        : globalCtx.defaultRounds ?? catalogMatch?.defaultSets ?? 3),
    1,
    50,
    3
  );

  const finalReps = clampInt(reps ?? catalogMatch?.defaultReps ?? 10, 1, 500, 10);
  const finalDuration = clampInt(
    durationSeconds ?? (globalCtx.isTabata ? 20 : catalogMatch?.defaultDurationSeconds ?? 45),
    5,
    3600,
    45
  );
  const finalRest = clampInt(
    restSeconds ??
      (globalCtx.isTabata
        ? 10
        : globalCtx.defaultRestSeconds ??
          catalogMatch?.defaultRestSeconds ??
          (mode === 'timer' ? 20 : 60)),
    0,
    600,
    mode === 'timer' ? 20 : 60
  );

  const finalName = (catalogMatch ? catalogMatch.name : titleCase(cleanedName)).slice(0, 80);
  const finalNotes = (
    extractedNotes.length > 0 ? extractedNotes.join(' · ') : catalogMatch?.cue ?? ''
  ).slice(0, 180);

  return {
    id: createId(),
    name: finalName,
    mode,
    setsCount: finalSets,
    reps: mode === 'sets' ? finalReps : 1,
    durationSeconds: mode === 'timer' ? finalDuration : 45,
    restSeconds: finalRest,
    notes: finalNotes,
    matchedCatalog: Boolean(catalogMatch),
  };
}

function detectTag<T extends string>(
  text: string,
  entries: TagEntry<T>[],
  fuse: Fuse<TagEntry<T>>,
  fallback: T
): T {
  const lower = text.toLowerCase();
  for (const entry of entries) {
    for (const kw of entry.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
        return entry.tag;
      }
    }
  }

  // Fuzzy token fallback for typos like "dumbell" or "ketlebell"
  const tokens = lower.split(/[^a-z0-9-]+/).filter((t) => t.length >= 4);
  for (const token of tokens) {
    const res = fuse.search(token);
    if (res.length > 0 && (res[0].score ?? 1) <= 0.25) {
      return res[0].item.tag;
    }
  }

  return fallback;
}

function looksLikeGoalPrompt(text: string): boolean {
  const lower = text.toLowerCase();
  const hasGoalKeyword =
    /\b(?:min|mins|minute|minutes|workout|routine|session|hiit|tabata|circuit|strength|hypertrophy|conditioning|mobility|stretch|warmup|upper|lower|push|pull|legs|core|abs|full\s*body|bodyweight|dumbbell|dumbbells|kettlebell|kettlebells|barbell|gym)\b/i.test(
      lower
    );
  return hasGoalKeyword;
}

function generateRoutineFromGoal(
  rawText: string,
  variationSeed: number
): ParsedRoutineResult | null {
  const normalized = normalizeNaturalLanguage(rawText);
  if (!looksLikeGoalPrompt(normalized)) {
    return null;
  }

  // Detect target minutes (default 25 min)
  const minMatch = normalized.match(/\b(\d+)\s*(?:min|mins|minute|minutes)\b/i);
  const targetMinutes = clampInt(minMatch ? parseInt(minMatch[1], 10) : 25, 8, 60, 25);

  const equipment = detectTag(normalized, EQUIPMENT_KEYWORDS, equipmentFuse, 'bodyweight');
  const focus = detectTag(normalized, FOCUS_KEYWORDS, focusFuse, 'full');
  const style = detectTag(
    normalized,
    STYLE_KEYWORDS,
    styleFuse,
    focus === 'mobility'
      ? 'mobility'
      : focus === 'conditioning'
        ? 'hiit'
        : 'strength'
  );

  // Filter exercise catalog by equipment and focus
  let pool = EXERCISE_CATALOG.filter((ex) => {
    const eqMatch =
      equipment === 'gym'
        ? true
        : ex.equipment.includes(equipment) ||
          (equipment !== 'bodyweight' && ex.focus.includes('core') && ex.equipment.includes('bodyweight'));
    const focusMatch =
      focus === 'full'
        ? !ex.focus.includes('mobility')
        : focus === 'legs'
          ? ex.focus.includes('legs') || ex.focus.includes('lower')
          : ex.focus.includes(focus);
    return eqMatch && focusMatch;
  });

  if (pool.length < 4) {
    pool = EXERCISE_CATALOG.filter((ex) =>
      focus === 'full' ? !ex.focus.includes('mobility') : ex.focus.includes(focus)
    );
  }
  if (pool.length < 4) {
    pool = EXERCISE_CATALOG.filter((ex) => ex.equipment.includes(equipment));
  }

  // Deterministic rotation using variationSeed so "Shuffle Exercises" produces distinct mixes
  const desiredCount = targetMinutes <= 14 ? 4 : targetMinutes <= 25 ? 5 : 6;
  const stride = pool.length > 3 ? 2 : 1;
  const offset = pool.length > 0 ? Math.abs(variationSeed * stride) % pool.length : 0;

  // Prefer balanced movement patterns for full-body workouts
  const selected: CatalogExercise[] = [];
  const usedNames = new Set<string>();

  const pickOne = (predicate: (ex: CatalogExercise) => boolean) => {
    const candidates = pool.filter((ex) => !usedNames.has(ex.name) && predicate(ex));
    if (candidates.length === 0) return;
    const item = candidates[Math.abs(variationSeed) % candidates.length];
    selected.push(item);
    usedNames.add(item.name);
  };

  if (focus === 'full' && style !== 'mobility') {
    pickOne((ex) => ex.focus.includes('legs') || ex.focus.includes('lower'));
    pickOne((ex) => ex.focus.includes('push'));
    pickOne((ex) => ex.focus.includes('pull'));
    pickOne((ex) => ex.focus.includes('conditioning') || ex.focus.includes('legs'));
    pickOne((ex) => ex.focus.includes('core'));
  }

  for (let i = 0; i < pool.length && selected.length < desiredCount; i += 1) {
    const item = pool[(offset + i) % pool.length];
    if (!usedNames.has(item.name)) {
      selected.push(item);
      usedNames.add(item.name);
    }
  }

  const isIntervalStyle =
    style === 'hiit' || style === 'tabata' || style === 'conditioning' || style === 'mobility';

  const exercises: ParsedExerciseMeta[] = selected.map((item) => {
    if (style === 'tabata') {
      return {
        id: createId(),
        name: item.name,
        mode: 'timer',
        setsCount: 4,
        reps: 1,
        durationSeconds: 20,
        restSeconds: 10,
        notes: item.cue,
        matchedCatalog: true,
      };
    }

    if (style === 'mobility') {
      return {
        id: createId(),
        name: item.name,
        mode: 'timer',
        setsCount: targetMinutes >= 20 ? 3 : 2,
        reps: 1,
        durationSeconds: 45,
        restSeconds: 15,
        notes: item.cue,
        matchedCatalog: true,
      };
    }

    if (isIntervalStyle) {
      const rounds = targetMinutes <= 15 ? 3 : targetMinutes <= 25 ? 4 : 5;
      return {
        id: createId(),
        name: item.name,
        mode: 'timer',
        setsCount: rounds,
        reps: 1,
        durationSeconds: 40,
        restSeconds: 20,
        notes: item.cue,
        matchedCatalog: true,
      };
    }

    // Strength / Hypertrophy
    const isTimerMove = item.defaultMode === 'timer';
    const sets = targetMinutes <= 18 ? 3 : targetMinutes >= 35 ? 4 : item.defaultSets;
    const reps =
      style === 'hypertrophy'
        ? clampInt(item.defaultReps + 2, 8, 20, 12)
        : clampInt(item.defaultReps, 5, 15, 10);
    const rest =
      style === 'strength'
        ? Math.max(60, item.defaultRestSeconds)
        : Math.max(45, item.defaultRestSeconds - 15);

    return {
      id: createId(),
      name: item.name,
      mode: isTimerMove ? 'timer' : 'sets',
      setsCount: sets,
      reps: isTimerMove ? 1 : reps,
      durationSeconds: isTimerMove ? item.defaultDurationSeconds : 45,
      restSeconds: isTimerMove ? 30 : rest,
      notes: item.cue,
      matchedCatalog: true,
    };
  });

  const focusLabels: Record<FocusTag, string> = {
    upper: 'Upper Body',
    lower: 'Lower Body',
    push: 'Push',
    pull: 'Pull',
    legs: 'Leg Day',
    core: 'Core',
    full: 'Full Body',
    conditioning: 'Conditioning',
    mobility: 'Mobility',
  };

  const equipLabels: Record<EquipmentTag, string> = {
    bodyweight: 'Bodyweight',
    dumbbell: 'Dumbbell',
    kettlebell: 'Kettlebell',
    barbell: 'Barbell',
    pullup: 'Calisthenics',
    gym: 'Gym',
  };

  const styleLabels: Record<StyleTag, string> = {
    strength: 'Strength',
    hypertrophy: 'Hypertrophy',
    hiit: 'HIIT',
    tabata: 'Tabata',
    conditioning: 'Conditioning',
    mobility: 'Flow',
  };

  const title = `${targetMinutes}-Min ${equipLabels[equipment]} ${focusLabels[focus]} ${styleLabels[style]}`
    .replace(/\s+/g, ' ')
    .slice(0, 80);

  const estSec = estimateWorkoutSeconds({ exercises });

  return {
    mode: 'generated',
    title,
    description: `${equipLabels[equipment]} ${focusLabels[focus].toLowerCase()} ${styleLabels[style].toLowerCase()} routine built locally from your goal.`,
    sourceSummary: `Generated ${exercises.length} exercises (~${formatDurationShort(estSec)}) targeting ${focusLabels[focus].toLowerCase()} with ${equipLabels[equipment].toLowerCase()} gear.`,
    exercises,
    hints: [],
    detectedGoal: {
      minutes: targetMinutes,
      equipment,
      focus,
      style,
    },
  };
}

/**
 * Shared pure TypeScript workout parser & goal-based routine generator.
 * Runs synchronously with zero external API keys on both browser and Node.js.
 */
export function parseOrGenerateRoutine(
  rawInput: string,
  variationSeed = 0
): ParsedRoutineResult {
  const bounded = rawInput.slice(0, 12000).trim();
  if (!bounded) {
    return {
      mode: 'empty',
      title: '',
      description: '',
      sourceSummary: '',
      exercises: [],
      hints: [],
    };
  }

  const rawLines = bounded
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 60);

  const globalCtx: GlobalContext = {
    defaultRounds: null,
    defaultRestSeconds: null,
    isTabata: false,
  };

  let detectedTitle = '';
  const exercises: ParsedExerciseMeta[] = [];
  const hints: ParseHint[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const rawLine = rawLines[i];
    const normLine = normalizeNaturalLanguage(rawLine);

    // Check for global Tabata header
    if (/^\s*tabata\b.*$/i.test(normLine) && normLine.split(/\s+/).length <= 4) {
      globalCtx.isTabata = true;
      if (!detectedTitle) detectedTitle = titleCase(rawLine.replace(/[:\-]+$/, '').trim());
      continue;
    }

    // Check for global rest directive line (e.g., "Rest: 60s between sets")
    if (/^(?:rest|break)\s*:?\s*\d+/i.test(normLine)) {
      const { restSeconds } = extractRestSeconds(normLine);
      if (restSeconds !== null) {
        globalCtx.defaultRestSeconds = restSeconds;
        continue;
      }
    }

    // Check for leading "3 rounds of: ..." or "3 rounds of jump squats 40s..., push-ups 35s..."
    let lineBody = rawLine;
    let localRounds = globalCtx.defaultRounds;
    const roundsPrefix = normLine.match(/^(\d+)\s*(?:rounds?|circuits?|sets?)\s*(?:of)?\s*:?\s*(.*)$/i);
    if (roundsPrefix) {
      const roundsNum = clampInt(parseInt(roundsPrefix[1], 10), 1, 30, 3);
      const remainder = roundsPrefix[2].trim();
      if (!remainder) {
        globalCtx.defaultRounds = roundsNum;
        continue;
      }
      localRounds = roundsNum;
      lineBody = remainder;
    }

    // Split inline comma/semicolon lists ONLY if multiple clauses look like exercises
    const commaParts = lineBody
      .split(/\s*[;,]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);

    const parsedFromLine: ParsedExerciseMeta[] = [];
    if (commaParts.length > 1) {
      // Test whether multiple parts actually parse as separate exercises (e.g. circuit line)
      const candidateExercises = commaParts
        .map((part) =>
          parseSingleExerciseClause(part, {
            ...globalCtx,
            defaultRounds: localRounds,
          })
        )
        .filter((ex): ex is ParsedExerciseMeta => ex !== null);

      if (candidateExercises.length >= 2) {
        parsedFromLine.push(...candidateExercises);
      } else {
        // Otherwise treat the whole line as a single exercise (comma separated rest or cue)
        const single = parseSingleExerciseClause(lineBody, {
          ...globalCtx,
          defaultRounds: localRounds,
        });
        if (single) parsedFromLine.push(single);
      }
    } else {
      const single = parseSingleExerciseClause(lineBody, {
        ...globalCtx,
        defaultRounds: localRounds,
      });
      if (single) parsedFromLine.push(single);
    }

    if (parsedFromLine.length > 0) {
      exercises.push(...parsedFromLine);
      continue;
    }

    // If line 1 wasn't an exercise, treat it as the routine title if there are more lines
    if (i === 0 && rawLines.length > 1 && rawLine.length <= 75) {
      detectedTitle = rawLine.replace(/^#+\s*/, '').replace(/[:\-]+$/, '').trim();
      continue;
    }

    hints.push({
      lineNumber: i + 1,
      rawText: rawLine.slice(0, 90),
      reason: 'Could not read sets, reps, or timer. Try "Squats 4x10 60s rest" or "Plank 3x45s 30s rest".',
    });
  }

  if (exercises.length > 0) {
    const setsCount = exercises.filter((e) => e.mode === 'sets').length;
    const timersCount = exercises.filter((e) => e.mode === 'timer').length;
    const catalogMatches = exercises.filter((e) => e.matchedCatalog).length;

    return {
      mode: 'parsed',
      title: (detectedTitle || 'Imported Workout Routine').slice(0, 80),
      description: `Parsed ${exercises.length} ${exercises.length === 1 ? 'exercise' : 'exercises'} (${setsCount} sets, ${timersCount} ${timersCount === 1 ? 'timer' : 'timers'}).`,
      sourceSummary: `Parsed ${exercises.length} exercises (${catalogMatches} matched to catalog)${
        hints.length > 0 ? ` · ${hints.length} line${hints.length === 1 ? '' : 's'} skipped` : ''
      }.`,
      exercises,
      hints,
    };
  }

  // Stage 3: Fallback to Goal-Based Routine Generator
  const generated = generateRoutineFromGoal(bounded, variationSeed);
  if (generated) {
    return generated;
  }

  return {
    mode: 'empty',
    title: '',
    description: '',
    sourceSummary: '',
    exercises: [],
    hints:
      hints.length > 0
        ? hints
        : [
            {
              lineNumber: 1,
              rawText: rawLines[0]?.slice(0, 90) ?? '',
              reason:
                'Add exercise details like "Bench press 4x10 90s rest" or a goal like "20 min dumbbell upper body".',
            },
          ],
  };
}
