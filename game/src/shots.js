// Screenshot staging. One clear job: given ?shot=<name>&seed=<n>, arrange a
// real game state (real world, real HUD, real entities) so a headless
// browser can capture the game at its best — nothing faked, just staged.
import { GAME } from './config.js';
import { Wolf } from './entities.js';

function placeNear(world, cx, cy, kind, dx, dy) {
  // Find a node of the kind nearest to the offset point and drag it there.
  let best = null;
  let bestD = Infinity;
  for (const n of world.nodes) {
    if (n.kind !== kind || n.hp <= 0) continue;
    const d = Math.hypot(n.x - (cx + dx), n.y - (cy + dy));
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  if (best) {
    best.x = cx + dx;
    best.y = cy + dy;
  }
  return best;
}

export function applyShot(state, shot, seed) {
  const { world, player, fx } = state;
  const cx = GAME.worldWidth / 2;
  const cy = GAME.worldHeight / 2;
  player.x = cx;
  player.y = cy;
  player.facing = -Math.PI / 2;

  if (shot === 'start') {
    state.screen = 'title';
    state.timeInDay = GAME.dayLengthSec * 0.3;
    player.inv = { wood: 4, stone: 2, food: 3, fiber: 2 };
    placeNear(world, cx, cy, 'tree', -260, -120);
    placeNear(world, cx, cy, 'tree', 300, -160);
    placeNear(world, cx, cy, 'berry', -180, 140);
    placeNear(world, cx, cy, 'rock', 220, 120);
    return;
  }

  if (shot === 'day') {
    // Mid-day: a campfire and a palisade built, resources in the pack,
    // the player mid-swing at a pine.
    state.screen = 'playing';
    state.quest = { stage: 3, wood: 6, stone: 4, done: true };
    state.day = 2;
    state.timeInDay = GAME.dayLengthSec * 0.45;
    player.inv = { wood: 14, stone: 9, food: 7, fiber: 5 };
    player.health = 92;
    player.hunger = 78;
    world.addStructure('campfire', cx - 90, cy + 40);
    world.addStructure('wall', cx - 190, cy - 60);
    world.addStructure('wall', cx - 190, cy + 120);
    const tree = placeNear(world, cx, cy, 'tree', 120, -70);
    if (tree) tree.hp = 1;
    player.swing = 0.6;
    player.facing = Math.atan2(-70, 120);
    state.objective = 'Day 2: campfire lit, palisades up. Gather more before night.';
    placeNear(world, cx, cy, 'berry', -240, 150);
    placeNear(world, cx, cy, 'rock', 260, 90);
    placeNear(world, cx, cy, 'grass', 180, 170);
    fx.floatText(cx + 120, cy - 110, '+3 Wood', '#e8c96b');
    return;
  }

  if (shot === 'night') {
    // Night: wolves closing in on a lit camp, torch in hand.
    state.screen = 'playing';
    state.quest = { stage: 3, wood: 6, stone: 4, done: true };
    state.day = 3;
    state.timeInDay = GAME.dayLengthSec + GAME.nightLengthSec * 0.45;
    player.inv = { wood: 8, stone: 5, food: 4, fiber: 3 };
    player.health = 74;
    player.hunger = 55;
    player.hasAxe = true;
    player.hasTorch = true;
    world.addStructure('campfire', cx - 110, cy + 30);
    world.addStructure('wall', cx - 210, cy - 40);
    world.addStructure('wall', cx - 210, cy + 110);
    world.addStructure('wall', cx + 200, cy - 120);
    const w1 = new Wolf(cx + 330, cy - 60, 3);
    const w2 = new Wolf(cx + 260, cy + 180, 3, true); // a swift wolf, violet-eyed
    const w3 = new Wolf(cx - 320, cy + 200, 3);
    w2.hp = w2.maxHp * 0.5;
    state.wolves = [w1, w2, w3];
    player.swing = 0.5;
    player.facing = Math.atan2(-60, 330);
    fx.floatText(cx + 260, cy + 140, '-44', '#ff7a6b');
    return;
  }

  if (shot === 'end') {
    // Dawn of day 6: the win screen over a built camp.
    state.screen = 'won';
    state.quest = { stage: 3, wood: 6, stone: 4, done: true };
    state.day = 6;
    state.timeInDay = 6; // a few seconds into dawn, so the light has broken
    player.inv = { wood: 21, stone: 12, food: 9, fiber: 8 };
    player.kills = 11;
    player.gathered = 64;
    player.built = 7;
    world.addStructure('campfire', cx - 90, cy + 40);
    world.addStructure('wall', cx - 190, cy - 60);
    world.addStructure('wall', cx - 190, cy + 120);
    world.addStructure('wall', cx + 190, cy - 60);
    world.addStructure('wall', cx + 190, cy + 120);
    return;
  }

  // Unknown shot: play normally from the start screen.
  state.screen = 'title';
  void seed;
}
