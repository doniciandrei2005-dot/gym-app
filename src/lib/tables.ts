/** Every user table, in an order where referenced rows come first (used by export and import). */
export const USER_TABLES = [
  'user_settings', 'exercises', 'exercise_aliases', 'program_versions', 'template_slots',
  'sessions', 'sets', 'e1rm_points', 'weigh_ins', 'recovery_days', 'steps', 'trips', 'party_days',
  'health_samples', 'health_tokens', 'edit_history',
] as const;
export type UserTable = (typeof USER_TABLES)[number];
