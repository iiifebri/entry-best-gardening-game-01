// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between four screens: title, play, paused and game over (the Harvest Festival, or the
// garden fallen into neglect).
//
// ?seed=N fixes the weather and weed draws. ?shot=start|play|action|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets window.__shotReady for a
// screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_DAY_END, EVENT_FESTIVAL, EVENT_HARVEST, EVENT_NEGLECT, EVENT_PLANT, EVENT_SEASON, EVENT_WEED, EVENT_WITHER } from './world.js';
import { ACTION_CLICK, ACTION_CONFIRM, ACTION_END_DAY, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';
import { createAudio } from './audio.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed), seed);
const renderer = createRenderer(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  window.__shotInfo = { shot: name, seed, day: scene.day, weather: scene.weather, combo: scene.combo, score: scene.best };
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const audio = createAudio();
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let wasWatering = false;

  world.reset();
  world.state.muted = audio.isMuted();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each harvest.
  function announce(message) {
    status.textContent = message;
  }

  function playEvents(events) {
    if (events & EVENT_HARVEST) audio.harvest(world.state.combo);
    if (events & EVENT_PLANT) audio.plant();
    if (events & EVENT_WEED) audio.weedPull();
    if (events & EVENT_WITHER) audio.wither();
    if (events & EVENT_SEASON) audio.seasonChange();
    else if (events & EVENT_DAY_END) audio.dawn();
    if (events & EVENT_FESTIVAL) audio.festival();
  }

  function startGame() {
    world.resetPlay();
    accumulator = 0;
    wasWatering = false;
    screen = SCREEN_PLAY;
    audio.click();
    announce('Playing. Hold to water. Plant what the season loves.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    announce(world.state.over === 'neglect' ? `The garden fell into neglect. Score ${world.state.score}. Best ${best}.` : `Harvest Festival. Score ${world.state.score}. Best ${best}.`);
  }

  function handleActions() {
    const seedSelected = input.takeSeed();
    if (seedSelected >= 0 && screen === SCREEN_PLAY) world.selectSeed(seedSelected);
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      audio.setMuted(!audio.isMuted());
      world.state.muted = audio.isMuted();
    }
    if (actions & ACTION_CLICK && screen === SCREEN_PLAY) {
      const point = input.clickPoint();
      playEvents(world.clickAt(point.x, point.y));
    }
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.waterStop();
      wasWatering = false;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
    if (actions & ACTION_END_DAY && screen === SCREEN_PLAY) {
      playEvents(world.endDayRequest());
      if (world.state.over !== null) endGame();
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { x: 0, y: 0 }, null, true);
      return;
    }
    const player = world.state.player;
    let water = null;
    if (input.waterHeld()) {
      const point = input.waterPoint();
      if (point !== null) water = point;
      else {
        const centre = world.nearestBedCentre(player.x, player.y);
        water = { x: centre.x, y: centre.y };
      }
    }
    const events = world.step(STEP, input.direction(player.x, player.y), water, false);
    if (world.state.watering && !wasWatering) audio.waterStart();
    else if (!world.state.watering && wasWatering) audio.waterStop();
    wasWatering = world.state.watering;
    playEvents(events);
    if (events & (EVENT_FESTIVAL | EVENT_NEGLECT)) endGame();
    else if (events & EVENT_HARVEST) announce(`Harvested. Score ${world.state.score}.`);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    world.state.muted = audio.isMuted();
    renderer.draw(world.state, screen, best);
  }

  // Leaving the tab pauses a running game rather than letting a day run out unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.waterStop();
      wasWatering = false;
      announce('Paused.');
    }
  });

  announce('Petrichor, the Rain Gardener. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
