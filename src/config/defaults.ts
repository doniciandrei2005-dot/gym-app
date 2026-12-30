// ONE place for rules and constants.
// These are generic defaults. Each user's own values are stored in the database
// (table user_settings, column settings) and override these key by key.
// Formulas that use these values live in src/rules/ (from step 4 on).

export interface PushBrief {
  tz: string;
  /** Next session's day name, e.g. "Push". */
  next: string | null;
  kcal: number | null;
  protein: number | null;
  /** Tonight's bedtime target "HH:MM". */
  bed: string | null;
  debt: number | null;
  /** Strength model: the part from everything but the score and sleep, and those two effects (see notify_tick). */
  model: { rest: number; bScore: number; mScore: number; bSleep: number; mSleep: number; goal: number } | null;
  /** Daily steps goal for the steps nudge (0021): your goal, or your 4-week average. */
  stepsGoal?: number | null;
}

export interface Settings {
  training: {
    /** Deload week: until this date (inclusive) every session has fewer sets and doesn't count against progress. */
    deloadUntil?: string | null;
    /** Days marked as planned rest on the week outlook (yyyy-mm-dd); they never count as missed. */
    plannedRest?: string[];
    /** Lifts that hurt: swapped or left out, then back in lighter steps (rules/sore.ts). */
    sore?: import('../rules/sore').SoreLift[];
    /** Monday of the last week you planned ahead (Plan next week). */
    weekPlanned?: string | null;
    restSeconds: number;
    /** Start the rest timer by itself when a set is logged (off: start it with the Rest button). */
    autoRestTimer: boolean;
    /** Rest set by how much the muscle tired: reps short of plan after set 1, reps lost against your usual after set 2 on. Kept within min..max s. */
    adaptiveRest?: { enabled: boolean; minSeconds: number; maxSeconds: number };
    /** Targets for set 2 and on follow your usual drop from set 1 (off: one more rep on every set). */
    usualDrop?: boolean;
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
    /** Rotation and cardio days per program version, kept when the lab changes them, so going back restores them. */
    splits?: Record<string, Split>;
    stall: { sessionsWithoutProgress: number; deloadDropPct: number; withinPrevBestPct: number };
  };
  body: {
    /** A weigh-in further than this (kg) from your own trend is left out; the trend is read from this many days either side. */
    noiseTrendDeltaKg: number;
    noiseTrendWindowDays: number;
    postTripNoisyWeighIns: number;
    avgWindowDays: number;
    minCleanForConfidence: number;
    /** Recomp day 1, used as the reference for "since start" changes. Filled per user. */
    startDate: string | null;
    /** Goal weight for the goal date on Stats > Weight (kg). null = no goal. */
    goalWeightKg: number | null;
    /** Optional date to reach the goal weight by: shows the rate and kcal it needs. */
    goalBy?: string | null;
    checkinEveryDays: number;
    /** Today reminds you to weigh in until this hour (local, 0-24) if you haven't yet. */
    weighRemindUntilHour?: number;
    checkin: {
      /** Tape sites in the order you measure them. side: measured on one side only. */
      sites: { key: string; label: string; side?: 'left' | 'right' }[];
      /** Photo poses in the order you take them. */
      poses: { key: string; label: string }[];
      /** Height for the US Navy body-fat formula. Filled per user. */
      heightCm: number | null;
      /** Waist is measured this many times; the median is used. */
      waistReadings: number;
      /** Today reminds this many days before a check-in is due. */
      remindDaysBefore: number;
      /** A check-in this many days late counts as skipped. */
      skipAfterDaysLate: number;
    };
  };
  cardio: {
    /** hold = 2 sessions a week, 1 hard; build = 3, 2 hard, for 8 weeks from goalSince (rules/cardioplan.ts). */
    goal: 'hold' | 'build'; goalSince: string | null;
    fourByFour: {
      warmupMin: number; intervals: number; hardMin: number; easyMin: number; cooldownMin: number;
      /** Hard-interval watts for the next 4x4. Filled per user; then raised by the app. */
      startWatts: number | null;
      /** Added after a clean 4x4 (every interval, no arm help); doubled when heart rate stayed under the band. */
      wattsStep: number;
      /** The peak heart rate band follows your own max (rules/cardio.ts, bandOf); off = the numbers in hrBand. */
      hrBandAuto: boolean;
      /** Your own peak heart rate band for the last minutes of a hard interval, used when hrBandAuto is off. */
      hrBand: { min: number; max: number } | null;
      /** No hard ride on this day type or the day before it. */
      notOnOrBeforeDay: string;
    };
    sprint: {
      enabled: boolean;
      /** Day types it follows. */
      afterDays: string[];
      seconds: number; restSeconds: number;
      startReps: number;
    };
    /** Daily steps goal. null = compare with your own 4-week average. */
    steps: { dailyGoal: number | null };
  };
  scorecard: {
    /** Lifting sessions planned per week. null = the average of the 4 weeks before, rounded. */
    plannedSessionsPerWeek: number | null;
    /** How many actions you can type for a week. */
    maxTypedActions: number;
  };
  recovery: {
    /** Tags you can tap on Today for the day or night before; Stats > Recovery shows what each one does. */
    dayTags: string[];
    baselineDays: number;
    weights: { hrv: number; restingHr: number; sleep: number };
    sleepTargetH: number;
    /** score = centre + scale * weighted z, clamped 0-100. Fitted to a commercial recovery score (15 Dec): an
     *  ordinary morning is about 58, and sleep has no weight (it has its own rules). */
    scoreCentre: number;
    scoreScale: number;
    shortSleepH: number;
    restScoreBelow: number;
    restRestingHrAbove: number | null;
    reduceHrvBelow: number | null;
    reduceRestingHrAboveMean: number;
    reduceClearRestingHrWithin: number;
    restAfterReduceMornings: number;
    /** A night under this many hours makes the verdict Rest (null = off). */
    restSleepBelowH: number | null;
  };
  lifestyle: { partyDaysPerMonth: number };
  /** Today's cards (idea 84): your order and the ones you hid. Empty = the default order, all shown. */
  today?: { order?: string[]; hidden?: string[]; /** Keep every card open instead of folding the quiet ones. */ open?: boolean };
  /** Progress: the numbers shown big on its overview (keys of data/metrics.ts). Empty = the default eight. */
  stats?: { pins?: string[] };
  /** Progress > Lab: your dashboards. Empty = three to start from. */
  lab?: { boards?: import('../rules/lab').Board[] };
  /** About you, for age- and sex-based norms (VO2max). Filled per user. */
  profile: { birthYear: number | null; sex: 'male' | 'female'; /** Your measured max heart rate; empty = worked out from age and your highest readings. */ hrMax?: number | null };
  /** Tips tab: thresholds of the science-based links (src/rules/links.ts). Sources are named there. */
  tips: {
    /** Changes made from a tip, checked four weeks later (rules/trials.ts). */
    trials?: import('../rules/trials').Trial[];
    /** g/kg body weight (Morton 2018); on a deficit, g/kg of lean mass (Helms 2014); per meal g/kg in `meals` meals (Schoenfeld & Aragon 2018). */
    protein: { floorPerKg: number; topPerKg: number; deficitPerKgLean: number; perMealPerKg: number; meals: number };
    /** Fibre g per 1000 kcal (Dietary Guidelines) and fat as % of kcal (DRI range starts at 20). */
    fibrePer1000Kcal: number;
    /** Salt a day at most, g (WHO: under 5 g). */
    saltMaxG?: number;
    fatMinPct: number;
    /** Health range floor (Paluch 2022), a change that counts, and walking cost (kcal per kg per 1000 steps). */
    steps: { healthMin: number; shiftSteps: number; kcalPerKgPer1000: number };
    /** 7-night average under this is flagged (AASM/SRS consensus: 7 h or more). */
    sleepMinH: number;
    /** Hard sets per muscle per week, and sessions per week per muscle (Pelland 2024, Schoenfeld 2016). */
    setsPerMuscle: { min: number; max: number };
    minTimesPerWeek: number;
    /** Strength balance: a muscle lags when this many % a month (and 1 robust SD) under the median muscle; changes for at most maxMuscles. */
    balance?: { minBehindPct: number; maxMuscles: number; /** A muscle giving a set to one behind keeps at least this many hard sets a week. */ donorMinSets?: number };
    /** Waist ÷ height kept under this (Ashwell 2012). */
    whtrMax: number;
    /** Weekly cardio, moderate-equivalent minutes (vigorous counts double, WHO 2020). */
    cardioMinutesPerWeek: number;
    /** Days without lifting after which the first session back has fewer sets. */
    breakDays: number;
    /** 7-day HRV this many SDs under normal + a stalled lift = deload (Plews 2013). */
    deloadHrvSd: number;
    /** Resting HR this many bpm over normal on this many mornings in a row, with a score under recovery.restScoreBelow + 10: ask about illness. */
    rhrRise: { bpm: number; mornings: number };
    /** Scale jump (kg over the 7-day clean average) explained as water when yesterday's salt or carbs were this many times your average. */
    water: { jumpKg: number; saltRatio: number; carbRatio: number };
    /** Creatine adds water in the first this many days. */
    creatineWaterDays: number;
    /** Score at or over `high` vs under `low`, for "your patterns". */
    patternScore: { high: number; low: number };
    /** "Not now" hides a tip for this many days. */
    snoozeDays: number;
  };
  /** Gamification (src/rules/game.ts). XP comes only from following the plan, never from doing more. */
  game: {
    /** Off hides the level card, XP bars, quests, tags and levels; XP keeps being worked out, so nothing is lost. */
    enabled: boolean;
    /** XP per item. A reduced session and a rest day the app asked for earn the full session XP. */
    xp: {
      session: number; restAsTold: number; foodOnTarget: number; protein: number; sleep: number; weighIn: number;
      creatine: number; fourByFour: number; sprint: number; checkin: number; quest: number; allQuests: number;
    };
    /** Most XP one day can give (check-ins and quests come on top). */
    dailyCap: number;
    /** Level n needs first + step * (n - 1) XP to reach level n + 1. */
    level: { first: number; step: number };
    /** A week is on plan with the planned sessions and food on target on this many days; this many sick or away days pause it. */
    streak: { foodDays: number; pauseDays: number };
    /** Streak shield: one free pass for every `everyWeeks` weeks on plan, at most `max` held. */
    shield: { everyWeeks: number; max: number };
    /** Chapter length in days (56 = 8 weeks, four check-ins). */
    chapterDays: number;
    /** Weekly quests (the check-in comes on top when one is due). */
    quests: { max: number };
    /** Exercise XP: sets done as planned, more reps (per rep, capped) or more weight than last time, a new best. */
    exercise: { session: number; perRep: number; repCap: number; weightUp: number; newBest: number; levelFirst: number; levelStep: number };
    /** One muscle level for every this many % of strength gained since the start date. */
    muscleLevelPct: number;
    /** Weeks older than this many days are kept as totals in gameBank (food and body data only reach back so far). */
    bankAfterDays: number;
  };
  /** This week's game line for the Monday notification, saved by the app when it opens (not edited by hand). */
  gameStatus: { week: string; level: number; streak: number; met: boolean; quests: string } | null;
  /** The last times the app froze on a phone, written by the freeze guard (lib/guard.ts), newest first. */
  freezes: { at: string; version: string; step: string; secs: number; fast: boolean; ended?: boolean }[];
  /** Closed weeks and earned badges, saved by the app (not edited by hand). */
  gameBank: { weeks: Record<string, { xp: number; onPlan: boolean | null; quests: number; ex: Record<string, number>; sessions?: number; bests?: number }>; badges: Record<string, string> };
  /** Morning and evening notifications (0020): what is on, when, and quiet hours. */
  notify: {
    morning: { on: boolean; time: string };
    evening: { on: boolean; time: string };
    weighIn: boolean;
    creatine: boolean;
    quiet: { on: boolean; from: string; to: string };
    /** Steps nudge (0021): at `time`, if steps are behind the day's goal pace. */
    steps?: { on: boolean; time: string };
  };
  /** What the app worked out the last time it opened, for the notifications (saved by the app, not edited by hand). */
  pushBrief: PushBrief | null;
  /** Water and caffeine (0020). */
  intake: {
    /** Water per kg of body weight per day, plus per hour of training. */
    waterMlPerKg: number;
    waterMlPerHourTraining: number;
    waterGlassMl: number;
    /** The second water button: your own bottle or big glass. */
    waterBottleMl: number;
    /** One tap of caffeine (mg), and how many hours before bedtime caffeine counts as late. */
    caffeineMg: number;
    caffeineCutoffH: number;
  };
  nutrition: {
    /** Meals in day order: key -> label, and the hour (0-24) each starts at, for the default meal. */
    meals: { key: string; label: string; fromHour: number }[];
    /** kcal per g of alcohol. */
    alcoholKcalPerG: number;
    /** The "vague" switch on an estimated day adds this % to the typed total. */
    vagueUpliftPct: number;
    /** A past day with food logged that was never finished counts as complete only from this many kcal; below it, it counts as "meals missing". */
    unfinishedMinKcal: number;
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
    /** Calorie cycling: training days get +plus kcal (carbs), rest days less, same weekly total. */
    cycling?: { on: boolean; plus: number };
    /** Week kitchen: a box's share of the day's calories, dishes per big cook, days a dish keeps in the fridge, and the meals that are boxes. */
    /** Vitamins and minerals a label doesn't list are borrowed from a similar generic food. false = only measured values. */
    microEstimates?: boolean;
    week: { dishShare: number; dishes: number; fridgeDays: number; dishMeals: string[] };
  };
  health: {
    /** Name of the iPhone Shortcut that the "Sync now" button runs. */
    shortcutName: string;
    /** What sends Health data: the iPhone Shortcut, or the Health Auto Export app (0.47.0, migration 0023). */
    via?: 'shortcut' | 'autoexport';
    /** Sleep counts only from sources whose name contains this (the database uses the same default). */
    sleepSourceContains: string;
  };
  /** Muscle groups used for exercises, stats and the body figure: key -> label. */
  muscles: Record<string, string>;
  /** The Claude coach (round 2). photos: let the coach see small copies of your progress photos (off by default). */
  coach?: { photos: boolean; askButtons: boolean };
}

/** What belongs to a way of splitting the week. */
export interface Split { rotation: string[]; notOnOrBeforeDay: string; afterDays: string[] }

export interface GateRule {
  /** Exercise name (matched case-insensitively) whose set 1 is checked. */
  exercise: string;
  /** absolute: reps thresholds; relative: reps short of that set's target. */
  mode: 'absolute' | 'relative';
  full: number;          // absolute: reps >= full; relative: short <= full
  allSetsTwoShort?: number; // absolute: reps >= this (and < full); relative: short <= this (and > full)
  goHome?: { exercise: string; mode: 'absolute' | 'relative'; threshold: number } | null;
}

export const DEFAULTS: Settings = {
  training: {
    restSeconds: 120,
    autoRestTimer: true,
    adaptiveRest: { enabled: true, minSeconds: 120, maxSeconds: 240 },
    usualDrop: false,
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
    noiseTrendDeltaKg: 1.5,
    noiseTrendWindowDays: 10,
    postTripNoisyWeighIns: 2,
    avgWindowDays: 7,
    minCleanForConfidence: 4,
    startDate: null,
    goalWeightKg: null,
    goalBy: null,
    checkinEveryDays: 14,
    weighRemindUntilHour: 12,
    checkin: {
      sites: [
        { key: 'neck', label: 'Neck' },
        { key: 'shoulders', label: 'Shoulders' },
        { key: 'chest', label: 'Chest' },
        { key: 'waist', label: 'Waist' },
        { key: 'biceps_relaxed', label: 'Biceps relaxed', side: 'left' },
        { key: 'biceps_flexed', label: 'Biceps flexed', side: 'left' },
        { key: 'forearm', label: 'Forearm', side: 'left' },
        { key: 'quad', label: 'Quad', side: 'left' },
        { key: 'calf', label: 'Calf', side: 'left' },
      ],
      poses: [
        { key: 'front_relaxed', label: 'Front, relaxed' },
        { key: 'front_flexed', label: 'Front, flexed' },
        { key: 'side_relaxed', label: 'Side, relaxed' },
        { key: 'side_flexed', label: 'Side, flexed' },
        { key: 'back_relaxed', label: 'Back, relaxed' },
        { key: 'back_flexed', label: 'Back, flexed' },
        { key: 'abs_flexed', label: 'Abs, flexed' },
      ],
      heightCm: null,
      waistReadings: 3,
      remindDaysBefore: 2,
      skipAfterDaysLate: 3,
    },
  },
  cardio: {
    goal: 'hold', goalSince: null,
    fourByFour: {
      warmupMin: 10, intervals: 4, hardMin: 4, easyMin: 3, cooldownMin: 5,
      startWatts: null, wattsStep: 5, hrBandAuto: true, hrBand: null, notOnOrBeforeDay: 'legs',
    },
    sprint: {
      enabled: false, afterDays: ['push', 'pull'], seconds: 30, restSeconds: 120,
      startReps: 4,
    },
    steps: { dailyGoal: null },
  },
  scorecard: { plannedSessionsPerWeek: null, maxTypedActions: 3 },
  recovery: {
    dayTags: ['Late caffeine', 'Late meal', 'Screens in bed', 'Stressful day', 'Sauna', 'Stretching'],
    baselineDays: 30,
    weights: { hrv: 0.55, restingHr: 0.45, sleep: 0 },
    sleepTargetH: 8,
    scoreCentre: 58,
    scoreScale: 29,
    shortSleepH: 7,
    restScoreBelow: 40,
    restRestingHrAbove: null,
    reduceHrvBelow: null,
    reduceRestingHrAboveMean: 3,
    reduceClearRestingHrWithin: 2,
    restAfterReduceMornings: 3,
    restSleepBelowH: 5,
  },
  lifestyle: { partyDaysPerMonth: 3 },
  profile: { birthYear: null, sex: 'male' },
  tips: {
    protein: { floorPerKg: 1.6, topPerKg: 2.2, deficitPerKgLean: 2.3, perMealPerKg: 0.4, meals: 4 },
    fibrePer1000Kcal: 14,
    saltMaxG: 5,
    fatMinPct: 20,
    steps: { healthMin: 8000, shiftSteps: 2000, kcalPerKgPer1000: 0.4 },
    sleepMinH: 7,
    setsPerMuscle: { min: 10, max: 20 },
    minTimesPerWeek: 2,
    balance: { minBehindPct: 1, maxMuscles: 2, donorMinSets: 4 },
    whtrMax: 0.5,
    cardioMinutesPerWeek: 150,
    breakDays: 7,
    deloadHrvSd: 0.5,
    rhrRise: { bpm: 5, mornings: 3 },
    water: { jumpKg: 0.5, saltRatio: 1.5, carbRatio: 1.4 },
    creatineWaterDays: 28,
    patternScore: { high: 60, low: 45 },
    snoozeDays: 7,
  },
  game: {
    enabled: true,
    xp: {
      session: 80, restAsTold: 80, foodOnTarget: 45, protein: 30, sleep: 30, weighIn: 10,
      creatine: 5, fourByFour: 40, sprint: 10, checkin: 150, quest: 50, allQuests: 100,
    },
    dailyCap: 250,
    level: { first: 500, step: 100 },
    streak: { foodDays: 5, pauseDays: 3 },
    shield: { everyWeeks: 8, max: 2 },
    chapterDays: 56,
    quests: { max: 4 },
    exercise: { session: 10, perRep: 2, repCap: 10, weightUp: 10, newBest: 20, levelFirst: 40, levelStep: 10 },
    muscleLevelPct: 5,
    bankAfterDays: 35,
  },
  gameStatus: null,
  freezes: [],
  gameBank: { weeks: {}, badges: {} },
  notify: {
    morning: { on: true, time: '09:00' },
    evening: { on: true, time: '22:00' },
    weighIn: true,
    creatine: true,
    quiet: { on: false, from: '23:30', to: '07:00' },
    steps: { on: false, time: '18:00' },
  },
  pushBrief: null,
  intake: { waterMlPerKg: 35, waterMlPerHourTraining: 500, waterGlassMl: 250, waterBottleMl: 500, caffeineMg: 80, caffeineCutoffH: 8 },
  nutrition: {
    meals: [
      { key: 'breakfast', label: 'Breakfast', fromHour: 0 },
      { key: 'lunch', label: 'Lunch', fromHour: 11 },
      { key: 'dinner', label: 'Dinner', fromHour: 17 },
      { key: 'snacks', label: 'Snacks', fromHour: 24 },
    ],
    alcoholKcalPerG: 7,
    vagueUpliftPct: 15,
    unfinishedMinKcal: 1200,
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
    cycling: { on: false, plus: 200 },
    microEstimates: true,
    week: { dishShare: 0.28, dishes: 3, fridgeDays: 3, dishMeals: ['lunch', 'dinner'] },
  },
  health: { shortcutName: 'Gym Health Sync', sleepSourceContains: 'watch', via: 'shortcut' },
  coach: { photos: false, askButtons: true },
  muscles: {
    chest: 'Chest', front_delts: 'Front delts', side_delts: 'Side delts', rear_delts: 'Rear delts',
    triceps: 'Triceps', biceps: 'Biceps', forearms: 'Forearms', upper_back: 'Upper back', lats: 'Lats',
    lower_back: 'Lower back', abs: 'Abs and obliques', glutes: 'Glutes', quads: 'Quads',
    hamstrings: 'Hamstrings', adductors: 'Adductors', calves: 'Calves',
  },
};
