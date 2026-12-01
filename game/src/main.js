// EMBERHOLLOW — the game loop and state machine. One clear job: own the
// rules (day/night, spawning, gathering, combat, winning and losing) and
// drive the renderer and the input each frame.
import { GAME } from './config.js';
import { World } from './world.js';
import { Player, Wolf, FX } from './entities.js';
import { Input } from './input.js';
import { Renderer, timeOfDay, dayLengthFor } from './render.js';
import { craftableList, applyCraft } from './crafting.js';
import { applyShot } from './shots.js';
import { sfx, unlockAudio, toggleMute } from './audio.js';
import { clamp, dist, angleTo, range } from './random.js';

const canvas = document.getElementById('game');
const input = new Input(canvas);
const renderer = new Renderer(canvas);

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || '20261130');

const state = {
  screen: 'title', // title | playing | paused | dead | won
  day: 1,
  timeInDay: 0,
  world: new World(seed),
  player: new Player(GAME.worldWidth / 2, GAME.worldHeight / 2),
  wolves: [],
  fx: new FX(),
  craftList: [],
  objective: 'Gather wood and stone — build a campfire before nightfall.',
  flashMessage: null,
  raining: false,
  rainTimer: 26,
  spawnTimer: 0,
  time: 0,
  paused: false,
  quest: { stage: 0, wood: 0, stone: 0, done: false },
  freeze: 0,
  siegeTimer: 0,
  nightSpawned: 0,
};

function setFlash(text) {
  state.flashMessage = { text, life: 2.4 };
}

function refreshCraft() {
  state.craftList = craftableList(state.player, state.world);
}

// The day-one quest chain: gather a campfire's worth of wood and stone,
// raise the campfire, be beside it at nightfall. Each finished step rings
// the little ding and moves on.
function updateQuest() {
  const q = state.quest;
  if (!q || q.done) return;
  if (q.stage === 0 && q.wood >= 6 && q.stone >= 4) {
    q.stage = 1;
    sfx.ding();
    setFlash('Materials ready! Now build a campfire.');
  } else if (q.stage === 1 && state.world.structures.some((s) => s.kind === 'campfire')) {
    q.stage = 2;
    sfx.ding();
    setFlash('Campfire built! Be beside it when night falls.');
  } else if (q.stage === 2) {
    const nearFire = state.world.structuresNear(state.player.x, state.player.y, 200, 'campfire').length > 0;
    if (timeOfDay(state).phase === 3 && nearFire) {
      q.done = true;
      sfx.ding();
      setFlash('Day 1 goals complete — you are ready for the hollow.');
    }
  }
}

function tryGatherAt(wx, wy) {
  const { player, world, fx } = state;
  // Attack a wolf first if one is close to the click.
  let wolf = null;
  let wolfD = GAME.attackRange + 30;
  for (const w of state.wolves) {
    if (!w.alive) continue;
    const d = dist(wx, wy, w.x, w.y);
    if (d < wolfD) {
      wolfD = d;
      wolf = w;
    }
  }
  if (wolf) {
    // The click picked a wolf, but the swing still has to reach it: no
    // cross-screen kills, and swings land at most once per cooldown.
    if (dist(player.x, player.y, wolf.x, wolf.y) > GAME.attackRange + wolf.radius) {
      setFlash('Too far away — get closer to strike.');
      return;
    }
    if (player.attackCooldown > 0) return;
    player.attackCooldown = GAME.attackCooldownSec;
    player.facing = angleTo(player.x, player.y, wolf.x, wolf.y);
    player.swing = 1;
    sfx.hit();
    state.freeze = 0.05; // hit-stop: the blow lands with weight
    const died = wolf.hurt(player.damage, fx, player.x, player.y);
    fx.floatText(wolf.x, wolf.y - 30, `-${player.damage}`, '#ff9d8a');
    if (died) {
      player.kills += 1;
      player.inv.food += 2;
      fx.floatText(wolf.x, wolf.y - 52, '+2 Food (wolf meat)', '#8fe388');
      sfx.wolfDie();
    }
    return;
  }
  const node = world.nearestNode(wx, wy, GAME.gatherRange + 40);
  if (!node) {
    // Clicking near the player with no target does nothing.
    return;
  }
  const dPlayer = dist(player.x, player.y, node.x, node.y);
  if (dPlayer > GAME.gatherRange + node.radius) {
    setFlash('Too far away — walk closer.');
    return;
  }
  player.facing = angleTo(player.x, player.y, node.x, node.y);
  player.swing = 1;
  if (node.kind === 'rock') sfx.mine();
  else sfx.chop();
  const yield_ = world.hitNode(node, player.gatherPower);
  state.freeze = 0.05; // hit-stop on every landed chop and strike
  fx.burst(node.x, node.y - 10, 6, node.kind === 'tree' ? '#7a9a4d' : '#b9c4cc');
  if (yield_) {
    for (const [k, v] of Object.entries(yield_)) {
      player.inv[k] = (player.inv[k] || 0) + v;
      player.gathered += v;
      if (k === 'wood') state.quest.wood += v;
      if (k === 'stone') state.quest.stone += v;
      const label = { wood: 'Wood', stone: 'Stone', food: 'Food', fiber: 'Fiber' }[k];
      fx.floatText(node.x, node.y - 34, `+${v} ${label}`, '#ffe9a8');
    }
    sfx.pickup();
    refreshCraft();
  }
}

function tryCraft(recipeId) {
  const res = applyCraft(recipeId, state.player, state.world);
  if (res.ok) {
    sfx.craft();
    setFlash(res.message);
    refreshCraft();
  } else {
    sfx.denied();
    setFlash(res.reason);
  }
}

function spawnWolves(count, quiet = false) {
  const { player } = state;
  for (let i = 0; i < count; i++) {
    const a = range(Math.random, 0, Math.PI * 2);
    const r = range(Math.random, 520, 720);
    const x = clamp(player.x + Math.cos(a) * r, 60, GAME.worldWidth - 60);
    const y = clamp(player.y + Math.sin(a) * r, 60, GAME.worldHeight - 60);
    // From the third night the pack runs swift wolves: faster, frailer.
    const swift = state.day >= GAME.swiftWolfFromDay && Math.random() < GAME.swiftWolfChance;
    state.wolves.push(new Wolf(x, y, state.day, swift));
  }
  state.nightSpawned += count;
  if (count > 0 && !quiet) {
    setFlash(`Night ${state.day}: ${count} shadewolves are hunting you!`);
    sfx.wolfHowl();
  }
}

function advanceClock(dt) {
  const prev = timeOfDay(state);
  state.timeInDay += dt;
  const cycle = dayLengthFor(state.day) + GAME.nightLengthSec;
  if (state.timeInDay >= cycle) {
    state.timeInDay -= cycle;
    state.day += 1;
    if (state.day > GAME.daysToWin) {
      state.screen = 'won';
      sfx.win();
      return;
    }
    setFlash(`Day ${state.day} — dawn breaks. The hollow stirs.`);
    sfx.dawn();
    state.objective = state.day >= 3
      ? `Day ${state.day}: hold the camp. Night brings more wolves.`
      : 'Gather, build, and be ready for nightfall.';
  }
  const now = timeOfDay(state);
  if (prev.phase !== 3 && now.phase === 3) {
    // Nightfall: the wolves arrive.
    state.nightSpawned = 0;
    state.siegeTimer = GAME.finalNightTrickleSec;
    if (state.day >= GAME.daysToWin) {
      // The fifth night is the siege: a heavy first wave, then a trickle.
      spawnWolves(GAME.finalNightBaseWolves);
      setFlash('The final night: the whole pack descends on the hollow!');
    } else {
      spawnWolves(2 + state.day);
    }
    sfx.night();
    state.objective = 'Night: stay near the fire. Wolves hunt in the dark.';
  }
  if (prev.phase === 3 && now.phase !== 3) {
    state.objective = 'Dawn. Gather and rebuild before the next night.';
  }
}

function updatePlaying(dt) {
  const { player, world, fx, input: inp } = state;
  void inp;
  // Weather: rain comes and goes.
  state.rainTimer -= dt;
  if (state.rainTimer <= 0) {
    state.raining = !state.raining;
    state.rainTimer = state.raining ? range(Math.random, 9, 16) : range(Math.random, 20, 40);
  }

  player.update(dt, input, world, fx);

  // Face the mouse in world space.
  const wx = input.mouseX + renderer.camera.x;
  const wy = input.mouseY + renderer.camera.y;
  if (dist(wx, wy, player.x, player.y) > 24) {
    player.facing = angleTo(player.x, player.y, wx, wy);
  }

  // Clicks are claimed by the craft panel first: a click on a panel row
  // crafts (or does nothing) and never falls through to the world.
  let panelClick = false;
  if (input.clicked) {
    const panelH = 34 + state.craftList.length * 30;
    const top = GAME.canvasHeight - panelH - 14;
    if (input.clickX >= 14 && input.clickX <= 394 && input.clickY >= top && input.clickY <= top + panelH) {
      panelClick = true;
      const idx = Math.floor((input.clickY - (top + 22)) / 30);
      if (idx >= 0 && idx < state.craftList.length) tryCraft(state.craftList[idx].id);
    }
  }
  // Click: chop / mine / attack. E: gather the nearest node.
  if (input.clicked && !panelClick) tryGatherAt(input.clickX + renderer.camera.x, input.clickY + renderer.camera.y);
  if (input.wasPressed('KeyE')) {
    const node = world.nearestNode(player.x, player.y, GAME.gatherRange + 50);
    if (node) tryGatherAt(node.x, node.y);
  }
  if (input.wasPressed('KeyF')) {
    if (player.eat(fx)) sfx.eat();
    else {
      sfx.denied();
      setFlash('No food to eat — gather berries or glowcaps.');
    }
  }
  if (input.wasPressed('KeyM')) {
    const m = toggleMute();
    setFlash(m ? 'Sound off.' : 'Sound on.');
  }
  if (input.wasPressed('KeyP') || input.wasPressed('Escape')) {
    state.screen = 'paused';
    setFlash('Paused — press P to continue.');
  }
  for (let i = 0; i < 6; i++) {
    if (input.wasPressed(`Digit${i + 1}`)) {
      const recipe = state.craftList[i];
      if (recipe) tryCraft(recipe.id);
    }
  }
  // Wolves hunt.
  for (const w of state.wolves) {
    if (w.alive) w.update(dt, player, world, fx, state.wolves);
  }
  state.wolves = state.wolves.filter((w) => w.alive);

  // Campfire embers.
  if (Math.random() < dt * 6) {
    const fires = world.structuresNear(player.x, player.y, 700, 'campfire');
    if (fires.length > 0) {
      const f = fires[0];
      fx.sparks(f.x, f.y - 8, 1, Math.random() < 0.5 ? '#ff9d2e' : '#ffe066');
    }
  }

  // Hit-flash timers on resource nodes run down.
  for (const n of world.nodes) {
    if (n.flashT > 0) n.flashT = Math.max(0, n.flashT - dt);
  }

  // Final-night siege: more wolves seep in until the pack is spent.
  if (timeOfDay(state).phase === 3 && state.day >= GAME.daysToWin
    && state.nightSpawned < GAME.finalNightMaxWolves) {
    state.siegeTimer -= dt;
    if (state.siegeTimer <= 0) {
      state.siegeTimer = GAME.finalNightTrickleSec;
      spawnWolves(Math.min(2, GAME.finalNightMaxWolves - state.nightSpawned), true);
    }
  }

  updateQuest();
  fx.update(dt);
  if (state.flashMessage) {
    state.flashMessage.life -= dt;
    if (state.flashMessage.life <= 0) state.flashMessage = null;
  }
  advanceClock(dt);

  if (player.health <= 0) {
    state.screen = 'dead';
    sfx.lose();
  }
}

function resetGame() {
  state.world = new World(seed + state.day * 7 + Math.floor(Math.random() * 1000));
  state.player = new Player(GAME.worldWidth / 2, GAME.worldHeight / 2);
  state.wolves = [];
  state.fx = new FX();
  state.day = 1;
  state.timeInDay = 0;
  state.screen = 'playing';
  state.objective = 'Gather wood and stone — build a campfire before nightfall.';
  state.flashMessage = null;
  state.raining = false;
  state.quest = { stage: 0, wood: 0, stone: 0, done: false };
  state.freeze = 0;
  state.siegeTimer = 0;
  state.nightSpawned = 0;
  refreshCraft();
  renderer.snapCamera(state.player);
}

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  state.time += dt;
  let consumeInput = true;

  if (state.screen === 'title') {
    if (input.clicked || input.wasPressed('Enter') || input.wasPressed('Space')) {
      state.screen = 'playing';
      unlockAudio();
      refreshCraft();
      renderer.snapCamera(state.player);
    }
  } else if (state.screen === 'playing') {
    if (state.freeze > 0) {
      // Hit-stop: a landed blow freezes the world's logic for a beat
      // while the renderer keeps drawing the frame. Particles and float
      // texts keep living, and input is buffered — not swallowed — so a
      // click or key pressed during the freeze fires on the next frame.
      state.freeze -= dt;
      state.fx.update(dt);
      consumeInput = false;
    } else {
      updatePlaying(dt);
    }
  } else if (state.screen === 'paused') {
    if (input.wasPressed('KeyP') || input.wasPressed('Escape') || input.clicked) {
      state.screen = 'playing';
    }
  } else if (state.screen === 'dead' || state.screen === 'won') {
    if (input.wasPressed('KeyR')) resetGame();
  }

  renderer.updateCamera(state.player);
  renderer.render(state);
  if (consumeInput) input.endFrame();
  requestAnimationFrame(frame);
}

// Report load failures visibly so a headless run can catch them.
window.addEventListener('error', (e) => {
  document.title = `EMBERHOLLOW ERROR: ${e.message}`;
  const el = document.getElementById('load-error');
  if (el) el.textContent = `Error: ${e.message}`;
});

// Debug handle for play-testing (read-only from the console).
window.__ember = { state, GAME };

refreshCraft();
if (shotName) {
  applyShot(state, shotName, seed);
  refreshCraft();
  renderer.snapCamera(state.player);
}
renderer.snapCamera(state.player);
requestAnimationFrame(frame);
