// Drawing. One clear job: turn the game state into pixels — the world, the
// creatures, the day/night light, the weather, and the HUD in the same art.
import { GAME, RESOURCE_NAMES, DAY_PHASES } from './config.js';
import { clamp, lerp } from './random.js';

function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function mixHex(a, b, t) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  const r = Math.round(lerp(ca[0], cb[0], t));
  const g = Math.round(lerp(ca[1], cb[1], t));
  const bl = Math.round(lerp(ca[2], cb[2], t));
  return `rgb(${r},${g},${bl})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function dayLengthFor(day) {
  // Day 1 is compressed so the first wolf wave lands inside the first minute.
  return day === 1 ? GAME.firstDayLengthSec : GAME.dayLengthSec;
}

export function timeOfDay(state) {
  // t: 0..1 across the full day (day then night). Returns phase + darkness 0..1.
  const dayLen = dayLengthFor(state.day);
  const cycle = dayLen + GAME.nightLengthSec;
  const dayFrac = dayLen / cycle;
  const t = state.timeInDay / cycle;
  let phase = 1;
  let darkness = 0;
  if (t < 0.08) { phase = 0; darkness = lerp(0.7, 0.05, t / 0.08); }
  else if (t < dayFrac - 0.1) { phase = 1; darkness = 0.02; }
  else if (t < dayFrac) { phase = 2; darkness = lerp(0.05, 0.8, (t - (dayFrac - 0.1)) / 0.1); }
  else { phase = 3; darkness = 0.86; }
  return { phase, darkness, dayFrac, t };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = { x: 0, y: 0 };
    this.effX = 0; // camera + screen-shake offset, recomputed every frame
    this.effY = 0;
    this.leaves = [];
    this.leafAcc = 0;
    this.lastTime = 0;
    this.rainDrops = [];
    for (let i = 0; i < 130; i++) {
      this.rainDrops.push({ x: Math.random() * GAME.canvasWidth, y: Math.random() * GAME.canvasHeight, s: 500 + Math.random() * 300 });
    }
    // The darkness mask is a full-screen offscreen canvas. Build it once
    // and reuse it every frame — allocating 1280x720 per frame is a
    // garbage-collector bonfire.
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = GAME.canvasWidth;
    this.lightCanvas.height = GAME.canvasHeight;
    this.lightCtx = this.lightCanvas.getContext('2d');
  }

  updateCamera(player) {
    const tx = clamp(player.x - GAME.canvasWidth / 2, 0, GAME.worldWidth - GAME.canvasWidth);
    const ty = clamp(player.y - GAME.canvasHeight / 2, 0, GAME.worldHeight - GAME.canvasHeight);
    this.camera.x = lerp(this.camera.x, tx, 0.12);
    this.camera.y = lerp(this.camera.y, ty, 0.12);
  }

  snapCamera(player) {
    this.camera.x = clamp(player.x - GAME.canvasWidth / 2, 0, GAME.worldWidth - GAME.canvasWidth);
    this.camera.y = clamp(player.y - GAME.canvasHeight / 2, 0, GAME.worldHeight - GAME.canvasHeight);
  }

  render(state) {
    const { ctx } = this;
    const { world, player, wolves, fx, time } = state;
    ctx.clearRect(0, 0, GAME.canvasWidth, GAME.canvasHeight);
    const tod = timeOfDay(state);
    // Screen shake: while fx.shakeTime runs, the whole view kicks a few px.
    const shaking = fx.shakeTime > 0 && fx.shakeMag > 0;
    this.effX = this.camera.x + (shaking ? (Math.random() * 2 - 1) * fx.shakeMag : 0);
    this.effY = this.camera.y + (shaking ? (Math.random() * 2 - 1) * fx.shakeMag : 0);
    this.drawGround(state, tod);
    ctx.save();
    ctx.translate(-Math.round(this.effX), -Math.round(this.effY));
    this.drawPonds(world);
    this.drawDecor(world);
    this.drawNodes(world, time);
    this.drawStructures(world, time, tod);
    this.drawWolves(wolves, time);
    this.drawPlayer(player, time);
    this.drawFx(fx);
    ctx.restore();
    this.updateLeaves(state);
    this.drawLeaves();
    this.drawLighting(state, tod);
    if (state.raining) this.drawRain(time);
    // The in-game HUD belongs to the run only — never on the title or
    // the end screens stacked underneath their own panels.
    if (state.screen === 'playing' || state.screen === 'paused') this.drawHud(state, tod);
    if (state.screen === 'title') this.drawTitle(state);
    if (state.screen === 'dead' || state.screen === 'won') this.drawEnd(state);
    if (state.flashMessage) this.drawFlashMessage(state);
  }

  drawGround(state, tod) {
    const { ctx } = this;
    // Ground colour follows the darkness curve, so dawn and dusk melt
    // into day and night instead of snapping between four flat phases.
    const dark = clamp(tod.darkness / 0.86, 0, 1);
    const g = ctx.createLinearGradient(0, 0, 0, GAME.canvasHeight);
    g.addColorStop(0, mixHex('#8fbf6a', '#131e15', dark));
    g.addColorStop(1, mixHex('#6da34e', '#0c140e', dark));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, GAME.canvasWidth, GAME.canvasHeight);
    // Subtle ground texture: darker patches in world space, kept faint
    // so the ground reads as earth, not plastic sheeting.
    const { world } = state;
    ctx.save();
    ctx.translate(-Math.round(this.effX), -Math.round(this.effY));
    ctx.fillStyle = 'rgba(0,0,0,0.028)';
    for (let i = 0; i < 90; i++) {
      const gx = ((i * 379) % GAME.worldWidth) + 40;
      const gy = ((i * 613) % GAME.worldHeight) + 40;
      ctx.beginPath();
      ctx.ellipse(gx, gy, 60 + (i % 5) * 18, 40 + (i % 3) * 14, (i % 7) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    void world;
    ctx.restore();
  }

  drawPonds(world) {
    const { ctx } = this;
    for (const p of world.ponds) {
      ctx.fillStyle = '#3f7fa8';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r, p.r * 0.7, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.ellipse(p.x - p.r * 0.25, p.y - p.r * 0.18, p.r * 0.45, p.r * 0.22, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawDecor(world) {
    const { ctx } = this;
    const cam = this.camera;
    for (const d of world.decor) {
      if (d.x < cam.x - 40 || d.x > cam.x + GAME.canvasWidth + 40) continue;
      if (d.y < cam.y - 40 || d.y > cam.y + GAME.canvasHeight + 40) continue;
      if (d.kind === 'flower') {
        ctx.fillStyle = d.tint;
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(d.x + Math.cos(a) * 4, d.y + Math.sin(a) * 4, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#f7e06b';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'pebble') {
        ctx.fillStyle = '#9aa0a3';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, 6, 4, 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = '#5d8f4a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(d.x - 4, d.y);
        ctx.lineTo(d.x - 2, d.y - 7);
        ctx.moveTo(d.x + 1, d.y);
        ctx.lineTo(d.x + 3, d.y - 8);
        ctx.moveTo(d.x + 5, d.y);
        ctx.lineTo(d.x + 6, d.y - 6);
        ctx.stroke();
      }
    }
  }

  drawNodes(world, time) {
    const { ctx } = this;
    const cam = this.camera;
    const visible = world.nodes.filter(
      (n) => n.hp > 0 && n.x > cam.x - 80 && n.x < cam.x + GAME.canvasWidth + 80
        && n.y > cam.y - 80 && n.y < cam.y + GAME.canvasHeight + 80,
    );
    // Sort by y so nearer things draw over farther ones.
    visible.sort((a, b) => a.y - b.y);
    for (const n of visible) {
      const sway = Math.sin(time * 1.4 + n.sway) * 2;
      if (n.kind === 'tree') {
        // The pine leans a degree or two in the wind, pivoting at its roots,
        // and no two pines stand at quite the same size.
        const lean = Math.sin(time * 0.9 + n.sway) * 0.03;
        ctx.save();
        ctx.translate(n.x, n.y + 20);
        ctx.rotate(lean);
        ctx.scale(n.scale, n.scale);
        ctx.translate(-n.x, -(n.y + 20));
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.beginPath();
        ctx.ellipse(n.x + 4, n.y + 16, 26, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6b4a2f';
        ctx.fillRect(n.x - 5, n.y - 6, 10, 26);
        ctx.fillStyle = n.variant === 0 ? '#2e6b34' : n.variant === 1 ? '#357a3a' : '#27602c';
        ctx.beginPath();
        ctx.moveTo(n.x + sway - 26, n.y - 4);
        ctx.lineTo(n.x + sway, n.y - 52);
        ctx.lineTo(n.x + sway + 26, n.y - 4);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(n.x + sway - 19, n.y - 26);
        ctx.lineTo(n.x + sway, n.y - 66);
        ctx.lineTo(n.x + sway + 19, n.y - 26);
        ctx.closePath();
        ctx.fill();
        if (n.hp < n.maxHp) this.drawHpBar(n.x, n.y - 76, 40, n.hp / n.maxHp);
        ctx.restore();
      } else if (n.kind === 'rock') {
        ctx.save();
        ctx.translate(n.x, n.y + 12);
        ctx.scale(n.scale, n.scale);
        ctx.translate(-n.x, -(n.y + 12));
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.beginPath();
        ctx.ellipse(n.x + 3, n.y + 12, 28, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = n.variant === 0 ? '#8a8f98' : '#7c828c';
        ctx.beginPath();
        ctx.moveTo(n.x - 26, n.y + 10);
        ctx.lineTo(n.x - 18, n.y - 22);
        ctx.lineTo(n.x + 4, n.y - 30);
        ctx.lineTo(n.x + 24, n.y - 8);
        ctx.lineTo(n.x + 20, n.y + 12);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.moveTo(n.x - 14, n.y - 18);
        ctx.lineTo(n.x + 2, n.y - 26);
        ctx.lineTo(n.x + 8, n.y - 12);
        ctx.lineTo(n.x - 8, n.y - 8);
        ctx.closePath();
        ctx.fill();
        if (n.hp < n.maxHp) this.drawHpBar(n.x, n.y - 40, 40, n.hp / n.maxHp);
        ctx.restore();
      } else if (n.kind === 'berry') {
        ctx.save();
        ctx.translate(n.x, n.y);
        ctx.scale(n.scale, n.scale);
        ctx.translate(-n.x, -n.y);
        ctx.fillStyle = '#3f7a35';
        ctx.beginPath();
        ctx.arc(n.x - 10, n.y, 13, 0, Math.PI * 2);
        ctx.arc(n.x + 10, n.y - 2, 13, 0, Math.PI * 2);
        ctx.arc(n.x, n.y - 12, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c94f7c';
        for (let b = 0; b < 6; b++) {
          const a = (b / 6) * Math.PI * 2 + n.sway;
          ctx.beginPath();
          ctx.arc(n.x + Math.cos(a) * 10, n.y - 5 + Math.sin(a) * 7, 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
        if (n.hp < n.maxHp) this.drawHpBar(n.x, n.y - 32, 36, n.hp / n.maxHp);
        ctx.restore();
      } else if (n.kind === 'grass') {
        ctx.strokeStyle = '#c9b458';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (let b = -2; b <= 2; b++) {
          ctx.moveTo(n.x + b * 6, n.y + 6);
          ctx.quadraticCurveTo(n.x + b * 6 + sway, n.y - 8, n.x + b * 7 + sway * 1.4, n.y - 16 - Math.abs(b));
        }
        ctx.stroke();
      } else if (n.kind === 'mushroom') {
        const glow = 0.5 + 0.5 * Math.sin(time * 2 + n.sway);
        ctx.fillStyle = `rgba(79,179,169,${0.25 + glow * 0.3})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y - 6, 16 + glow * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e8e0c8';
        ctx.fillRect(n.x - 3, n.y - 8, 6, 12);
        ctx.fillStyle = '#4fb3a9';
        ctx.beginPath();
        ctx.arc(n.x, n.y - 10, 10, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e8e0c8';
        ctx.beginPath();
        ctx.arc(n.x - 4, n.y - 13, 2, 0, Math.PI * 2);
        ctx.arc(n.x + 4, n.y - 15, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // A landed hit flashes the node white for two frames.
      if (n.flashT > 0) {
        ctx.save();
        ctx.globalAlpha = clamp(n.flashT / 0.07, 0, 1) * 0.8;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(n.x, n.y - 12, 30 * n.scale, 30 * n.scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  drawHpBar(x, y, w, frac) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - w / 2, y, w, 5);
    ctx.fillStyle = frac > 0.5 ? '#7ed957' : frac > 0.25 ? '#f2c14e' : '#e04848';
    ctx.fillRect(x - w / 2, y, w * clamp(frac, 0, 1), 5);
  }

  drawStructures(world, time, tod) {
    const { ctx } = this;
    for (const s of world.structures) {
      if (s.kind === 'campfire') {
        const flick = Math.sin(time * 9 + s.x) * 2 + Math.sin(time * 13) * 1.5;
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y + 12, 30, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7d7d7d';
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(s.x + Math.cos(a) * 22, s.y + Math.sin(a) * 10, 6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = '#6b4a2f';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(s.x - 14, s.y - 6);
        ctx.lineTo(s.x + 14, s.y + 4);
        ctx.moveTo(s.x + 14, s.y - 6);
        ctx.lineTo(s.x - 14, s.y + 4);
        ctx.stroke();
        const fl = 16 + flick;
        ctx.fillStyle = '#ff9d2e';
        ctx.beginPath();
        ctx.moveTo(s.x - 11, s.y);
        ctx.quadraticCurveTo(s.x - 12, s.y - fl, s.x, s.y - fl - 10);
        ctx.quadraticCurveTo(s.x + 12, s.y - fl, s.x + 11, s.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffe066';
        ctx.beginPath();
        ctx.moveTo(s.x - 6, s.y);
        ctx.quadraticCurveTo(s.x - 6, s.y - fl * 0.55, s.x, s.y - fl * 0.7);
        ctx.quadraticCurveTo(s.x + 6, s.y - fl * 0.55, s.x + 6, s.y);
        ctx.closePath();
        ctx.fill();
      } else if (s.kind === 'wall') {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y + 16, 32, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8a6a3f';
        for (let i = -2; i <= 2; i++) {
          const lx = s.x + i * 13;
          ctx.fillRect(lx - 5, s.y - 34 + (i % 2) * 4, 10, 52);
          ctx.beginPath();
          ctx.moveTo(lx - 5, s.y - 34 + (i % 2) * 4);
          ctx.lineTo(lx, s.y - 42 + (i % 2) * 4);
          ctx.lineTo(lx + 5, s.y - 34 + (i % 2) * 4);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = '#6b4a2f';
        ctx.fillRect(s.x - 33, s.y - 18, 66, 6);
        ctx.fillRect(s.x - 33, s.y + 2, 66, 6);
        if (s.hp < s.maxHp) this.drawHpBar(s.x, s.y - 50, 56, s.hp / s.maxHp);
      }
    }
    void tod;
  }

  drawWolves(wolves, time) {
    const { ctx } = this;
    for (const w of wolves) {
      if (!w.alive) continue;
      // Swift wolves run leaner and smaller than the common shadewolf.
      // The whole sprite mirrors on facingX, so a wolf hunting leftward
      // actually looks leftward.
      ctx.save();
      ctx.translate(w.x, w.y);
      ctx.scale((w.swift ? 0.92 : 1) * (w.facingX || 1), w.swift ? 0.92 : 1);
      ctx.translate(-w.x, -w.y);
      const bob = Math.sin(w.walkPhase) * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(w.x, w.y + 14, 24, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      const body = w.hurtFlash > 0.85 ? '#ffffff'
        : w.hurtFlash > 0.4 ? '#c9c2e8'
          : w.swift ? '#5a4a72' : '#4a4560';
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(w.x, w.y + bob * 0.4, 26, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      // Head drawn toward +x; the facingX mirror above aims it at prey.
      const hx = w.x + 24;
      ctx.beginPath();
      ctx.arc(hx, w.y - 4 + bob * 0.4, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(hx + 2, w.y - 14);
      ctx.lineTo(hx + 8, w.y - 24);
      ctx.lineTo(hx + 12, w.y - 12);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(hx + 8, w.y - 6);
      ctx.lineTo(hx + 22, w.y - 2);
      ctx.lineTo(hx + 8, w.y + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = w.swift ? '#c07dff' : '#ff5a4e';
      ctx.beginPath();
      ctx.arc(hx + 6, w.y - 7, 2.4, 0, Math.PI * 2);
      ctx.fill();
      // Tail
      ctx.strokeStyle = body;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(w.x - 24, w.y);
      ctx.quadraticCurveTo(w.x - 36, w.y - 8 + bob, w.x - 30, w.y - 16 + bob);
      ctx.stroke();
      // Legs
      ctx.strokeStyle = '#3a3648';
      ctx.lineWidth = 4;
      for (let l = 0; l < 4; l++) {
        const lx = w.x - 16 + l * 11;
        const lift = Math.sin(w.walkPhase + l * 1.7) * 4;
        ctx.beginPath();
        ctx.moveTo(lx, w.y + 8);
        ctx.lineTo(lx, w.y + 16 - Math.max(0, lift));
        ctx.stroke();
      }
      ctx.restore();
      // Health bar in plain screen space, after the mirror is put away.
      if (w.hp < w.maxHp) this.drawHpBar(w.x, w.y - 34, 44, w.hp / w.maxHp);
    }
  }

  drawPlayer(player, time) {
    const { ctx } = this;
    const bob = player.moving ? Math.sin(player.walkPhase) * 2.5 : Math.sin(time * 2) * 1;
    const flash = player.hurtFlash > 0;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(player.x, player.y + 16, 20, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cloak body
    ctx.fillStyle = flash ? '#e04848' : '#c96f2e';
    ctx.beginPath();
    ctx.moveTo(player.x - 13, player.y + 14);
    ctx.quadraticCurveTo(player.x - 15, player.y - 8, player.x, player.y - 14);
    ctx.quadraticCurveTo(player.x + 15, player.y - 8, player.x + 13, player.y + 14);
    ctx.closePath();
    ctx.fill();
    // Belt and satchel
    ctx.fillStyle = '#5b3a1e';
    ctx.fillRect(player.x - 13, player.y + 2, 26, 4);
    ctx.fillStyle = '#8a6a3f';
    ctx.fillRect(player.x + 8, player.y + 4, 8, 9);
    // Head and hood
    ctx.fillStyle = flash ? '#e04848' : '#e8b07e';
    ctx.beginPath();
    ctx.arc(player.x, player.y - 20, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a34d1d';
    ctx.beginPath();
    ctx.arc(player.x, player.y - 22, 11, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2b1c10';
    ctx.beginPath();
    ctx.arc(player.x - 3.5, player.y - 20, 1.6, 0, Math.PI * 2);
    ctx.arc(player.x + 3.5, player.y - 20, 1.6, 0, Math.PI * 2);
    ctx.fill();
    // Lantern glow in hand
    const lx = player.x + Math.cos(player.facing) * 16;
    const ly = player.y + Math.sin(player.facing) * 10 + bob * 0.3;
    ctx.fillStyle = '#3a2c14';
    ctx.fillRect(lx - 3, ly - 6, 6, 10);
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(lx, ly - 1, 3.5 + Math.sin(time * 6) * 0.6, 0, Math.PI * 2);
    ctx.fill();
    // Axe swing
    if (player.swing > 0) {
      const a = player.facing - 1.1 + (1 - player.swing) * 2.2;
      const ax = player.x + Math.cos(a) * 26;
      const ay = player.y - 6 + Math.sin(a) * 26;
      ctx.strokeStyle = '#8a6a3f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(player.x, player.y - 6);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.fillStyle = '#b9c4cc';
      ctx.beginPath();
      ctx.arc(ax, ay, 7, 0, Math.PI * 2);
      ctx.fill();
    } else if (player.hasAxe) {
      // Axe resting on the shoulder
      ctx.strokeStyle = '#8a6a3f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(player.x - 10, player.y - 12);
      ctx.lineTo(player.x - 16, player.y - 26);
      ctx.stroke();
      ctx.fillStyle = '#b9c4cc';
      ctx.fillRect(player.x - 21, player.y - 30, 10, 6);
    }
  }

  drawFx(fx) {
    const { ctx } = this;
    for (const p of fx.particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const t of fx.texts) {
      ctx.globalAlpha = clamp(t.life / t.maxLife, 0, 1);
      ctx.fillStyle = t.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 3;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  drawLighting(state, tod) {
    const { ctx } = this;
    if (tod.darkness < 0.06) return;
    const { world, player } = state;
    const light = this.lightCanvas;
    const lctx = this.lightCtx;
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, GAME.canvasWidth, GAME.canvasHeight);
    lctx.fillStyle = `rgba(8,12,30,${tod.darkness})`;
    lctx.fillRect(0, 0, GAME.canvasWidth, GAME.canvasHeight);
    lctx.globalCompositeOperation = 'destination-out';
    const punch = (wx, wy, r) => {
      const sx = wx - this.effX;
      const sy = wy - this.effY;
      const g = lctx.createRadialGradient(sx, sy, r * 0.15, sx, sy, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(sx, sy, r, 0, Math.PI * 2);
      lctx.fill();
    };
    punch(player.x, player.y, player.hasTorch ? GAME.torchLightRadius : GAME.playerLightRadius);
    for (const s of world.structures) {
      if (s.kind === 'campfire') punch(s.x, s.y, GAME.fireLightRadius);
    }
    ctx.drawImage(light, 0, 0);
    // Wolf eyes burn through the dark: drawn over the mask, so a hunting
    // pack reads as pairs of red (or violet) dots in the black.
    if (tod.darkness > 0.35) {
      for (const w of state.wolves) {
        if (!w.alive) continue;
        const fx = w.facingX || 1;
        const ex = w.x + fx * 30 - this.effX;
        const ey = w.y - 7 - this.effY;
        ctx.fillStyle = w.swift ? '#c07dff' : '#ff5a4e';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // The campfire is the night's one true light source: lay a warm halo
    // over the punched light so the fire reads as warmth, not a hole.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of world.structures) {
      if (s.kind !== 'campfire') continue;
      const sx = s.x - this.effX;
      const sy = s.y - this.effY;
      const r = GAME.fireGlowRadius * (1 + Math.sin(state.time * 9 + s.x) * 0.05);
      const g = ctx.createRadialGradient(sx, sy, 8, sx, sy, r);
      g.addColorStop(0, 'rgba(255,150,50,0.34)');
      g.addColorStop(0.55, 'rgba(255,110,30,0.15)');
      g.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Drifting leaves: the world breathing. Two or three fresh leaves a
  // second flutter down across the view, in screen space, day and night.
  updateLeaves(state) {
    const dt = Math.min(0.05, Math.max(0, state.time - this.lastTime));
    this.lastTime = state.time;
    this.leafAcc += dt * 2.5;
    while (this.leafAcc >= 1) {
      this.leafAcc -= 1;
      if (this.leaves.length < 42) {
        this.leaves.push({
          x: Math.random() * GAME.canvasWidth,
          // The first leaves start mid-air, so the world is already
          // breathing on the very first frame instead of filling slowly.
          y: this.leaves.length < 10 ? Math.random() * 380 - 12 : -12,
          vy: 38 + Math.random() * 26,
          sway: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 2.4,
          color: ['#c96f2e', '#d8a03c', '#a34d1d', '#b7a642'][Math.floor(Math.random() * 4)],
          size: 3 + Math.random() * 3,
        });
      }
    }
    for (const l of this.leaves) {
      l.y += l.vy * dt;
      l.x += Math.sin(state.time * 1.7 + l.sway) * 18 * dt;
      l.rot += l.vr * dt;
    }
    this.leaves = this.leaves.filter((l) => l.y < GAME.canvasHeight + 16);
  }

  drawLeaves() {
    const { ctx } = this;
    for (const l of this.leaves) {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.rot);
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = l.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, l.size, l.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawRain(time) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(180,200,230,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const d of this.rainDrops) {
      const y = (d.y + time * d.s) % (GAME.canvasHeight + 40);
      const x = d.x - ((time * d.s * 0.25) % 60);
      ctx.moveTo(x, y - 40);
      ctx.lineTo(x - 8, y);
      ctx.moveTo(x, y);
      ctx.lineTo(x - 8, y + 14);
    }
    ctx.stroke();
  }

  drawHud(state, tod) {
    const { ctx } = this;
    const { player } = state;
    // Top-left: vitals panel
    ctx.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx, 14, 12, 300, 96, 10);
    ctx.fill();
    ctx.fillStyle = '#f2e8d5';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(26, 24, 12, 12);
    ctx.fillStyle = '#f2e8d5';
    ctx.fillText('Health', 44, 34);
    ctx.fillStyle = '#f2a541';
    ctx.fillRect(26, 56, 12, 12);
    ctx.fillStyle = '#f2e8d5';
    ctx.fillText('Hunger', 44, 66);
    this.bar(120, 22, 180, 16, player.health / player.maxHealth, '#e04848', '#7ed957');
    this.bar(120, 54, 180, 16, player.hunger / player.maxHunger, '#f2a541', '#f2c14e');
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${Math.ceil(player.health)} / ${player.maxHealth}`, 120, 96);
    ctx.fillText(`${Math.ceil(player.hunger)} / ${player.maxHunger}`, 236, 96);

    // Top-center: day and time bar — a sun/moon dot slides left to right.
    ctx.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx, GAME.canvasWidth / 2 - 150, 12, 300, 54, 10);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Day ${Math.min(state.day, GAME.daysToWin)} of ${GAME.daysToWin} — ${DAY_PHASES[tod.phase].name}`, GAME.canvasWidth / 2, 32);
    const barX = GAME.canvasWidth / 2 - 110;
    const barW = 220;
    const barY = 44;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, barX, barY, barW, 6, 3);
    ctx.fill();
    const dotX = barX + clamp(tod.t, 0, 1) * barW;
    ctx.fillStyle = tod.phase === 3 ? '#e8ecf7' : '#ffcf4d';
    ctx.beginPath();
    ctx.arc(dotX, barY + 3, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Top-right: inventory
    ctx.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx, GAME.canvasWidth - 264, 12, 250, 96, 10);
    ctx.fill();
    ctx.fillStyle = '#f2e8d5';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Inventory', GAME.canvasWidth - 250, 34);
    const inv = player.inv;
    const items = [
      ['Wood', inv.wood, '#c9a25e'],
      ['Stone', inv.stone, '#b9c4cc'],
      ['Food', inv.food, '#c94f7c'],
      ['Fiber', inv.fiber, '#d8c94b'],
    ];
    ctx.font = '15px system-ui, sans-serif';
    items.forEach(([name, count, color], i) => {
      const x = GAME.canvasWidth - 250 + (i % 2) * 122;
      const y = 58 + Math.floor(i / 2) * 26;
      ctx.fillStyle = color;
      ctx.fillRect(x, y - 11, 11, 11);
      ctx.fillStyle = '#f2e8d5';
      ctx.fillText(name, x + 16, y);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillText(String(count), x + 76, y);
      ctx.font = '15px system-ui, sans-serif';
    });

    // Bottom-left: crafting panel
    ctx.fillStyle = 'rgba(20,24,18,0.78)';
    const panelW = 380;
    const panelH = 34 + state.craftList.length * 30;
    roundRect(ctx, 14, GAME.canvasHeight - panelH - 14, panelW, panelH, 10);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Craft  (click or press 1-6)', 26, GAME.canvasHeight - panelH + 8);
    state.craftList.forEach((r, i) => {
      const y = GAME.canvasHeight - panelH + 30 + i * 30;
      const afford = r.afford && !r.blocked && !r.owned;
      ctx.fillStyle = afford ? '#8fe388' : 'rgba(255,255,255,0.45)';
      ctx.font = '14px system-ui, sans-serif';
      const cost = Object.entries(r.cost).map(([k, v]) => `${v} ${RESOURCE_NAMES[k]}`).join(' + ');
      ctx.fillText(`[${r.key}] ${r.name} — ${cost}`, 26, y);
      if (r.owned) {
        ctx.fillStyle = '#8fe388';
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('owned', 14 + panelW - 12, y);
        ctx.textAlign = 'left';
      } else if (!afford) {
        ctx.fillStyle = '#e08a8a';
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(r.blocked ? 'needs campfire' : `need ${r.missing.join(', ')}`, 14 + panelW - 12, y);
        ctx.textAlign = 'left';
      }
    });

    // Bottom-right: controls
    ctx.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx, GAME.canvasWidth - 330, GAME.canvasHeight - 108, 316, 94, 10);
    ctx.fill();
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    const lines = [
      'WASD / arrows — move    Space — dodge roll',
      'Click — chop, mine, attack    E — gather near',
      'F — eat a berry    M — mute    P — pause',
    ];
    lines.forEach((l, i) => ctx.fillText(l, GAME.canvasWidth - 316, GAME.canvasHeight - 82 + i * 22));

    // Objective line under the day bar
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const ow = ctx.measureText(state.objective).width + 28;
    ctx.fillStyle = 'rgba(20,24,18,0.6)';
    roundRect(ctx, GAME.canvasWidth / 2 - ow / 2, 74, ow, 24, 8);
    ctx.fill();
    ctx.fillStyle = '#f2e8d5';
    ctx.fillText(state.objective, GAME.canvasWidth / 2, 90);

    // Day-one quest chain: one clear next step at the top-centre, well
    // clear of the bottom-right controls panel.
    if (state.quest && !state.quest.done && state.screen === 'playing') {
      const q = state.quest;
      const label = q.stage === 0
        ? `Goal: gather campfire materials — Wood ${Math.min(6, q.wood)}/6 · Stone ${Math.min(4, q.stone || 0)}/4`
        : q.stage === 1
          ? 'Goal: build a campfire  (select it in Craft, or press 1)'
          : 'Goal: be beside your campfire when night falls';
      ctx.font = 'bold 13px system-ui, sans-serif';
      const qw = ctx.measureText(label).width + 30;
      ctx.fillStyle = 'rgba(46,32,10,0.8)';
      roundRect(ctx, GAME.canvasWidth / 2 - qw / 2, 106, qw, 26, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,207,77,0.65)';
      ctx.lineWidth = 1.5;
      roundRect(ctx, GAME.canvasWidth / 2 - qw / 2, 106, qw, 26, 8);
      ctx.stroke();
      ctx.fillStyle = '#ffe9a8';
      ctx.textAlign = 'center';
      ctx.fillText(label, GAME.canvasWidth / 2, 124);
    }
  }

  bar(x, y, w, h, frac, lowColor, highColor) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRect(ctx, x, y, w, h, 4);
    ctx.fill();
    ctx.fillStyle = frac > 0.35 ? highColor : lowColor;
    if (frac > 0) {
      roundRect(ctx, x + 1, y + 1, Math.max(4, (w - 2) * clamp(frac, 0, 1)), h - 2, 3);
      ctx.fill();
    }
  }

  drawFlashMessage(state) {
    const { ctx } = this;
    const a = clamp(state.flashMessage.life, 0, 1);
    ctx.globalAlpha = a;
    // Measure with the font the text will actually be drawn in, and sit
    // below the quest banner (y=106) instead of on top of it.
    ctx.font = 'bold 16px system-ui, sans-serif';
    const w = ctx.measureText(state.flashMessage.text).width + 40;
    ctx.fillStyle = 'rgba(20,24,18,0.8)';
    roundRect(ctx, GAME.canvasWidth / 2 - w / 2, 142, w, 36, 8);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText(state.flashMessage.text, GAME.canvasWidth / 2, 166);
    ctx.globalAlpha = 1;
  }

  drawTitle(state) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(10,14,10,0.55)';
    ctx.fillRect(0, 0, GAME.canvasWidth, GAME.canvasHeight);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffcf4d';
    ctx.font = 'bold 64px Georgia, serif';
    ctx.fillText(GAME.title, GAME.canvasWidth / 2, 210);
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '22px Georgia, serif';
    ctx.fillText(GAME.subtitle, GAME.canvasWidth / 2, 250);
    ctx.font = '17px system-ui, sans-serif';
    const lines = [
      'Gather wood, stone, food and fiber by day.',
      'Build a campfire and palisades before dark.',
      'When night falls the shadewolves come hunting.',
      'Survive all five nights in the hollow.',
    ];
    lines.forEach((l, i) => ctx.fillText(l, GAME.canvasWidth / 2, 310 + i * 30));
    const pulse = 0.6 + 0.4 * Math.sin(state.time * 3);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('▶  Click or press Enter to begin', GAME.canvasWidth / 2, 500);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(242,232,213,0.75)';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('WASD move · Click chop / mine / attack · E gather · F eat · 1-6 craft · Space dodge', GAME.canvasWidth / 2, 560);
  }

  drawEnd(state) {
    const { ctx } = this;
    const won = state.screen === 'won';
    ctx.fillStyle = won ? 'rgba(20,32,14,0.72)' : 'rgba(24,10,10,0.72)';
    ctx.fillRect(0, 0, GAME.canvasWidth, GAME.canvasHeight);
    ctx.textAlign = 'center';
    ctx.fillStyle = won ? '#ffe066' : '#ff7a6b';
    ctx.font = 'bold 58px Georgia, serif';
    ctx.fillText(won ? 'You survived the Hollow!' : 'The Hollow claims another…', GAME.canvasWidth / 2, 250);
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '20px system-ui, sans-serif';
    const p = state.player;
    ctx.fillText(
      `Days survived: ${Math.min(state.day, GAME.daysToWin)}   ·   Wolves defeated: ${p.kills}   ·   Resources gathered: ${p.gathered}   ·   Built: ${p.built}`,
      GAME.canvasWidth / 2,
      310,
    );
    ctx.fillText(won ? 'You outlasted all five nights. The ember still burns.' : 'The hollow is patient — it will be here when you return.', GAME.canvasWidth / 2, 350);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('▶  Press R to play again', GAME.canvasWidth / 2, 420);
  }
}
