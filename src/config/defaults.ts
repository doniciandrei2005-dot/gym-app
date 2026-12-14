// ONE place for rules and constants.
// These are generic defaults. Each user's own values are stored in the database
// (table user_settings, column settings) and override these key by key.
// Formulas that use these values live in src/rules/ (from step 4 on).

export interface Settings {
  training: {
    restSeconds: number;
    /** Rest between warm-up sets, and seconds one set takes (for the time estimate). */
    warmupRestSeconds: number;
    setSeconds: number;
    /** Default rep range for new exercises. */
    repRange: { min: number; max: number };
    /** Rep range for high-rep exercises (lateral raises, rear delts, weighted abs). */
    highRepRange: { min: number; max: number };
    /** Sets of more reps than this are never used to project e1RM. */
    maxRepsForProjection: number;
    /** Only sets from the last N days count for the base e1RM used by recommendations. */
    e1rmWindowDays: number;
    /** Plate sizes available, kg, for the plate calculator. */
    plates: number[];
    /** A working set below this many reps makes the next set one step lighter. */
    dropStepBelowReps: number;
    /** Warm-up for the first N exercises of the day: [reps, fraction of working weight]. */
    warmupFirstExercises: { count: number; sets: [number, number][] };
    warmupOtherExercises: [number, number][];
    maxSessionsInARow: number;
    rotation: string[];
    reducedSessionSets: number;
    /** Gates per day type: which exercise's set 1 decides the session. Filled per user. */
    gates: Record<string, GateRule>;
    stall: { sessionsWithoutProgress: number; deloadDropPct: number; withinPrevBestPct: number };
  };
  body: {
    noiseMedianDeltaKg: number;
    noiseMedianWindowDays: number;
    noiseMedianMode: 'calendarWeek' | 'trailing';
    postTripNoisyWeighIns: number;
    avgWindowDays: number;
    minCleanForConfidence: number;
    /** Recomp day 1, used as the reference for "since start" changes. Filled per user. */
    startDate: string | null;
    checkinEveryDays: number;
  };
  recovery: {
    baselineDays: number;
    weights: { hrv: number; restingHr: number; sleep: number };
    sleepTargetH: number;
    /** score = 50 + scale * weighted z, clamped 0-100. */
    scoreScale: number;
    shortSleepH: number;
    restScoreBelow: number;
    restRestingHrAbove: number | null;
    reduceHrvBelow: number | null;
    reduceRestingHrAboveMean: number;
    reduceClearRestingHrWithin: number;
    restAfterReduceMornings: number;
    /** A score under this (or sleep under shortSleepH) makes every set of the session stop 2 reps short. */
    stopShortBelowScore: number;
    /** A night under this many hours makes the verdict Rest (null = off). */
    restSleepBelowH: number | null;
  };
  lifestyle: { partyDaysPerMonth: number };
  nutrition: {
    /** Meals in day order: key -> label, and the hour (0-24) each starts at, for the default meal. */
    meals: { key: string; label: string; fromHour: number }[];
    /** kcal per g of alcohol. */
    alcoholKcalPerG: number;
    /** The "vague" switch on an estimated day adds this % to the typed total. */
    vagueUpliftPct: number;
    /** A day counts as on target when kcal is inside the band and protein is at or over the floor. */
    targetCheck: {
      everyDays: number;
      /** First check date (yyyy-mm-dd); checks then run every everyDays. Filled per user. */
      startDate: string | null;
      windowDays: number;
      minCleanPerWeek: number;
      kcalPerKg: number;
      stepKcal: number;
      /** Trend faster than this (kg/week, negative = losing) proposes +stepKcal. */
      raiseIfTrendBelow: number;
      /** An e1RM stall lasting this many weeks proposes +stepKcal. */
      raiseIfStallWeeks: number;
      /** Waist rule (-stepKcal if waist rose by this many cm); null until tape check-ins exist (phase 3). */
      lowerIfWaistUpCm: number | null;
      /** Which macro absorbs a kcal change. */
      absorbInto: 'carbs';
    };
  };
  health: {
    /** Name of the iPhone Shortcut that the "Sync now" button runs. */
    shortcutName: string;
    /** Sleep counts only from sources whose name contains this (the database uses the same default). */
    sleepSourceContains: string;
  };
  /** Muscle groups used for exercises, stats and the body figure: key -> label. */
  muscles: Record<string, string>;
}

export interface GateRule {
  /** Exercise name (matched case-insensitively) whose set 1 is checked. */
  exercise: string;
  /** absolute: reps thresholds; relative: reps short of that set's target. */
  mode: 'absolute' | 'relative';
  full: number;          // absolute: reps >= full; relative: short <= full
  allSetsTwoShort?: number; // absolute only: reps >= this (and < full)
  goHome?: { exercise: string; mode: 'absolute' | 'relative'; threshold: number };
}

export const DEFAULTS: Settings = {
  training: {
    restSeconds: 120,
    warmupRestSeconds: 60,
    setSeconds: 40,
    repRange: { min: 5, max: 10 },
    highRepRange: { min: 10, max: 15 },
    maxRepsForProjection: 10,
    e1rmWindowDays: 90,
    plates: [25, 20, 15, 10, 5, 2.5, 1.25],
    dropStepBelowReps: 5,
    warmupFirstExercises: { count: 2, sets: [[12, 0.25], [8, 0.5], [3, 0.9]] },
    warmupOtherExercises: [[8, 0.5]],
    maxSessionsInARow: 3,
    rotation: ['push', 'pull', 'legs'],
    reducedSessionSets: 2,
    gates: {},
    stall: { sessionsWithoutProgress: 3, deloadDropPct: 5, withinPrevBestPct: 2 },
  },
  body: {
    noiseMedianDeltaKg: 0.5,
    noiseMedianWindowDays: 7,
    noiseMedianMode: 'calendarWeek',
    postTripNoisyWeighIns: 2,
    avgWindowDays: 7,
    minCleanForConfidence: 4,
    startDate: null,
    checkinEveryDays: 14,
  },
  recovery: {
    baselineDays: 30,
    weights: { hrv: 0.5, restingHr: 0.3, sleep: 0.2 },
    sleepTargetH: 8,
    scoreScale: 15,
    shortSleepH: 7,
    restScoreBelow: 40,
    restRestingHrAbove: null,
    reduceHrvBelow: null,
    reduceRestingHrAboveMean: 3,
    reduceClearRestingHrWithin: 2,
    restAfterReduceMornings: 3,
    stopShortBelowScore: 40,
    restSleepBelowH: 5,
  },
  lifestyle: { partyDaysPerMonth: 3 },
  nutrition: {
    meals: [
      { key: 'breakfast', label: 'Breakfast', fromHour: 0 },
      { key: 'lunch', label: 'Lunch', fromHour: 11 },
      { key: 'dinner', label: 'Dinner', fromHour: 17 },
      { key: 'snacks', label: 'Snacks', fromHour: 24 },
    ],
    alcoholKcalPerG: 7,
    vagueUpliftPct: 15,
    targetCheck: {
      everyDays: 14,
      startDate: null,
      windowDays: 14,
      minCleanPerWeek: 4,
      kcalPerKg: 7700,
      stepKcal: 150,
      raiseIfTrendBelow: -0.4,
      raiseIfStallWeeks: 2,
      lowerIfWaistUpCm: null,
      absorbInto: 'carbs',
    },
  },
  health: { shortcutName: 'Gym Health Sync', sleepSourceContains: 'watch' },
  muscles: {
    chest: 'Chest', front_delts: 'Front delts', side_delts: 'Side delts', rear_delts: 'Rear delts',
    triceps: 'Triceps', biceps: 'Biceps', forearms: 'Forearms', upper_back: 'Upper back', lats: 'Lats',
    lower_back: 'Lower back', abs: 'Abs and obliques', glutes: 'Glutes', quads: 'Quads',
    hamstrings: 'Hamstrings', adductors: 'Adductors', calves: 'Calves',
  },
};
