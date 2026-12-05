import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workouts = pgTable('workouts', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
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
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  workoutId: text('workout_id').references(() => workouts.id, { onDelete: 'set null' }),
  workoutTitle: text('workout_title').notNull(),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  exercisesCompleted: integer('exercises_completed').notNull().default(0),
  setsCompleted: integer('sets_completed').notNull().default(0),
  notes: text('notes').notNull().default(''),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  workouts: many(workouts),
  sessions: many(workoutSessions),
}));

export const workoutsRelations = relations(workouts, ({ one, many }) => ({
  owner: one(users, {
    fields: [workouts.userUid],
    references: [users.uid],
  }),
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
  owner: one(users, {
    fields: [workoutSessions.userUid],
    references: [users.uid],
  }),
  workout: one(workouts, {
    fields: [workoutSessions.workoutId],
    references: [workouts.id],
  }),
}));
