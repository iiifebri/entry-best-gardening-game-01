// The screenshot scenes behind ?shot=start|play|action|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by a simple autopilot (weeds
// first, then harvest what is ready, plant the best in-season seed on empty beds, water the
// driest planted bed, end the day when the work is done), so the frame is what a short game
// really looks like and the same seed always gives the same frame. The action shot runs two
// passes: pass 1 records every step on autumn rain days with its combo, watering state,
// mature-bed count and weed count, then picks the highest-combo frame among those showing
// a dense garden (>= 4 beds at stage >= 2) with a weed standing; pass 2 re-simulates from
// the same seed and stops at that step (same seed gives the same frames). Staged weeds are
// planted after each pass stops, identically in both passes, so the frame always shows them.
import { CROPS, CROP_ORDER, STEP } from './config.js';
import { EVENT_FESTIVAL, EVENT_NEGLECT, cropStageOf } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 5;
const PLAY_DAY = 3;
const END_LIMIT_SECONDS = 700;
const MOISTURE_TARGET = 22;
const TANK_CHECK = 5;

/**
 * Deterministic staged weeds for a shot frame (QC MAYOR 1): plant weeds in exactly
 * the shape the natural dawn spawn makes in world.js (`{ age: 0, mature: false }`)
 * on the given beds, AFTER the autopilot run has stopped. Planting them any
 * earlier would not survive: the autopilot pulls every weed while `leaveWeeds`
 * is still 0 (play: before day 3, action: before day 14), and moving `leaveFromDay`
 * earlier would change the whole simulated run (moisture steal, spread draws,
 * score/combo) that QC already verified. Planting after the run changes nothing
 * in the simulation, uses no randomness, and is identical in both passes, so
 * pass 2 still replays pass 1 and the returned frame always shows the weeds.
 * Beds 8 and 11 are the bottom row, one at each end, empty under the 8-bed cap, clear of the DAWN SHOP panel (bed 10 sits under it).
 */
function plantStagedWeeds(world, indices) {
  for (const index of indices) {
    world.state.beds[index].weed = { age: 0, mature: false };
  }
}

/** Beds holding a live crop at growth stage 2 or later (DESIGN section 5 money-shot). */
function matureBedCount(world) {
  let count = 0;
  for (const bed of world.state.beds) {
    if (bed.crop !== null && !bed.crop.withered && cropStageOf(bed.crop) >= 2) count += 1;
  }
  return count;
}

/** The seed kind with seeds to spare that the season loves most (highest points first). */
function pickSeedKind(state) {
  let best = null;
  for (const kind of CROP_ORDER) {
    if (state.seeds[kind] <= 0) continue;
    const loves = CROPS[kind].loves.indexOf(state.seasonIndex) !== -1;
    if (best === null) {
      best = kind;
      continue;
    }
    const bestLoves = CROPS[best].loves.indexOf(state.seasonIndex) !== -1;
    if (loves && !bestLoves) best = kind;
    else if (loves === bestLoves && CROPS[kind].points > CROPS[best].points) best = kind;
  }
  return best;
}

function bedCentreOf(world, index) {
  const bed = world.state.beds[index];
  return { x: bed.x + bed.width / 2, y: bed.y + bed.height / 2 };
}

function moveToward(world, target) {
  const player = world.state.player;
  const dx = target.x - player.x;
  const dy = target.y - player.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance < 8) return { x: 0, y: 0 };
  return { x: dx / distance, y: dy / distance };
}

/**
 * One autopilot step: buy from the dawn shop, clear withered crops, pull weeds (leaving
 * `opts.leaveWeeds` standing from `opts.leaveFromDay` so the shot shows them, lone weeds
 * first so an adjacent pair survives), harvest what is ready, plant the best seed on an
 * empty bed (at most `opts.maxBeds` beds, never a slow out-of-season kind into a forecast
 * rain pair, never into a bed wetter than 50 on a rain day), then water the driest planted
 * bed up to MOISTURE_TARGET — except on a rain pair (today rain and tomorrow rain), when
 * the rain does the watering and the pilot holds off so the beds do not drown. Returns the
 * move vector, the water point (or null), and whether the day's work is done.
 */
function autopilotStep(world, opts) {
  const state = world.state;
  const rainPair = state.weather === 'rain' && state.tomorrowWeather === 'rain';
  const leaveWeeds = state.day >= opts.leaveFromDay ? opts.leaveWeeds : 0;
  if (state.shopOpen) {
    for (let row = 0; row < state.shopOffers.length; row += 1) {
      const offer = state.shopOffers[row];
      if (offer.units > 0 && state.coins >= offer.price) world.buyShop(row);
    }
  }
  if (world.weedCount() > leaveWeeds) {
    let target = -1;
    for (let index = 0; index < state.beds.length; index += 1) {
      if (state.beds[index].weed === null) continue;
      if (target < 0) target = index;
      // BEDS grid is 4 cols x 3 rows (DESIGN Appendix): pull a lone weed first so an
      // adjacent pair stays standing for the shot; if every weed has a neighbour, pull
      // the first one found.
      const col = index % 4;
      const row = Math.floor(index / 4);
      const near = [];
      if (col > 0) near.push(index - 1);
      if (col < 3) near.push(index + 1);
      if (row > 0) near.push(index - 4);
      if (row < 2) near.push(index + 4);
      let paired = false;
      for (const n of near) if (state.beds[n].weed !== null) paired = true;
      if (!paired) { target = index; break; }
    }
    if (target >= 0) {
      world.clickAt(bedCentreOf(world, target).x, bedCentreOf(world, target).y);
      return { move: { x: 0, y: 0 }, water: null, endDay: false };
    }
  }
  for (let index = 0; index < state.beds.length; index += 1) {
    const bed = state.beds[index];
    if (bed.crop !== null && bed.crop.withered) {
      world.clickAt(bedCentreOf(world, index).x, bedCentreOf(world, index).y);
      return { move: { x: 0, y: 0 }, water: null, endDay: false };
    }
  }
  for (let index = 0; index < state.beds.length; index += 1) {
    const bed = state.beds[index];
    if (bed.crop !== null && !bed.crop.withered && cropStageOf(bed.crop) === 4) {
      world.clickAt(bedCentreOf(world, index).x, bedCentreOf(world, index).y);
      return { move: { x: 0, y: 0 }, water: null, endDay: false };
    }
  }
  const seedKind = pickSeedKind(state);
  if (seedKind !== null) {
    let plantedCount = 0;
    for (const bed of state.beds) {
      if (bed.crop !== null && !bed.crop.withered) plantedCount += 1;
    }
    const kind = CROPS[seedKind];
    const pairOk = !rainPair || (kind.growthPoints <= 2 && kind.loves.indexOf(state.seasonIndex) !== -1);
    if (plantedCount < opts.maxBeds && pairOk) {
      for (let index = 0; index < state.beds.length; index += 1) {
        const bed = state.beds[index];
        const bedTooWet = state.weather === 'rain' && bed.moisture > 50;
        if (bed.crop === null && bed.weed === null && !bedTooWet) {
          world.selectSeed(CROP_ORDER.indexOf(seedKind));
          world.clickAt(bedCentreOf(world, index).x, bedCentreOf(world, index).y);
          return { move: { x: 0, y: 0 }, water: null, endDay: false };
        }
      }
    }
  }

  // Sticky watering: once a bed is chosen, keep watering it until its moisture
  // reaches MOISTURE_TARGET. Re-picking the driest bed every step made WREN
  // ping-pong between beds (each step adds only +0.5 moisture) and no bed was
  // ever watered properly. The sticky bed lives in opts so the two passes of a
  // shot stay reproducible (runAutopilot resets it at the start of each pass).
  let driest = typeof opts.stickyBed === 'number' ? opts.stickyBed : -1;
  if (driest < 0 || driest >= state.beds.length) driest = -1;
  if (driest >= 0) {
    const stickyBed = state.beds[driest];
    if (stickyBed.crop === null || stickyBed.crop.withered || stickyBed.moisture >= MOISTURE_TARGET) driest = -1;
  }
  if (driest < 0) {
    let driestMoisture = MOISTURE_TARGET;
    for (let index = 0; index < state.beds.length; index += 1) {
      const bed = state.beds[index];
      if (bed.crop !== null && !bed.crop.withered && bed.moisture < driestMoisture) {
        driest = index;
        driestMoisture = bed.moisture;
      }
    }
  }
  opts.stickyBed = driest;
  let planted = 0;
  let watered = true;
  for (const bed of state.beds) {
    if (bed.crop !== null && !bed.crop.withered) {
      planted += 1;
      if (bed.moisture < MOISTURE_TARGET) watered = false;
    }
  }
  const done = planted === 0 ? seedKind === null : (watered || rainPair);
  if (rainPair) {
    return { move: moveToward(world, { x: 640, y: 430 }), water: null, endDay: done && !state.shopOpen };
  }
  if (driest >= 0 && state.tank > opts.tankCheck) {
    const centre = bedCentreOf(world, driest);
    return { move: moveToward(world, centre), water: centre, endDay: false };
  }
  if (driest >= 0) {
    const centre = bedCentreOf(world, driest);
    return { move: moveToward(world, centre), water: null, endDay: false };
  }
  return { move: moveToward(world, { x: 640, y: 430 }), water: null, endDay: done && !state.shopOpen };
}

/** Run the autopilot for up to `maxSteps` steps; `stopAt` may end the run early. */
function runAutopilot(world, opts, maxSteps, stopAt) {
  // Fresh pass: clear the sticky watering target so pass 2 replays pass 1
  // step-for-step from the same seed instead of inheriting pass 1's target.
  opts.stickyBed = -1;
  for (let index = 0; index < maxSteps; index += 1) {
    const command = autopilotStep(world, opts);
    if (command.endDay) world.endDayRequest();
    const events = world.step(STEP, command.move, command.water, false);
    if (stopAt !== null && stopAt(world, index)) return index;
    if (events & (EVENT_FESTIVAL | EVENT_NEGLECT)) return index;
  }
  return maxSteps;
}

/**
 * Set `world` to the named scene (start, play, action or end; any other name is start) and
 * return the screen to draw over it, the best score to show, and the frame's day, weather and
 * combo (main.js exposes them as window.__shotInfo for the screenshot run to record).
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'action' && name !== 'end') {
    for (let index = 0; index < START_SECONDS / STEP; index += 1) world.step(STEP, { x: 0, y: 0 }, null, true);
    return { screen: SCREEN_TITLE, best: 0, day: 1, weather: 'sunny', combo: 0 };
  }

  world.resetPlay();
  if (name === 'play') {
    // Two passes, like the action shot: pass 1 records the best day-3 watering frame (highest
    // combo wins); pass 2 re-simulates from the same seed and stops exactly there, so the
    // returned frame is always day 3 with the water arc landing on a bed.
    const record = [];
    runAutopilot(world, { tankCheck: TANK_CHECK, maxBeds: 8, leaveWeeds: 1, leaveFromDay: PLAY_DAY }, (PLAY_DAY + 1) * 24 / STEP, (shotWorld, stepIndex) => {
      const state = shotWorld.state;
      record.push({ step: stepIndex, day: state.day, watering: state.watering, combo: state.combo });
      return state.day > PLAY_DAY || state.over !== null;
    });
    // One staged weed on the bottom row (same bed in both passes; this pass's
    // state is discarded by the resetPlay below, the planting is what matters).
    plantStagedWeeds(world, [11]);
    let target = null;
    for (const frame of record) {
      if (frame.day !== PLAY_DAY || !frame.watering) continue;
      if (target === null || frame.combo > target.combo) target = frame;
    }
    if (target === null) {
      for (const frame of record) {
        if (frame.day !== PLAY_DAY) continue;
        if (target === null || frame.combo > target.combo) target = frame;
      }
    }
    if (target === null && record.length > 0) target = record[record.length - 1];
    const targetStep = target === null ? 0 : target.step;
    world.resetPlay();
    runAutopilot(world, { tankCheck: TANK_CHECK, maxBeds: 8, leaveWeeds: 1, leaveFromDay: PLAY_DAY }, targetStep + 1, null);
    plantStagedWeeds(world, [11]);
    return { screen: SCREEN_PLAY, best: world.state.score, day: world.state.day, weather: world.state.weather, combo: world.state.combo };
  }

  if (name === 'action') {
    const record = [];
    runAutopilot(world, { tankCheck: TANK_CHECK, maxBeds: 8, leaveWeeds: 2, leaveFromDay: 14 }, 24 * 24 / STEP, (shotWorld, stepIndex) => {
      const state = shotWorld.state;
      record.push({ step: stepIndex, day: state.day, weather: state.weather, combo: state.combo, watering: state.watering, matureBeds: matureBedCount(shotWorld), weeds: shotWorld.weedCount() });
      return state.day > 18 || state.over !== null;
    });
    // Two staged weeds as a bottom-row pair at both ends (same beds in both passes;
    // this pass's state is discarded by the resetPlay below, the planting is
    // what matters).
    plantStagedWeeds(world, [8, 11]);
    // Primary (QC MAYOR 2): the highest-combo autumn rain frame AMONG frames that
    // already show a dense garden (>= 4 beds at stage >= 2) with at least one
    // weed standing — the old highest-combo rule systematically landed right
    // after a mass harvest + replant, when every bed was a stage-1 sprout.
    let target = null;
    for (const frame of record) {
      if (frame.day < 15 || frame.day > 21 || frame.weather !== 'rain') continue;
      if (frame.matureBeds < 4 || frame.weeds < 1) continue;
      if (target === null || frame.combo > target.combo || (frame.combo === target.combo && frame.watering && !target.watering)) target = frame;
    }
    if (target === null) {
      // MICRO-FIX fallback: no frame met the full money-shot bar (mature >= 4
      // AND a natural weed) — but the primer's intent was the highest combo
      // AMONG mature frames, so first look only at autumn rain frames with
      // >= 4 beds at stage >= 2 and take the highest combo there (tie-break:
      // most mature beds, then watering). Parent probe: the old fallback
      // (most mature beds first) landed on step 8654 (combo 0, score 1131,
      // mature 6); this one lands on step 8656 (combo 2, score 1223, mature 4).
      // The staged pair planted after pass 2 still guarantees >= 2 weeds.
      for (const frame of record) {
        if (frame.day < 15 || frame.day > 21 || frame.weather !== 'rain') continue;
        if (frame.matureBeds < 4) continue;
        if (target === null || frame.combo > target.combo || (frame.combo === target.combo && (frame.matureBeds > target.matureBeds || (frame.matureBeds === target.matureBeds && frame.watering && !target.watering)))) target = frame;
      }
    }
    if (target === null) {
      // Fallback lama: no autumn rain frame has >= 4 mature beds — take the
      // autumn rain frame with the most stage >= 2 beds, then the highest
      // combo. The staged pair planted after pass 2 still guarantees >= 2
      // weeds in the frame.
      for (const frame of record) {
        if (frame.day < 15 || frame.day > 21 || frame.weather !== 'rain') continue;
        if (target === null || frame.matureBeds > target.matureBeds || (frame.matureBeds === target.matureBeds && (frame.combo > target.combo || (frame.combo === target.combo && frame.watering && !target.watering)))) target = frame;
      }
    }
    if (target === null) {
      for (const frame of record) {
        if (frame.day !== 18) continue;
        if (target === null || frame.combo > target.combo || (frame.combo === target.combo && frame.watering && !target.watering)) target = frame;
      }
    }
    if (target === null && record.length > 0) target = record[record.length - 1];
    const targetStep = target === null ? 0 : target.step;
    world.resetPlay();
    runAutopilot(world, { tankCheck: TANK_CHECK, maxBeds: 8, leaveWeeds: 2, leaveFromDay: 14 }, targetStep + 1, null);
    plantStagedWeeds(world, [8, 11]);
    return { screen: SCREEN_PLAY, best: world.state.score, day: world.state.day, weather: world.state.weather, combo: world.state.combo };
  }

  runAutopilot(world, { tankCheck: TANK_CHECK, maxBeds: 8, leaveWeeds: 0, leaveFromDay: 99 }, END_LIMIT_SECONDS / STEP, null);
  const over = world.state.over !== null;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score, day: world.state.day, weather: world.state.weather, combo: world.state.combo };
}
