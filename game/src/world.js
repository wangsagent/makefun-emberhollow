// The world: terrain, resource nodes and built structures. One clear job:
// own the map the player walks on — what grows, what can be gathered, and
// what the player has built on it.
import { GAME } from './config.js';
import { mulberry32, range, intRange, pick, dist, clamp } from './random.js';

export const NODE_KINDS = {
  tree: { name: 'Pine', hp: 3, yield: { wood: 3 }, color: '#2e6b34' },
  rock: { name: 'Stone', hp: 4, yield: { stone: 3 }, color: '#8a8f98' },
  berry: { name: 'Berry Bush', hp: 2, yield: { food: 4 }, color: '#7a3b8f' },
  grass: { name: 'Tall Grass', hp: 1, yield: { fiber: 2 }, color: '#b7a642' },
  mushroom: { name: 'Glowcap', hp: 1, yield: { food: 2 }, color: '#4fb3a9' },
};

export class World {
  constructor(seed) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.nodes = [];
    this.structures = [];
    this.decor = [];
    this.generate();
  }

  generate() {
    const rng = this.rng;
    const W = GAME.worldWidth;
    const H = GAME.worldHeight;
    // A clearing around the spawn so the first campfire has room.
    const cx = W / 2;
    const cy = H / 2;
    const counts = { tree: 150, rock: 70, berry: 55, grass: 90, mushroom: 30 };
    for (const [kind, n] of Object.entries(counts)) {
      for (let i = 0; i < n; i++) {
        let x;
        let y;
        let tries = 0;
        do {
          x = range(rng, 80, W - 80);
          y = range(rng, 80, H - 80);
          tries++;
        } while (dist(x, y, cx, cy) < 220 && tries < 12);
        const def = NODE_KINDS[kind];
        this.nodes.push({
          id: this.nodes.length,
          kind,
          x,
          y,
          hp: def.hp,
          maxHp: def.hp,
          radius: kind === 'tree' ? 26 : kind === 'rock' ? 30 : 20,
          sway: rng() * Math.PI * 2,
          variant: intRange(rng, 0, 2),
          scale: range(rng, 0.82, 1.22),
          flashT: 0,
        });
      }
    }
    // Ponds: flat water the player cannot gather from, just scenery.
    // Keep them clear of the spawn clearing so the camp starts on dry land.
    this.ponds = [];
    for (let i = 0; i < 5; i++) {
      let px;
      let py;
      let tries = 0;
      do {
        px = range(rng, 200, W - 200);
        py = range(rng, 200, H - 200);
        tries++;
      } while (dist(px, py, cx, cy) < 520 && tries < 20);
      this.ponds.push({
        x: px,
        y: py,
        r: range(rng, 90, 170),
      });
    }
    // Decorative flowers and pebbles, no gameplay.
    for (let i = 0; i < 260; i++) {
      this.decor.push({
        x: range(rng, 40, W - 40),
        y: range(rng, 40, H - 40),
        kind: pick(rng, ['flower', 'pebble', 'tuft']),
        tint: pick(rng, ['#e8a2c0', '#f2d06b', '#c9c9c9', '#7fae5a']),
      });
    }
  }

  nearestNode(x, y, maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const n of this.nodes) {
      if (n.hp <= 0) continue;
      const d = dist(x, y, n.x, n.y);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  hitNode(node, damage) {
    node.hp -= damage;
    node.flashT = 0.07; // two frames of white flash on a landed hit
    if (node.hp <= 0) {
      const def = NODE_KINDS[node.kind];
      return { ...def.yield };
    }
    return null;
  }

  addStructure(kind, x, y) {
    const s = {
      id: this.structures.length,
      kind,
      x,
      y,
      hp: kind === 'wall' ? 120 : kind === 'campfire' ? 9999 : 1,
      maxHp: kind === 'wall' ? 120 : 9999,
      born: performance.now(),
    };
    this.structures.push(s);
    return s;
  }

  structuresNear(x, y, radius, kind) {
    return this.structures.filter(
      (s) => (!kind || s.kind === kind) && dist(x, y, s.x, s.y) <= radius,
    );
  }

  nearestStructure(x, y, maxDist, kind) {
    let best = null;
    let bestD = maxDist;
    for (const s of this.structures) {
      if (kind && s.kind !== kind) continue;
      const d = dist(x, y, s.x, s.y);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  // Keep the player inside the world and out of solid things.
  collide(px, py, radius) {
    let x = clamp(px, 30, GAME.worldWidth - 30);
    let y = clamp(py, 30, GAME.worldHeight - 30);
    for (const n of this.nodes) {
      if (n.hp <= 0) continue;
      if (n.kind !== 'tree' && n.kind !== 'rock') continue;
      const d = dist(x, y, n.x, n.y);
      const min = n.radius * 0.7 + radius;
      if (d < min && d > 0.01) {
        const push = (min - d) / d;
        x += (x - n.x) * push;
        y += (y - n.y) * push;
      }
    }
    for (const s of this.structures) {
      if (s.kind !== 'wall') continue;
      const d = dist(x, y, s.x, s.y);
      const min = 30 + radius;
      if (d < min && d > 0.01) {
        const push = (min - d) / d;
        x += (x - s.x) * push;
        y += (y - s.y) * push;
      }
    }
    return { x, y };
  }
}
