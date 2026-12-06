import { relations } from 'drizzle-orm';
import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const workouts = pgTable('workouts', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  structure: text('structure').notNull().default('standard'),
  roundsCount: integer('rounds_count').notNull().default(1),
  roundRestSeconds: integer('round_rest_seconds').notNull().default(0),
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
  workoutId: text('workout_id').references(() => workouts.id, { onDelete: 'set null' }),
  workoutTitle: text('workout_title').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  exercisesCompleted: integer('exercises_completed').notNull().default(0),
  setsCompleted: integer('sets_completed').notNull().default(0),
  notes: text('notes').notNull().default(''),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workoutsRelations = relations(workouts, ({ many }) => ({
  exercises: many(exercises),
  sessions: many(workoutSessions),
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
