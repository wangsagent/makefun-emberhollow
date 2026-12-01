// Living things: the player, the shadewolves, and the little particles and
// floating texts that make hits and pickups read instantly.
import { GAME } from './config.js';
import { clamp, dist, angleTo, range } from './random.js';

export class Player {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.radius = 18;
    this.facing = 0;
    this.health = 100;
    this.maxHealth = 100;
    this.hunger = 100;
    this.maxHunger = 100;
    this.inv = { wood: 0, stone: 0, food: 0, fiber: 0 };
    this.hasAxe = false;
    this.hasTorch = false;
    this.rollTime = 0;
    this.rollCooldown = 0;
    this.rollDx = 0;
    this.rollDy = 0;
    this.swing = 0; // axe swing animation 0..1
    this.attackCooldown = 0; // seconds until the next landed swing is allowed
    this.hurtFlash = 0;
    this.walkPhase = 0;
    this.moving = false;
    this.kills = 0;
    this.gathered = 0;
    this.built = 0;
  }

  get gatherPower() {
    return this.hasAxe ? 2 : 1;
  }

  get damage() {
    return GAME.axeDamage * (this.hasAxe ? 2 : 1);
  }

  update(dt, input, world, fx) {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    this.swing = Math.max(0, this.swing - dt * 4);
    this.rollCooldown = Math.max(0, this.rollCooldown - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Hunger always ticks; starving drains health.
    this.hunger = clamp(this.hunger - GAME.hungerDrainPerSec * dt, 0, this.maxHunger);
    if (this.hunger <= 0) {
      this.health = clamp(this.health - GAME.hungerStarveDps * dt, 0, this.maxHealth);
    }
    // A campfire nearby slowly mends you.
    if (world.structuresNear(this.x, this.y, 170, 'campfire').length > 0) {
      this.health = clamp(this.health + GAME.healthRegenNearFirePerSec * dt, 0, this.maxHealth);
    }

    let mx = 0;
    let my = 0;
    if (this.rollTime > 0) {
      this.rollTime -= dt;
      mx = this.rollDx;
      my = this.rollDy;
      const sp = GAME.rollSpeed;
      const p = world.collide(this.x + mx * sp * dt, this.y + my * sp * dt, this.radius);
      this.x = p.x;
      this.y = p.y;
    } else {
      const v = input.moveVector();
      mx = v.x;
      my = v.y;
      this.moving = mx !== 0 || my !== 0;
      if (this.moving) {
        this.walkPhase += dt * 11;
        const sp = GAME.playerSpeed;
        const p = world.collide(this.x + mx * sp * dt, this.y + my * sp * dt, this.radius);
        this.x = p.x;
        this.y = p.y;
      }
      if (input.wasPressed('Space') && this.rollCooldown <= 0 && this.moving) {
        this.rollTime = GAME.rollTimeSec;
        this.rollCooldown = GAME.rollCooldownSec;
        this.rollDx = mx;
        this.rollDy = my;
        fx.burst(this.x, this.y, 8, '#d8c9a3');
      }
    }
    // Face the mouse when the pointer is over the canvas, else face movement.
    if (input.mouseX !== 0 || input.mouseY !== 0) {
      // mouse is in screen space; facing is set by main.js with world coords.
    }
  }

  hurt(amount, fx) {
    // A dodge roll is true invincibility: teeth close on empty air.
    if (this.rollTime > 0) {
      fx.floatText(this.x, this.y - 34, 'DODGE!', '#ffe9a8');
      return false;
    }
    this.health = clamp(this.health - amount, 0, this.maxHealth);
    this.hurtFlash = 1;
    fx.burst(this.x, this.y, 10, '#e04848');
    fx.addShake(3, 0.1); // a bite lands: the screen kicks for 100ms
    return this.health <= 0;
  }

  heal(amount) {
    this.health = clamp(this.health + amount, 0, this.maxHealth);
  }

  eat(fx) {
    if (this.inv.food <= 0) return false;
    this.inv.food -= 1;
    // Raw food is a snack, not a meal: a little hunger, a little health.
    this.hunger = clamp(this.hunger + GAME.berryHunger, 0, this.maxHunger);
    this.heal(GAME.berryHeal);
    fx.floatText(this.x, this.y - 30, `+${GAME.berryHunger} food  +${GAME.berryHeal} hp`, '#8fe388');
    return true;
  }
}

export class Wolf {
  constructor(x, y, day, swift = false) {
    this.x = x;
    this.y = y;
    this.swift = swift;
    this.radius = swift ? 18 : 20;
    const baseHp = GAME.wolfHealth + (day - 1) * 12;
    this.hp = swift ? Math.round(baseHp * GAME.swiftWolfHpMul) : baseHp;
    this.maxHp = this.hp;
    const baseSpeed = GAME.wolfSpeed + (day - 1) * 8 + range(Math.random, -8, 8);
    this.speed = swift ? baseSpeed * GAME.swiftWolfSpeedMul : baseSpeed;
    this.attackCooldown = 0;
    this.hurtFlash = 0;
    this.walkPhase = Math.random() * 6;
    this.state = 'hunt';
    this.facingX = 1; // sprite mirror: 1 faces right, -1 faces left
    this.kbx = 0; // knockback velocity, px/s, decays in update
    this.kby = 0;
    this.alive = true;
  }

  update(dt, player, world, fx, pack = null) {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    const d = dist(this.x, this.y, player.x, player.y);
    const target = this.pickTarget(player, world);
    const a = angleTo(this.x, this.y, target.x, target.y);
    if (Math.cos(a) > 0.15) this.facingX = 1;
    else if (Math.cos(a) < -0.15) this.facingX = -1;
    this.walkPhase += dt * 9;
    const step = this.speed * dt;
    // Knockback shoves the wolf on top of its own movement, then bleeds off.
    const nx = this.x + Math.cos(a) * step + this.kbx * dt;
    const ny = this.y + Math.sin(a) * step + this.kby * dt;
    const kbDecay = Math.max(0, 1 - dt * 7);
    this.kbx *= kbDecay;
    this.kby *= kbDecay;
    // Wolves path around trees but chew through walls they touch.
    const wall = world.nearestStructure(this.x, this.y, 34, 'wall');
    if (wall && dist(nx, ny, wall.x, wall.y) < 34) {
      wall.hp -= 26 * dt;
      fx.sparks(wall.x, wall.y, 1, '#c9a25e');
      if (wall.hp <= 0) {
        world.structures = world.structures.filter((s) => s !== wall);
        fx.floatText(wall.x, wall.y, 'Palisade broken!', '#e8b34b');
      }
      return;
    }
    // Solid world: trees, rocks and pond water all push back. Walls are
    // skipped here — the chew check above owns wall contact.
    const p = world.collide(nx, ny, this.radius, true);
    this.x = p.x;
    this.y = p.y;
    // Pack spacing: packmates shove each other softly instead of stacking.
    if (pack) {
      for (const other of pack) {
        if (other === this || !other.alive) continue;
        const od = dist(this.x, this.y, other.x, other.y);
        if (od > 0.01 && od < 34) {
          const push = ((34 - od) / 2 / od);
          this.x += (this.x - other.x) * push;
          this.y += (this.y - other.y) * push;
        }
      }
      this.x = clamp(this.x, 30, GAME.worldWidth - 30);
      this.y = clamp(this.y, 30, GAME.worldHeight - 30);
    }
    if (d < player.radius + this.radius + 6 && this.attackCooldown <= 0) {
      // The bite cooldown alone paces attacks — no separate windup state.
      this.attackCooldown = GAME.wolfBiteCooldownSec;
      if (player.hurt(GAME.wolfDamage, fx)) {
        // player death is handled by main.js
      }
    }
  }

  pickTarget(player, world) {
    // A wall between wolf and player draws the wolf to the wall first.
    for (const s of world.structures) {
      if (s.kind !== 'wall') continue;
      if (dist(this.x, this.y, s.x, s.y) < 240 && dist(s.x, s.y, player.x, player.y) < 420) {
        return s;
      }
    }
    return player;
  }

  hurt(amount, fx, fromX, fromY) {
    this.hp -= amount;
    this.hurtFlash = 1;
    fx.burst(this.x, this.y, 7, '#ff7a6b');
    // A landed blow knocks the wolf back, away from whoever swung.
    if (fromX !== undefined && fromY !== undefined) {
      const a = angleTo(fromX, fromY, this.x, this.y);
      this.kbx += Math.cos(a) * GAME.wolfKnockback;
      this.kby += Math.sin(a) * GAME.wolfKnockback;
    }
    if (this.hp <= 0) {
      this.alive = false;
      fx.burst(this.x, this.y, 22, '#8a7fd6');
      return true;
    }
    return false;
  }
}

// Transient visual feedback: particles, sparks and floating text.
export class FX {
  constructor() {
    this.particles = [];
    this.texts = [];
    this.shakeMag = 0;
    this.shakeTime = 0;
  }

  addShake(mag, dur) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, dur);
  }

  burst(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 130;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.35,
        maxLife: 0.75,
        color,
        size: 2 + Math.random() * 3,
      });
    }
  }

  sparks(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 60,
        vy: -30 - Math.random() * 50,
        life: 0.3 + Math.random() * 0.3,
        maxLife: 0.6,
        color,
        size: 2,
      });
    }
  }

  floatText(x, y, text, color) {
    this.texts.push({ x, y, text, color, life: 1.2, maxLife: 1.2 });
  }

  update(dt) {
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      if (this.shakeTime <= 0) this.shakeMag = 0;
    }
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 60 * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) {
      t.y -= 34 * dt;
      t.life -= dt;
    }
    this.texts = this.texts.filter((t) => t.life > 0);
  }
}
