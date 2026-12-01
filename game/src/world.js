// The game's rules and state, with no drawing and no browser in it: WREN the gardener, 12 beds,
// four crops on different schedules, a shared water tank, weeds that spread, a coin economy
// separate from score, a 28-day calendar of four seasons, and the Harvest Festival at day 28.
// step() advances one fixed step and returns what happened as bit flags, so the caller can
// react without the world knowing about screens or sound. Nothing here allocates after
// createWorld returns. All randomness flows through the seeded random passed in.
import {
  BEDS, BED_COUNT, COMBO, COINS, CROPS, CROP_ORDER, DAY_SECONDS, FIELD, GROWTH_PER_DAY,
  MOISTURE, PARTICLE_POOL, PERFECT_DAY, PLAYER, SEASON_BONUS, SEASONS,
  TOTAL_DAYS, WATER, WEATHER, WEEDS, WITHERED_MAX,
} from './config.js';
import { createRandom } from './random.js';

export const EVENT_PLANT = 1;
export const EVENT_WATER = 2;
export const EVENT_HARVEST = 4;
export const EVENT_WEED = 8;
export const EVENT_WITHER = 16;
export const EVENT_DAY_END = 32;
export const EVENT_SEASON = 64;
export const EVENT_FESTIVAL = 128;
export const EVENT_NEGLECT = 256;

/** Dawn shop panel geometry, shared with the renderer so clicks land on the rows drawn. */
export const SHOP_PANEL = { x: 430, y: 516, width: 420, height: 120, rowTop: 28, rowHeight: 44, rowGap: 4 };

/** How close WREN must stand to a bed to water it (the can only reaches so far). */
const WATER_REACH = 300;

function seasonOf(day) {
  return Math.min(SEASONS.length - 1, Math.floor((day - 1) / 7));
}

function bedCentre(index) {
  const col = index % BEDS.cols;
  const row = Math.floor(index / BEDS.cols);
  return {
    x: BEDS.x + col * (BEDS.width + BEDS.gap) + BEDS.width / 2,
    y: BEDS.y + row * (BEDS.height + BEDS.gap) + BEDS.height / 2,
  };
}

function adjacentBeds(index) {
  const col = index % BEDS.cols;
  const row = Math.floor(index / BEDS.cols);
  const found = [];
  if (col > 0) found.push(index - 1);
  if (col < BEDS.cols - 1) found.push(index + 1);
  if (row > 0) found.push(index - BEDS.cols);
  if (row < BEDS.rows - 1) found.push(index + BEDS.cols);
  return found;
}

/** Stage 4 (ready) only when points earned reach the crop's need; else 1 + floor share of 3. */
export function cropStageOf(crop) {
  const needed = CROPS[crop.kind].growthPoints;
  if (crop.points >= needed) return 4;
  return 1 + Math.floor((crop.points / needed) * 3);
}

export function createWorld(random, seed) {
  const player = { x: FIELD.width / 2, y: 620, radius: PLAYER.radius };
  const beds = [];
  for (let index = 0; index < BED_COUNT; index += 1) {
    const centre = bedCentre(index);
    beds.push({
      x: centre.x - BEDS.width / 2,
      y: centre.y - BEDS.height / 2,
      width: BEDS.width,
      height: BEDS.height,
      moisture: 30,
      crop: null,
      weed: null,
      wateredToday: false,
    });
  }
  const particles = [];
  for (let index = 0; index < PARTICLE_POOL; index += 1) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: '#ffffff', size: 3 });
  }
  const state = {
    player,
    beds,
    particles,
    floaters: [],
    tank: WATER.tankMax,
    day: 1,
    seasonIndex: 0,
    weather: 'sunny',
    tomorrowWeather: 'cloudy',
    score: 0,
    combo: 0,
    coins: COINS.start,
    seeds: {},
    selectedSeed: 0,
    harvestCounts: {},
    harvestedTotal: 0,
    harvestedToday: 0,
    harvestedThisSeason: 0,
    withered: 0,
    dayTimer: DAY_SECONDS,
    shopOpen: false,
    shopTimer: 0,
    shopOffers: [],
    banner: { title: '', sub: '', timer: 0 },
    waterArc: { active: false, fromX: 0, fromY: 0, toX: 0, toY: 0 },
    watering: false,
    elapsed: 0,
    over: null,
    muted: false,
  };
  for (const kind of CROP_ORDER) {
    state.seeds[kind] = CROPS[kind].seedStart;
    state.harvestCounts[kind] = 0;
  }

  let dropletTimer = 0;

  function multiplier() {
    return Math.min(COMBO.multiplierCap, 1 + state.combo * COMBO.multiplierPerCombo);
  }

  function freeParticle() {
    for (let index = 0; index < particles.length; index += 1) {
      if (!particles[index].active) return particles[index];
    }
    return null;
  }

  function spawnBurst(x, y, color, count, speed) {
    for (let index = 0; index < count; index += 1) {
      const particle = freeParticle();
      if (particle === null) return;
      const angle = random() * Math.PI * 2;
      const push = speed * (0.4 + random() * 0.6);
      particle.active = true;
      particle.x = x;
      particle.y = y;
      particle.vx = Math.cos(angle) * push;
      particle.vy = Math.sin(angle) * push - 40;
      particle.life = 0.4;
      particle.maxLife = 0.4;
      particle.color = color;
      particle.size = 3 + random() * 2;
    }
  }

  function addFloater(x, y, text, color) {
    state.floaters.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
    if (state.floaters.length > 12) state.floaters.shift();
  }

  function weedCount() {
    let count = 0;
    for (const bed of beds) if (bed.weed !== null) count += 1;
    return count;
  }

  function drawWeatherForDay(day) {
    const roll = random();
    const winter = seasonOf(day) === 3;
    if (winter) {
      if (roll < WEATHER.sunny) return 'sunny';
      if (roll < WEATHER.sunny + WEATHER.cloudy) return 'cloudy';
      if (roll < WEATHER.sunny + WEATHER.cloudy + WEATHER.rain) return 'rain';
      return 'frost';
    }
    if (roll < WEATHER.sunny) return 'sunny';
    if (roll < WEATHER.sunny + WEATHER.cloudyOutsideWinter) return 'cloudy';
    return 'rain';
  }

  function weatherLine(weather) {
    if (weather === 'rain') return 'RAIN TODAY · TANKS +40';
    if (weather === 'frost') return 'FROST TODAY · GROWTH NEEDS WATER OVER 50';
    if (weather === 'cloudy') return 'CLOUDY TODAY';
    return 'SUNNY TODAY';
  }

  function witherCrop(bed, reason) {
    bed.crop.withered = true;
    bed.crop.dryDays = 0;
    state.withered += 1;
    const centre = { x: bed.x + bed.width / 2, y: bed.y + bed.height / 2 };
    addFloater(centre.x, centre.y - 20, reason === 'drown' ? 'DROWNED' : 'WITHERED', '#ff5a5a');
    spawnBurst(centre.x, centre.y, '#8a6a45', 6, 60);
  }

  /** The dawn sequence: growth, moisture fall, weeds, bonuses, new weather, refill, shop. */
  function endDay() {
    let events = 0;
    const todayWeather = state.weather;
    const todaySeason = state.seasonIndex;

    for (const bed of beds) {
      const crop = bed.crop;
      if (crop !== null && !crop.withered) {
        if (bed.moisture > MOISTURE.drownAbove) {
          witherCrop(bed, 'drown');
          events |= EVENT_WITHER;
        } else if (bed.moisture < MOISTURE.growMin) {
          crop.dryDays += 1;
          if (crop.dryDays >= 2) {
            witherCrop(bed, 'dry');
            events |= EVENT_WITHER;
          }
        } else {
          crop.dryDays = 0;
          const inSeason = CROPS[crop.kind].loves.indexOf(todaySeason) !== -1;
          const frostBlock = todayWeather === 'frost' && bed.moisture <= MOISTURE.frostGrowMin;
          if (!frostBlock) {
            const gain = inSeason ? GROWTH_PER_DAY.inSeason : GROWTH_PER_DAY.outOfSeason;
            crop.points = Math.min(CROPS[crop.kind].growthPoints, crop.points + gain);
          }
        }
      }
    }

    // Weeds age, steal moisture once mature, and spread to one neighbouring bed.
    const spreaders = [];
    for (let index = 0; index < beds.length; index += 1) {
      const bed = beds[index];
      if (bed.weed === null) continue;
      if (bed.weed.mature) bed.moisture = Math.max(0, bed.moisture - WEEDS.stealPerDay);
      bed.weed.age += 1;
      const spreadAfter = todayWeather === 'rain' ? WEEDS.spreadAfterRainDays : WEEDS.spreadAfterDays;
      if (bed.weed.age >= spreadAfter && !bed.weed.mature) {
        bed.weed.mature = true;
        spreaders.push(index);
      }
    }
    for (const index of spreaders) {
      const targets = adjacentBeds(index).filter((near) => beds[near].weed === null);
      if (targets.length === 0) continue;
      const target = targets[Math.floor(random() * targets.length)];
      beds[target].weed = { age: 0, mature: false };
      const centre = bedCentre(target);
      addFloater(centre.x, centre.y - 20, 'WEED SPREADING!', '#7b4fd0');
    }

    // Moisture falls with today's weather; rain waters every bed and the tank instead.
    for (const bed of beds) {
      if (todayWeather === 'rain') {
        bed.moisture = Math.min(WATER.moistureMax, bed.moisture + WATER.rainBedBonus);
      } else if (todayWeather === 'sunny') {
        bed.moisture = Math.max(0, bed.moisture - MOISTURE.fallSunny);
      } else if (todayWeather === 'cloudy') {
        bed.moisture = Math.max(0, bed.moisture - MOISTURE.fallCloudy);
      } else {
        bed.moisture = Math.max(0, bed.moisture - MOISTURE.fallFrost);
      }
    }
    if (todayWeather === 'rain') {
      state.tank = Math.min(WATER.tankMax, state.tank + WATER.rainTankBonus);
    }

    // New weeds sprout on watered beds (moisture at least 20 after the fall).
    for (const bed of beds) {
      if (bed.weed === null && bed.moisture >= MOISTURE.growMin && random() < WEEDS.spawnChancePerDawn) {
        bed.weed = { age: 0, mature: false };
      }
    }

    // Perfect day: every planted bed watered, at least 2 harvested, no weed left on the field.
    let planted = 0;
    let wateredAll = true;
    for (const bed of beds) {
      if (bed.crop !== null && !bed.crop.withered) {
        planted += 1;
        if (!bed.wateredToday) wateredAll = false;
      }
    }
    if (planted > 0 && wateredAll && state.harvestedToday >= 2 && weedCount() === 0) {
      state.score += PERFECT_DAY.points;
      addFloater(FIELD.width / 2, 340, 'PERFECT DAY +' + PERFECT_DAY.points, '#ffd166');
    }

    // Season bonus at the end of each season week, when the season paid off.
    let seasonBonus = 0;
    if (state.day % 7 === 0 && state.harvestedThisSeason >= SEASON_BONUS.minHarvests) {
      seasonBonus = SEASON_BONUS.pointsPerSeason * (state.day / 7);
      state.score += seasonBonus;
      addFloater(FIELD.width / 2, 380, 'SEASON BONUS +' + seasonBonus, '#ffd166');
    }

    state.combo = 0;
    state.harvestedToday = 0;
    if (state.day % 7 === 0) state.harvestedThisSeason = 0;
    for (const bed of beds) bed.wateredToday = false;

    state.day += 1;
    if (state.day > TOTAL_DAYS) {
      state.over = 'festival';
      events |= EVENT_DAY_END | EVENT_FESTIVAL;
      return events;
    }

    const nextSeason = seasonOf(state.day);
    const seasonChanged = nextSeason !== todaySeason;
    state.seasonIndex = nextSeason;
    state.weather = state.tomorrowWeather;
    state.tomorrowWeather = state.day + 1 <= TOTAL_DAYS ? drawWeatherForDay(state.day + 1) : state.weather;
    state.tank = Math.min(WATER.tankMax, state.tank + WATER.dawnRefill);
    state.dayTimer = DAY_SECONDS;

    // The dawn seed shop: 2 random kinds, 3 units each, open 5 s while the day timer pauses.
    const firstKind = CROP_ORDER[Math.floor(random() * CROP_ORDER.length)];
    let secondKind = CROP_ORDER[Math.floor(random() * CROP_ORDER.length)];
    while (secondKind === firstKind) secondKind = CROP_ORDER[Math.floor(random() * CROP_ORDER.length)];
    state.shopOffers = [
      { kind: firstKind, price: CROPS[firstKind].shopPrice, units: 3 },
      { kind: secondKind, price: CROPS[secondKind].shopPrice, units: 3 },
    ];
    state.shopOpen = true;
    state.shopTimer = 5;

    state.banner = {
      title: 'DAY ' + state.day + ' — ' + SEASONS[nextSeason].name,
      sub: weatherLine(state.weather) + (seasonBonus > 0 ? ' · SEASON BONUS +' + seasonBonus : ''),
      timer: 1.2,
    };

    events |= EVENT_DAY_END;
    if (seasonChanged) events |= EVENT_SEASON;
    if (state.withered >= WITHERED_MAX) {
      state.over = 'neglect';
      events |= EVENT_NEGLECT;
    }
    return events;
  }

  /** Title backdrop garden: 3 beds at stages 1-3, one weed, WREN idle in the middle. */
  function reset() {
    player.x = FIELD.width / 2;
    player.y = 620;
    for (const bed of beds) {
      bed.moisture = 60;
      bed.crop = null;
      bed.weed = null;
      bed.wateredToday = false;
    }
    // Demo beds sit where the title panel (x 320..960, y 170..550) does not cover them, so the
    // cover shows all three stages plus a weed around the panel's edges.
    beds[0].crop = { kind: 'sunpetal', points: 0, dryDays: 0, withered: false };
    beds[3].crop = { kind: 'frostberry', points: 1, dryDays: 0, withered: false };
    beds[8].crop = { kind: 'moonmelon', points: 3, dryDays: 0, withered: false };
    beds[11].weed = { age: 0, mature: false };
    state.tank = WATER.tankMax;
    state.day = 1;
    state.seasonIndex = 0;
    state.weather = 'sunny';
    state.tomorrowWeather = 'cloudy';
    state.score = 0;
    state.combo = 0;
    state.coins = COINS.start;
    for (const kind of CROP_ORDER) {
      state.seeds[kind] = CROPS[kind].seedStart;
      state.harvestCounts[kind] = 0;
    }
    state.selectedSeed = 0;
    state.harvestedTotal = 0;
    state.harvestedToday = 0;
    state.harvestedThisSeason = 0;
    state.withered = 0;
    state.dayTimer = DAY_SECONDS;
    state.shopOpen = false;
    state.shopTimer = 0;
    state.shopOffers = [];
    state.banner = { title: '', sub: '', timer: 0 };
    state.floaters = [];
    state.waterArc.active = false;
    state.watering = false;
    state.elapsed = 0;
    state.over = null;
    for (const particle of particles) particle.active = false;
  }

  /** A fresh year to play: empty beds, starting seeds and coins, weather drawn for day 1. */
  function resetPlay() {
    reset();
    // Restart the shared random stream from the same seed, so a second staging pass
    // replays exactly the weather and draws of the first pass.
    random = createRandom(seed);
    for (const bed of beds) {
      bed.moisture = 30;
      bed.crop = null;
      bed.weed = null;
    }
    state.weather = drawWeatherForDay(1);
    state.tomorrowWeather = drawWeatherForDay(2);
  }

  function bedAt(x, y) {
    for (let index = 0; index < beds.length; index += 1) {
      const bed = beds[index];
      if (x >= bed.x && x <= bed.x + bed.width && y >= bed.y && y <= bed.y + bed.height) return index;
    }
    return -1;
  }

  function plantSeed(index, kind) {
    const bed = beds[index];
    if (bed.crop !== null || bed.weed !== null || state.seeds[kind] <= 0) return false;
    bed.crop = { kind, points: 0, dryDays: 0, withered: false };
    state.seeds[kind] -= 1;
    const centre = bedCentre(index);
    spawnBurst(centre.x, centre.y, '#7ec850', 6, 70);
    return true;
  }

  function harvestBed(index) {
    const bed = beds[index];
    const crop = bed.crop;
    if (crop === null || crop.withered || cropStageOf(crop) !== 4) return 0;
    state.combo += 1;
    const gained = Math.round(CROPS[crop.kind].points * multiplier());
    state.score += gained;
    state.coins += CROPS[crop.kind].coins;
    state.seeds[crop.kind] += 1;
    state.harvestCounts[crop.kind] += 1;
    state.harvestedTotal += 1;
    state.harvestedToday += 1;
    state.harvestedThisSeason += 1;
    const centre = bedCentre(index);
    addFloater(centre.x, centre.y - 30, '+' + gained, '#ffd166');
    spawnBurst(centre.x, centre.y, '#ffd166', 8, 90);
    bed.crop = null;
    return gained;
  }

  function pullWeed(index) {
    const bed = beds[index];
    if (bed.weed === null) return false;
    bed.weed = null;
    state.score += WEEDS.pullPoints;
    const centre = bedCentre(index);
    addFloater(centre.x, centre.y - 30, '+' + WEEDS.pullPoints, '#7b4fd0');
    spawnBurst(centre.x, centre.y, '#7b4fd0', 6, 80);
    return true;
  }

  /**
   * One click on the field: buy from the dawn shop when it is open, else the bed under the
   * cursor does its context action — pull a weed, harvest a ready crop, clear a withered one,
   * or plant the selected seed on an empty bed.
   */
  function clickAt(x, y) {
    if (state.shopOpen) {
      for (let row = 0; row < state.shopOffers.length; row += 1) {
        const rowY = SHOP_PANEL.y + SHOP_PANEL.rowTop + row * (SHOP_PANEL.rowHeight + SHOP_PANEL.rowGap);
        if (x >= SHOP_PANEL.x && x <= SHOP_PANEL.x + SHOP_PANEL.width && y >= rowY && y <= rowY + SHOP_PANEL.rowHeight) {
          buyShop(row);
          return 0;
        }
      }
    }
    const index = bedAt(x, y);
    if (index < 0) return 0;
    const bed = beds[index];
    if (bed.weed !== null) {
      if (pullWeed(index)) return EVENT_WEED;
      return 0;
    }
    if (bed.crop !== null && bed.crop.withered) {
      bed.crop = null;
      const centre = bedCentre(index);
      spawnBurst(centre.x, centre.y, '#8a6a45', 6, 60);
      return 0;
    }
    if (bed.crop !== null && cropStageOf(bed.crop) === 4) {
      return harvestBed(index) > 0 ? EVENT_HARVEST : 0;
    }
    if (bed.crop === null) {
      const kind = CROP_ORDER[state.selectedSeed];
      if (plantSeed(index, kind)) return EVENT_PLANT;
    }
    return 0;
  }

  function buyShop(row) {
    const offer = state.shopOffers[row];
    if (!offer || offer.units <= 0 || state.coins < offer.price) return false;
    state.coins -= offer.price;
    state.seeds[offer.kind] += 1;
    offer.units -= 1;
    return true;
  }

  function selectSeed(index) {
    if (index >= 0 && index < CROP_ORDER.length) state.selectedSeed = index;
  }

  function nearestBedCentre(x, y) {
    let best = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < beds.length; index += 1) {
      const centre = bedCentre(index);
      const dx = centre.x - x;
      const dy = centre.y - y;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return bedCentre(best);
  }

  /** End the day early (E). Ignored while the dawn shop is open or the year is over. */
  function endDayRequest() {
    if (state.shopOpen || state.over !== null) return 0;
    return endDay();
  }

  function waterBed(bed, dt) {
    if (state.tank <= 0) return false;
    const wanted = WATER.costPerSecond * dt;
    const spent = Math.min(wanted, state.tank);
    state.tank -= spent;
    bed.moisture = Math.min(WATER.moistureMax, bed.moisture + (WATER.moisturePerSecond * dt * spent) / wanted);
    bed.wateredToday = true;
    return true;
  }

  /**
   * One fixed step. `move` is a {x, y} unit vector (0, 0) to stand still; `water` is the field
   * point to water (cursor, or the nearest bed for SPACE) or null when nothing is held. With
   * `harmless` set (the title screen's backdrop) the garden only animates: nothing grows,
   * nothing scores, the day never ends.
   */
  function step(dt, move, water, harmless) {
    let events = 0;
    state.elapsed += dt;
    if (state.banner.timer > 0) state.banner.timer = Math.max(0, state.banner.timer - dt);
    for (let index = state.floaters.length - 1; index >= 0; index -= 1) {
      const floater = state.floaters[index];
      floater.life -= dt;
      floater.y -= (40 / 0.9) * dt;
      if (floater.life <= 0) state.floaters.splice(index, 1);
    }
    for (const particle of particles) {
      if (!particle.active) continue;
      particle.life -= dt;
      if (particle.life <= 0) {
        particle.active = false;
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 200 * dt;
    }
    if (harmless || state.over !== null) {
      state.watering = false;
      state.waterArc.active = false;
      return events;
    }

    player.x = Math.min(FIELD.width - player.radius, Math.max(player.radius, player.x + move.x * PLAYER.speed * dt));
    player.y = Math.min(700, Math.max(120, player.y + move.y * PLAYER.speed * dt));

    if (state.shopOpen) {
      state.shopTimer -= dt;
      if (state.shopTimer <= 0) state.shopOpen = false;
    } else {
      state.dayTimer -= dt;
      if (state.dayTimer <= 0) events |= endDay();
    }

    state.watering = false;
    state.waterArc.active = false;
    if (water !== null && !state.shopOpen && state.over === null) {
      const index = bedAt(water.x, water.y);
      if (index >= 0) {
        const bed = beds[index];
        const centre = bedCentre(index);
        const dx = centre.x - player.x;
        const dy = centre.y - player.y;
        const reach = Math.sqrt(dx * dx + dy * dy);
        if (bed.crop !== null && !bed.crop.withered && reach <= WATER_REACH) {
          if (waterBed(bed, dt)) {
            state.watering = true;
            const length = Math.max(1, Math.sqrt(dx * dx + dy * dy));
            state.waterArc = {
              active: true,
              fromX: player.x + (dx / length) * (player.radius + 6),
              fromY: player.y - 8 + (dy / length) * (player.radius + 6),
              toX: centre.x,
              toY: centre.y,
            };
            events |= EVENT_WATER;
            dropletTimer -= dt;
            if (dropletTimer <= 0) {
              dropletTimer += 0.05;
              const droplet = freeParticle();
              if (droplet !== null) {
                droplet.active = true;
                droplet.x = (state.waterArc.fromX + state.waterArc.toX) / 2 + (random() - 0.5) * 20;
                droplet.y = (state.waterArc.fromY + state.waterArc.toY) / 2 + (random() - 0.5) * 10;
                droplet.vx = (random() - 0.5) * 40;
                droplet.vy = 60 + random() * 40;
                droplet.life = 0.4;
                droplet.maxLife = 0.4;
                droplet.color = '#4fc3f7';
                droplet.size = 2 + random() * 2;
              }
            }
          }
        }
      }
    }
    if (!state.watering) dropletTimer = 0;
    return events;
  }

  return {
    state,
    reset,
    resetPlay,
    step,
    clickAt,
    buyShop,
    selectSeed,
    endDayRequest,
    bedAt,
    nearestBedCentre,
    cropStageOf,
    multiplier,
    weedCount,
    seasonOf,
  };
}
