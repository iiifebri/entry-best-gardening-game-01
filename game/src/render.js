// Drawing only: the world's state and the current screen in, pixels out. The 1280x720 playfield
// is scaled to fit the window and centred, the margin filled with the backdrop colour. Everything
// is drawn with canvas primitives: beds, crops at four stages, purple weeds, WREN with the brass
// watering can, the water arc, rain, and the HUD at the exact positions DESIGN section 4 fixes.
// Text that holds a number is rebuilt only when the number changes, so a frame allocates nothing.
import { BED_COUNT, CROPS, CROP_ORDER, DAY_SECONDS, FIELD, FONT, PALETTE, SEASONS, TOTAL_DAYS, WATER } from './config.js';
import { SHOP_PANEL, cropStageOf } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

function formatNumber(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function cachedLabel(prefix) {
  let value = null;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const scoreLabel = cachedLabel('SCORE ');
  const dayLabel = cachedLabel('DAY ');
  const comboLabel = cachedLabel('COMBO ');
  const coinsLabel = cachedLabel('COINS ');
  const scoreFont = `bold 32px ${FONT}`;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, bold) {
    const key = (bold ? 'b' : '') + size;
    if (!fonts.has(key)) fonts.set(key, `${bold ? 'bold ' : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = 'top';
    context.fillText(value, x, y);
  }

  function textWidth(value, size, bold) {
    const key = (bold ? 'b' : '') + size;
    if (!fonts.has(key)) fonts.set(key, `${bold ? 'bold ' : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    return context.measureText(value).width;
  }

  /** Sun, cloud, rain or snowflake, drawn from shapes at (x, y) with the given size. */
  function drawWeatherIcon(weather, x, y, size) {
    const half = size / 2;
    context.lineWidth = 2;
    if (weather === 'sunny') {
      context.strokeStyle = PALETTE.gold;
      context.fillStyle = PALETTE.gold;
      context.beginPath();
      context.arc(x + half, y + half, size * 0.28, 0, Math.PI * 2);
      context.fill();
      for (let ray = 0; ray < 8; ray += 1) {
        const angle = (ray / 8) * Math.PI * 2;
        context.beginPath();
        context.moveTo(x + half + Math.cos(angle) * size * 0.36, y + half + Math.sin(angle) * size * 0.36);
        context.lineTo(x + half + Math.cos(angle) * size * 0.5, y + half + Math.sin(angle) * size * 0.5);
        context.stroke();
      }
    } else if (weather === 'cloudy') {
      context.fillStyle = '#cfd8e3';
      context.beginPath();
      context.arc(x + half * 0.7, y + half * 1.1, size * 0.26, 0, Math.PI * 2);
      context.arc(x + half * 1.3, y + half * 1.1, size * 0.3, 0, Math.PI * 2);
      context.arc(x + half, y + half * 0.8, size * 0.3, 0, Math.PI * 2);
      context.fill();
    } else if (weather === 'rain') {
      context.fillStyle = '#9fc3e8';
      context.beginPath();
      context.arc(x + half * 0.7, y + half * 0.9, size * 0.24, 0, Math.PI * 2);
      context.arc(x + half * 1.3, y + half * 0.9, size * 0.28, 0, Math.PI * 2);
      context.arc(x + half, y + half * 0.6, size * 0.28, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = PALETTE.water;
      for (let drop = 0; drop < 3; drop += 1) {
        const dx = x + half * (0.6 + drop * 0.4);
        context.beginPath();
        context.moveTo(dx, y + size * 0.85);
        context.lineTo(dx - 2, y + size * 1.1);
        context.stroke();
      }
    } else {
      context.strokeStyle = '#9fc3e8';
      for (let arm = 0; arm < 3; arm += 1) {
        const angle = (arm / 3) * Math.PI;
        context.beginPath();
        context.moveTo(x + half - Math.cos(angle) * half, y + half - Math.sin(angle) * half);
        context.lineTo(x + half + Math.cos(angle) * half, y + half + Math.sin(angle) * half);
        context.stroke();
      }
    }
    context.lineWidth = 1;
  }

  /** One crop at one growth stage, centred at (x, y). Stage 4 is the full flower or fruit. */
  function drawCrop(kind, stage, x, y, scale, time) {
    context.save();
    context.translate(x, y);
    context.scale(scale, scale);
    if (stage === 1) {
      context.fillStyle = PALETTE.sprout;
      context.beginPath();
      context.ellipse(-5, -2, 6, 3, -0.5, 0, Math.PI * 2);
      context.ellipse(5, -2, 6, 3, 0.5, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = PALETTE.sprout;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(0, 8);
      context.lineTo(0, -4);
      context.stroke();
    } else if (stage === 2) {
      context.strokeStyle = PALETTE.sprout;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(0, 10);
      context.lineTo(0, -8);
      context.stroke();
      context.fillStyle = PALETTE.sprout;
      context.beginPath();
      context.ellipse(-7, -2, 8, 4, -0.6, 0, Math.PI * 2);
      context.ellipse(7, -2, 8, 4, 0.6, 0, Math.PI * 2);
      context.ellipse(0, -10, 5, 7, 0, 0, Math.PI * 2);
      context.fill();
    } else if (stage === 3) {
      context.strokeStyle = PALETTE.sprout;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(0, 10);
      context.lineTo(0, -10);
      context.stroke();
      context.fillStyle = PALETTE.sprout;
      context.beginPath();
      context.ellipse(-8, 2, 8, 4, -0.6, 0, Math.PI * 2);
      context.ellipse(8, 2, 8, 4, 0.6, 0, Math.PI * 2);
      context.fill();
      const bud = kind === 'sunpetal' ? PALETTE.sunpetalPetal : kind === 'frostberry' ? PALETTE.frostberryBerry : kind === 'moonmelon' ? PALETTE.moonmelonRind : PALETTE.emberpumpkinBody;
      context.fillStyle = bud;
      context.beginPath();
      context.arc(-5, -12, 4, 0, Math.PI * 2);
      context.arc(5, -12, 4, 0, Math.PI * 2);
      context.arc(0, -16, 5, 0, Math.PI * 2);
      context.fill();
    } else if (kind === 'sunpetal') {
      context.fillStyle = PALETTE.sunpetalPetal;
      for (let petal = 0; petal < 6; petal += 1) {
        const angle = (petal / 6) * Math.PI * 2;
        context.beginPath();
        context.ellipse(Math.cos(angle) * 11, Math.sin(angle) * 11 - 2, 7, 5, angle, 0, Math.PI * 2);
        context.fill();
      }
      context.fillStyle = PALETTE.sunpetalCentre;
      context.beginPath();
      context.arc(0, -2, 7, 0, Math.PI * 2);
      context.fill();
    } else if (kind === 'frostberry') {
      context.strokeStyle = PALETTE.frostberryStem;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(0, 10);
      context.lineTo(0, -10);
      context.stroke();
      context.fillStyle = PALETTE.frostberryBerry;
      context.beginPath();
      context.arc(-8, -6, 5, 0, Math.PI * 2);
      context.arc(8, -6, 5, 0, Math.PI * 2);
      context.arc(-4, -14, 5, 0, Math.PI * 2);
      context.arc(5, -14, 5, 0, Math.PI * 2);
      context.arc(0, -4, 6, 0, Math.PI * 2);
      context.fill();
    } else if (kind === 'moonmelon') {
      context.fillStyle = PALETTE.moonmelonRind;
      context.beginPath();
      context.arc(0, 0, 20, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = PALETTE.moonmelonStripe;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(0, 0, 13, -0.6, 0.6);
      context.arc(0, 0, 13, Math.PI - 0.6, Math.PI + 0.6);
      context.stroke();
    } else {
      context.shadowColor = PALETTE.emberpumpkinBody;
      context.shadowBlur = 10;
      context.fillStyle = PALETTE.emberpumpkinBody;
      context.beginPath();
      context.arc(0, 0, 22, 0, Math.PI * 2);
      context.fill();
      context.shadowBlur = 0;
      context.strokeStyle = PALETTE.emberpumpkinRidge;
      context.lineWidth = 3;
      for (const offset of [-10, 0, 10]) {
        context.beginPath();
        context.ellipse(offset, 0, 5, 20, 0, 0, Math.PI * 2);
        context.stroke();
      }
      context.fillStyle = PALETTE.sprout;
      context.beginPath();
      context.ellipse(8, -22, 8, 3, -0.5, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  function drawWeed(x, y, time, mature) {
    const pulse = 1 + 0.04 * Math.sin(time * Math.PI * 2 * 3);
    context.save();
    context.translate(x, y);
    context.scale(pulse, pulse);
    context.fillStyle = PALETTE.weedSpike;
    for (let spike = 0; spike < 8; spike += 1) {
      const angle = (spike / 8) * Math.PI * 2;
      context.beginPath();
      context.moveTo(Math.cos(angle - 0.2) * 8, Math.sin(angle - 0.2) * 8);
      context.lineTo(Math.cos(angle) * 19, Math.sin(angle) * 19);
      context.lineTo(Math.cos(angle + 0.2) * 8, Math.sin(angle + 0.2) * 8);
      context.closePath();
      context.fill();
    }
    context.fillStyle = PALETTE.weed;
    context.beginPath();
    context.arc(0, 0, mature ? 11 : 8, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawWren(state) {
    const player = state.player;
    const x = player.x;
    const y = player.y;
    context.fillStyle = 'rgba(0, 0, 0, 0.3)';
    context.beginPath();
    context.ellipse(x, y + player.radius - 2, 20, 7, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.apron;
    context.beginPath();
    context.arc(x, y, player.radius, 0, Math.PI * 2);
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = '#1e5c38';
    context.stroke();
    context.fillStyle = PALETTE.skin;
    context.beginPath();
    context.arc(x, y - 8, 13, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.hat;
    context.beginPath();
    context.ellipse(x, y - 16, 21, 8, 0, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(x, y - 17, 11, Math.PI, 0);
    context.fill();
    context.fillStyle = PALETTE.can;
    context.fillRect(x + 20, y + 2, 16, 12);
    context.strokeStyle = PALETTE.can;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(x + 36, y + 5);
    context.lineTo(x + 44, y - 4);
    context.stroke();
    context.lineWidth = 1;
  }

  function drawWaterArc(state) {
    const arc = state.waterArc;
    if (!arc.active) return;
    const midX = (arc.fromX + arc.toX) / 2;
    const midY = Math.min(arc.fromY, arc.toY) - 40;
    context.strokeStyle = PALETTE.water;
    context.globalAlpha = 0.6;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(arc.fromX, arc.fromY);
    context.quadraticCurveTo(midX, midY, arc.toX, arc.toY);
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = PALETTE.water;
    for (let dot = 0; dot < 6; dot += 1) {
      const t = (dot + 1) / 7;
      const ix = (1 - t) * (1 - t) * arc.fromX + 2 * (1 - t) * t * midX + t * t * arc.toX;
      const iy = (1 - t) * (1 - t) * arc.fromY + 2 * (1 - t) * t * midY + t * t * arc.toY;
      context.beginPath();
      context.arc(ix, iy, 3, 0, Math.PI * 2);
      context.fill();
    }
    context.lineWidth = 1;
  }

  function drawRain(state) {
    if (state.weather !== 'rain') return;
    context.strokeStyle = PALETTE.rain;
    context.globalAlpha = 0.5;
    context.lineWidth = 1;
    for (let streak = 0; streak < 48; streak += 1) {
      const x = (streak * 173.3 + state.elapsed * 60) % FIELD.width;
      const y = (streak * 97.7 + state.elapsed * 420) % FIELD.height;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x - 4, y + 14);
      context.stroke();
    }
    context.globalAlpha = 1;
  }

  function drawField(state) {
    const gradient = context.createLinearGradient(0, 0, 0, FIELD.height);
    gradient.addColorStop(0, PALETTE.field);
    gradient.addColorStop(1, PALETTE.fieldBottom);
    context.fillStyle = gradient;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const season = SEASONS[state.seasonIndex];
    context.globalAlpha = 0.12;
    context.fillStyle = season.color;
    context.fillRect(0, 0, FIELD.width, 110);
    context.globalAlpha = 1;
    context.strokeStyle = PALETTE.grid;
    context.lineWidth = 1;
    for (let gx = 80; gx < FIELD.width; gx += 80) {
      context.beginPath();
      context.moveTo(gx, 0);
      context.lineTo(gx, FIELD.height);
      context.stroke();
    }
    for (let gy = 80; gy < FIELD.height; gy += 80) {
      context.beginPath();
      context.moveTo(0, gy);
      context.lineTo(FIELD.width, gy);
      context.stroke();
    }

    for (let index = 0; index < BED_COUNT; index += 1) {
      const bed = state.beds[index];
      context.fillStyle = PALETTE.soil;
      context.fillRect(bed.x, bed.y, bed.width, bed.height);
      context.strokeStyle = PALETTE.soilBorder;
      context.lineWidth = 2;
      context.strokeRect(bed.x, bed.y, bed.width, bed.height);
      context.fillStyle = 'rgba(0, 0, 0, 0.35)';
      context.fillRect(bed.x + 8, bed.y + bed.height - 12, bed.width - 16, 5);
      context.fillStyle = PALETTE.water;
      context.fillRect(bed.x + 8, bed.y + bed.height - 12, (bed.width - 16) * (bed.moisture / 100), 5);
      const centreX = bed.x + bed.width / 2;
      const centreY = bed.y + bed.height / 2;
      if (bed.crop !== null) {
        if (bed.crop.withered) {
          context.strokeStyle = PALETTE.withered;
          context.fillStyle = PALETTE.withered;
          context.lineWidth = 3;
          context.beginPath();
          context.moveTo(centreX, centreY + 10);
          context.quadraticCurveTo(centreX - 12, centreY, centreX - 14, centreY + 6);
          context.stroke();
          context.beginPath();
          context.ellipse(centreX - 10, centreY + 8, 8, 4, -0.6, 0, Math.PI * 2);
          context.ellipse(centreX + 8, centreY + 10, 7, 3, 0.5, 0, Math.PI * 2);
          context.fill();
        } else {
          drawCrop(bed.crop.kind, cropStageOf(bed.crop), centreX, centreY, 1, state.elapsed);
        }
      }
      if (bed.weed !== null) drawWeed(centreX, centreY + 24, state.elapsed, bed.weed.mature);
    }

    drawRain(state);
    drawWren(state);
    drawWaterArc(state);

    for (const particle of state.particles) {
      if (!particle.active) continue;
      context.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      context.fillStyle = particle.color;
      context.beginPath();
      context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;

    for (const floater of state.floaters) {
      context.globalAlpha = Math.max(0, floater.life / floater.maxLife);
      text(floater.text, floater.x, floater.y, 22, floater.color, 'center', true);
    }
    context.globalAlpha = 1;
  }

  function drawCalendar(state) {
    text('SEASON', 24, 16, 14, PALETTE.muted, 'left', false);
    drawWeatherIcon(state.tomorrowWeather, 96, 12, 16);
    for (let day = 1; day <= TOTAL_DAYS; day += 1) {
      const seasonIndex = Math.floor((day - 1) / 7);
      context.fillStyle = SEASONS[seasonIndex].color;
      context.fillRect(24 + (day - 1) * 16, 38, 14, 18);
      if (day === state.day) {
        context.strokeStyle = '#ffffff';
        context.lineWidth = 2;
        context.strokeRect(24 + (day - 1) * 16, 38, 14, 18);
        context.lineWidth = 1;
      }
    }
  }

  function drawHud(state) {
    const scoreText = scoreLabel(formatNumber(state.score));
    const scoreWidth = textWidth(scoreText, 32, true);
    text(scoreText, FIELD.width / 2, 20, 32, PALETTE.text, 'center', true);
    if (state.combo > 0) {
      const mult = Math.min(2, 1 + state.combo * 0.1);
      text('×' + mult.toFixed(1), FIELD.width / 2 + scoreWidth / 2 + 16, 20, 32, PALETTE.gold, 'left', true);
    }
    const season = SEASONS[state.seasonIndex];
    text(dayLabel(state.day + ' / ' + TOTAL_DAYS + ' · ' + season.name), FIELD.width / 2, 58, 20, PALETTE.gold, 'center', false);
    context.fillStyle = 'rgba(0, 0, 0, 0.4)';
    context.fillRect(FIELD.width / 2 - 60, 84, 120, 6);
    context.fillStyle = PALETTE.gold;
    context.fillRect(FIELD.width / 2 - 60, 84, 120 * Math.max(0, state.dayTimer / DAY_SECONDS), 6);
    if (state.combo > 0) text(comboLabel(state.combo), FIELD.width / 2, 96, 20, PALETTE.gold, 'center', false);

    drawCalendar(state);

    text('HARVEST', 1256, 20, 20, PALETTE.muted, 'right', false);
    let cursor = 1256;
    for (let index = CROP_ORDER.length - 1; index >= 0; index -= 1) {
      const kind = CROP_ORDER[index];
      const count = String(state.harvestCounts[kind]);
      const countWidth = textWidth(count, 20, false);
      text(count, cursor, 46, 20, PALETTE.text, 'right', false);
      cursor -= countWidth + 6;
      drawCrop(kind, 4, cursor - 10, 56, 0.55, state.elapsed);
      cursor -= 26 + 12;
    }
    const witheredColor = state.withered >= 4 ? PALETTE.red : PALETTE.muted;
    text('WITHERED ' + state.withered + ' / ' + 6, 1256, 74, 16, witheredColor, 'right', false);

    context.fillStyle = PALETTE.panel;
    context.fillRect(24, 200, 140, 220);
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 2;
    context.strokeRect(24, 200, 140, 220);
    context.lineWidth = 1;
    const coinsText = coinsLabel(state.coins);
    const headerText = 'SEEDS · ' + coinsText;
    const headerWidth = textWidth(headerText, 14, true);
    const headerX = 94 - headerWidth / 2;
    text('SEEDS · ', headerX, 214, 14, PALETTE.text, 'left', true);
    text(coinsText, headerX + textWidth('SEEDS · ', 14, true), 214, 14, PALETTE.gold, 'left', true);
    for (let index = 0; index < CROP_ORDER.length; index += 1) {
      const kind = CROP_ORDER[index];
      const rowY = 252 + index * 45;
      if (index === state.selectedSeed) {
        context.strokeStyle = PALETTE.gold;
        context.lineWidth = 2;
        context.strokeRect(28, rowY - 20, 132, 36);
        context.lineWidth = 1;
      }
      text(CROPS[kind].key, 32, rowY - 8, 12, PALETTE.gold, 'left', true);
      drawCrop(kind, 4, 52, rowY + 2, 0.5, state.elapsed);
      const seedName = CROPS[kind].label;
      const seedCount = String(state.seeds[kind]);
      const seedCountWidth = textWidth(seedCount, 16, true);
      let seedNameSize = 13;
      while (seedNameSize > 10 && 66 + textWidth(seedName, seedNameSize, false) > 158 - seedCountWidth - 10) seedNameSize -= 1;
      text(seedName, 66, rowY - 8, seedNameSize, PALETTE.text, 'left', false);
      text(seedCount, 158, rowY - 8, 16, PALETTE.text, 'right', true);
    }

    if (state.shopOpen) {
      context.fillStyle = PALETTE.panel;
      context.fillRect(SHOP_PANEL.x, SHOP_PANEL.y, SHOP_PANEL.width, SHOP_PANEL.height);
      context.strokeStyle = PALETTE.panelBorder;
      context.lineWidth = 2;
      context.strokeRect(SHOP_PANEL.x, SHOP_PANEL.y, SHOP_PANEL.width, SHOP_PANEL.height);
      context.lineWidth = 1;
      text('DAWN SHOP · ' + Math.ceil(state.shopTimer) + 's', SHOP_PANEL.x + 12, SHOP_PANEL.y + 8, 16, PALETTE.gold, 'left', true);
      for (let row = 0; row < state.shopOffers.length; row += 1) {
        const offer = state.shopOffers[row];
        const rowY = SHOP_PANEL.y + SHOP_PANEL.rowTop + row * (SHOP_PANEL.rowHeight + SHOP_PANEL.rowGap);
        context.fillStyle = '#24382b';
        context.fillRect(SHOP_PANEL.x + 8, rowY + 2, SHOP_PANEL.width - 16, 40);
        drawCrop(offer.kind, 4, SHOP_PANEL.x + 34, rowY + 22, 0.6, state.elapsed);
        text(CROPS[offer.kind].label, SHOP_PANEL.x + 58, rowY + 14, 16, PALETTE.text, 'left', false);
        text(offer.price + ' COIN' + (offer.price > 1 ? 'S' : ''), SHOP_PANEL.x + 240, rowY + 14, 16, PALETTE.gold, 'left', true);
        text('×' + offer.units, SHOP_PANEL.x + SHOP_PANEL.width - 16, rowY + 14, 16, PALETTE.muted, 'right', false);
      }
    }

    if (state.tank < 25 && Math.floor(state.elapsed * 4) % 2 === 0) {
      text('TANK LOW', FIELD.width / 2, 660, 18, '#ffb020', 'center', true);
    } else {
      text('WATER TANK', FIELD.width / 2, 668, 14, PALETTE.muted, 'center', false);
    }
    context.fillStyle = 'rgba(0, 0, 0, 0.4)';
    context.fillRect(480, 690, 320, 14);
    context.fillStyle = state.tank < 25 ? '#ffb020' : PALETTE.water;
    context.fillRect(480, 690, 320 * (state.tank / WATER.tankMax), 14);

    if (state.day === 1) text('HOLD TO WATER — IT GROWS CROPS AND WEEDS', 24, 690, 16, PALETTE.muted, 'left', false);
    text(state.muted ? 'SOUND OFF' : 'SOUND ON', 1256, 690, 14, PALETTE.muted, 'right', false);

    if (state.banner.timer > 0) {
      const alpha = Math.min(1, state.banner.timer / 0.4);
      context.globalAlpha = alpha;
      const bannerTitle = state.banner.title;
      const bannerSep = ' · ';
      const bannerSub = state.banner.sub;
      let bannerSize = 30;
      let bannerWidth = textWidth(bannerTitle, bannerSize, true) + textWidth(bannerSep, bannerSize, true) + textWidth(bannerSub, bannerSize, false);
      while (bannerSize > 22 && bannerWidth > 1160) {
        bannerSize -= 2;
        bannerWidth = textWidth(bannerTitle, bannerSize, true) + textWidth(bannerSep, bannerSize, true) + textWidth(bannerSub, bannerSize, false);
      }
      let bannerX = FIELD.width / 2 - bannerWidth / 2;
      text(bannerTitle, bannerX, 114, bannerSize, '#ffffff', 'left', true);
      bannerX += textWidth(bannerTitle, bannerSize, true);
      text(bannerSep, bannerX, 114, bannerSize, PALETTE.muted, 'left', true);
      bannerX += textWidth(bannerSep, bannerSize, true);
      text(bannerSub, bannerX, 114, bannerSize, PALETTE.water, 'left', false);
      context.globalAlpha = 1;
    }
  }

  function drawPanelBox(x, y, width, height) {
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, width, height);
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 2;
    context.strokeRect(x, y, width, height);
    context.lineWidth = 1;
  }

  function drawTitle(state, best) {
    const x = 320;
    const y = 170;
    drawPanelBox(x, y, 640, 380);
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    context.font = `800 96px ${FONT}`;
    context.fillStyle = '#ffffff';
    context.fillText('PETRICHOR', FIELD.width / 2, y + 118);
    context.font = `28px ${FONT}`;
    context.fillStyle = PALETTE.gold;
    try {
      context.letterSpacing = '6px';
    } catch {
      // Older canvas: letter spacing is ignored, the subtitle still reads.
    }
    context.fillText('THE RAIN GARDENER', FIELD.width / 2, y + 162);
    try {
      context.letterSpacing = '0px';
    } catch {
      // No-op on engines without the property.
    }
    context.font = `22px ${FONT}`;
    context.fillStyle = PALETTE.muted;
    context.fillText('HOLD TO WATER — IT GROWS CROPS AND WEEDS.', FIELD.width / 2, y + 208);
    context.fillText('Plant what the season loves. 28 days. 4 seasons.', FIELD.width / 2, y + 240);
    context.fillText('BEST ' + formatNumber(best), FIELD.width / 2, y + 272);
    context.font = `24px ${FONT}`;
    context.fillStyle = PALETTE.gold;
    context.fillText('Press SPACE or click to start', FIELD.width / 2, y + 322);
    context.font = `14px ${FONT}`;
    context.fillStyle = PALETTE.muted;
    context.fillText('AN ORIGINAL GAME — BUILT FOR MAKE.FUN · M: MUTE', FIELD.width / 2, y + 356);
    context.textBaseline = 'top';
  }

  function drawPaused() {
    const x = 380;
    const y = 250;
    drawPanelBox(x, y, 520, 220);
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    context.font = `48px ${FONT}`;
    context.fillStyle = '#ffffff';
    context.fillText('PAUSED', FIELD.width / 2, y + 82);
    context.font = `22px ${FONT}`;
    context.fillStyle = PALETTE.muted;
    context.fillText('The rain will wait for you.', FIELD.width / 2, y + 128);
    context.font = `24px ${FONT}`;
    context.fillStyle = PALETTE.gold;
    context.fillText('Press P to resume', FIELD.width / 2, y + 178);
    context.textBaseline = 'top';
  }

  function drawFestival(state, best) {
    const x = 320;
    const y = 140;
    drawPanelBox(x, y, 640, 440);
    const neglect = state.over === 'neglect';
    const seasonsDone = state.day > TOTAL_DAYS ? 4 : Math.floor((state.day - 1) / 7);
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    if (neglect) {
      const title = 'THE GARDEN FELL INTO NEGLECT';
      let size = 40;
      while (size > 24 && textWidth(title, size, true) > 600) size -= 2;
      context.fillStyle = PALETTE.red;
      if (textWidth(title, size, true) <= 600) {
        context.font = `bold ${size}px ${FONT}`;
        context.fillText(title, FIELD.width / 2, y + 82);
      } else {
        context.font = `bold 32px ${FONT}`;
        context.fillText('THE GARDEN FELL', FIELD.width / 2, y + 64);
        context.fillText('INTO NEGLECT', FIELD.width / 2, y + 104);
      }
    } else {
      context.font = `bold 48px ${FONT}`;
      context.fillStyle = PALETTE.gold;
      context.fillText('HARVEST FESTIVAL', FIELD.width / 2, y + 82);
    }
    context.font = `bold 28px ${FONT}`;
    context.fillStyle = '#ffffff';
    context.fillText('SCORE ' + formatNumber(state.score), FIELD.width / 2, y + 136);
    context.font = `24px ${FONT}`;
    context.fillStyle = PALETTE.gold;
    context.fillText('BEST ' + formatNumber(best), FIELD.width / 2, y + 172);
    context.fillStyle = PALETTE.muted;
    context.fillText('HARVESTED ' + state.harvestedTotal + ' CROPS', FIELD.width / 2, y + 208);
    context.fillText('SEASONS COMPLETED ' + seasonsDone, FIELD.width / 2, y + 244);
    context.fillText('WITHERED ' + state.withered, FIELD.width / 2, y + 280);
    context.font = `24px ${FONT}`;
    context.fillStyle = PALETTE.gold;
    context.fillText('Press SPACE or click to plant again', FIELD.width / 2, y + 336);
    context.textBaseline = 'top';
  }

  /** Paint one frame: the field, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, best) {
    resize();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawField(state);
    if (screen === SCREEN_TITLE) {
      drawCalendar(state);
      drawTitle(state, best);
    } else if (screen === SCREEN_PLAY) {
      drawHud(state);
    } else if (screen === SCREEN_PAUSED) {
      drawHud(state);
      context.fillStyle = 'rgba(11, 18, 12, 0.55)';
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      drawPaused();
    } else {
      context.fillStyle = 'rgba(11, 18, 12, 0.55)';
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      drawFestival(state, best);
    }
  }

  return { draw };
}
