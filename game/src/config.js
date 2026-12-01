// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to the window, so no rule below depends on the screen size.
// All values are the DESIGN Appendix constants for PETRICHOR — The Rain Gardener.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Seconds of play per day, then the day ends on its own (or early with E). */
export const DAY_SECONDS = 24;

/** One year is 28 days: 4 seasons of 7 days. */
export const DAYS_PER_SEASON = 7;
export const SEASON_COUNT = 4;
export const TOTAL_DAYS = 28;

export const SEASONS = [
  { name: 'SPRING', color: '#7ec850' },
  { name: 'SUMMER', color: '#e8b93c' },
  { name: 'AUTUMN', color: '#e07840' },
  { name: 'WINTER', color: '#9fc3e8' },
];

/** 12 beds, 4 columns x 3 rows. The seed panel (x 24..164) leaves a 12 px gap to the grid. */
export const BEDS = { cols: 4, rows: 3, width: 220, height: 130, gap: 16, x: 176, y: 150 };
export const BED_COUNT = 12;

export const PLAYER = { radius: 22, speed: 420 };

export const WATER = {
  tankMax: 150,
  costPerSecond: 12,
  moisturePerSecond: 30,
  moistureMax: 100,
  dawnRefill: 60,
  rainTankBonus: 40,
  rainBedBonus: 40,
};

export const MOISTURE = {
  growMin: 20,
  drownAbove: 90,
  fallSunny: 20,
  fallCloudy: 12,
  fallRain: 0,
  fallFrost: 12,
  frostGrowMin: 50,
};

export const COINS = { start: 4 };

/**
 * Four crops. growthPoints = growth points needed to reach stage 4 (ready);
 * points = score on harvest; coins = coins on harvest; loves = seasons at full speed;
 * seedStart = seeds owned at day 1; shopPrice = dawn shop price in coins.
 * Stage = 4 iff pointsEarned >= growthPoints, else 1 + floor(pointsEarned / growthPoints * 3).
 */
export const CROPS = {
  sunpetal: { growthPoints: 2, points: 10, coins: 2, loves: [0, 1], seedStart: 4, shopPrice: 1, label: 'Sunpetal', key: '1' },
  frostberry: { growthPoints: 3, points: 25, coins: 4, loves: [2, 3], seedStart: 2, shopPrice: 2, label: 'Frostberry', key: '2' },
  moonmelon: { growthPoints: 4, points: 40, coins: 6, loves: [1, 2], seedStart: 1, shopPrice: 3, label: 'Moonmelon', key: '3' },
  emberpumpkin: { growthPoints: 5, points: 60, coins: 10, loves: [3, 0], seedStart: 0, shopPrice: 5, label: 'Emberpumpkin', key: '4', glow: true },
};
export const CROP_ORDER = ['sunpetal', 'frostberry', 'moonmelon', 'emberpumpkin'];

export const GROWTH_PER_DAY = { inSeason: 1, outOfSeason: 0.5 };

export const WEEDS = {
  spawnChancePerDawn: 0.35,
  youngDays: 1,
  spreadAfterDays: 2,
  spreadAfterRainDays: 1,
  stealPerDay: 10,
  pullPoints: 2,
};

/** Weather shares. Frost is winter-only; outside winter its share becomes cloudy. */
export const WEATHER = {
  sunny: 0.6,
  cloudy: 0.2,
  rain: 0.15,
  frost: 0.05,
  cloudyOutsideWinter: 0.25,
};
export const WEATHER_ORDER = ['sunny', 'cloudy', 'rain', 'frost'];

export const COMBO = { multiplierPerCombo: 0.1, multiplierCap: 2 };

export const PERFECT_DAY = { points: 50 };
export const SEASON_BONUS = { pointsPerSeason: 30, minHarvests: 3 };

/** Withered crops in total before the garden falls into neglect. */
export const WITHERED_MAX = 6;

/** How many falling things can exist at once; the pool is allocated once, at boot. */
export const POOL_SIZE = 64;
export const PARTICLE_POOL = 96;

/** Palette: exact hex from DESIGN section 6. Purple is the weed only; gold is score/harvest. */
export const PALETTE = {
  backdrop: '#0b120c',
  field: '#1c2b1e',
  fieldBottom: '#16241a',
  soil: '#6b4a2f',
  soilBorder: '#4a3220',
  grid: '#2a3d2c',
  hat: '#e8c85a',
  apron: '#2e7d4f',
  skin: '#e8b98a',
  can: '#c9a227',
  water: '#4fc3f7',
  sunpetalPetal: '#ffd94d',
  sunpetalCentre: '#e07840',
  frostberryBerry: '#9fc3e8',
  frostberryStem: '#5a8fc9',
  moonmelonRind: '#cfe8a8',
  moonmelonStripe: '#8fbf6f',
  emberpumpkinBody: '#e07840',
  emberpumpkinRidge: '#8f4a1d',
  weed: '#7b4fd0',
  weedSpike: '#4a2d85',
  withered: '#8a6a45',
  sprout: '#7ec850',
  rain: '#9fc3e8',
  tankLow: '#ffb020',
  text: '#f2f5f9',
  muted: '#8b93a3',
  gold: '#ffd166',
  red: '#ff5a5a',
  panel: '#1c2b22',
  panelBorder: '#2e4a35',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'petrichor.best';
export const MUTE_KEY = 'petrichor.muted';
