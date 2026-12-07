import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const profiles = pgTable('profiles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  avatarColor: text('avatar_color').notNull().default('#E89D24'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workoutGroups = pgTable('workout_groups', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull().default('default'),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workouts = pgTable('workouts', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull().default('default'),
  groupId: text('group_id').references(() => workoutGroups.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  structure: text('structure').notNull().default('standard'),
  roundsCount: integer('rounds_count').notNull().default(1),
  roundRestSeconds: integer('round_rest_seconds').notNull().default(0),
  autoAdvance: boolean('auto_advance').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const exercises = pgTable('exercises', {
  id: text('id').primaryKey(),
  workoutId: text('workout_id')
    .references(() => workouts.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  mode: text('mode').notNull().default('sets'),
  setsCount: integer('sets_count').notNull().default(3),
  reps: integer('reps').notNull().default(10),
  durationSeconds: integer('duration_seconds').notNull().default(45),
  restSeconds: integer('rest_seconds').notNull().default(60),
  notes: text('notes').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const workoutSessions = pgTable('workout_sessions', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull().default('default'),
  workoutId: text('workout_id').references(() => workouts.id, { onDelete: 'set null' }),
  workoutTitle: text('workout_title').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  exercisesCompleted: integer('exercises_completed').notNull().default(0),
  setsCompleted: integer('sets_completed').notNull().default(0),
  notes: text('notes').notNull().default(''),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workoutSchedules = pgTable('workout_schedules', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull().default('default'),
  scheduleType: text('schedule_type').notNull().default('weekly'),
  dayOfWeek: integer('day_of_week'),
  scheduledDate: text('scheduled_date'),
  workoutId: text('workout_id')
    .references(() => workouts.id, { onDelete: 'cascade' })
    .notNull(),
  notes: text('notes').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workoutGroupsRelations = relations(workoutGroups, ({ many }) => ({
  workouts: many(workouts),
}));

export const workoutsRelations = relations(workouts, ({ one, many }) => ({
  group: one(workoutGroups, {
    fields: [workouts.groupId],
    references: [workoutGroups.id],
  }),
  exercises: many(exercises),
  sessions: many(workoutSessions),
  schedules: many(workoutSchedules),
}));

export const exercisesRelations = relations(exercises, ({ one }) => ({
  workout: one(workouts, {
    fields: [exercises.workoutId],
    references: [workouts.id],
  }),
}));

export const workoutSessionsRelations = relations(workoutSessions, ({ one }) => ({
  workout: one(workouts, {
    fields: [workoutSessions.workoutId],
    references: [workouts.id],
  }),
}));

export const workoutSchedulesRelations = relations(workoutSchedules, ({ one }) => ({
  workout: one(workouts, {
    fields: [workoutSchedules.workoutId],
    references: [workouts.id],
  }),
}));
