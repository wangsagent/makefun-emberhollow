// Crafting and the inventory. One clear job: know the recipes, check what
// the player can afford, and apply a craft to the world and the inventory.
import { GAME, RECIPES, RESOURCE_NAMES } from './config.js';
import { clamp } from './random.js';

export function isOwned(recipeId, player) {
  return (recipeId === 'axe' && player.hasAxe) || (recipeId === 'torch' && player.hasTorch);
}

// Find open ground for a structure: straight ahead first, then fanned out
// around the player. Returns null when every nearby spot is blocked.
function findPlacement(player, world) {
  const offsets = [0, 0.55, -0.55, 1.1, -1.1, Math.PI];
  for (const off of offsets) {
    const a = player.facing + off;
    const x = player.x + Math.cos(a) * 64;
    const y = player.y + Math.sin(a) * 64;
    if (world.canPlaceStructure(x, y)) return { x, y };
  }
  return null;
}

export function canAfford(inv, cost) {
  return Object.entries(cost).every(([k, v]) => (inv[k] || 0) >= v);
}

export function missingFor(inv, cost) {
  return Object.entries(cost)
    .filter(([k, v]) => (inv[k] || 0) < v)
    .map(([k, v]) => `${RESOURCE_NAMES[k]} ${v - (inv[k] || 0)}`);
}

export function craftableList(player, world) {
  const nearFire = world.structuresNear(player.x, player.y, 190, 'campfire').length > 0;
  return RECIPES.map((r) => {
    const afford = canAfford(player.inv, r.cost);
    const blocked = r.needsFire && !nearFire;
    const owned = isOwned(r.id, player);
    return { ...r, afford, blocked, owned, missing: blocked ? ['needs a campfire nearby'] : missingFor(player.inv, r.cost) };
  });
}

export function applyCraft(recipeId, player, world) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, reason: 'No such recipe.' };
  // One axe, one torch: a second copy is wasted wood and stone.
  if (isOwned(recipe.id, player)) {
    return { ok: false, reason: `You already have a ${recipe.name}.` };
  }
  if (!canAfford(player.inv, recipe.cost)) {
    return { ok: false, reason: `Need ${missingFor(player.inv, recipe.cost).join(', ')}.` };
  }
  if (recipe.needsFire && world.structuresNear(player.x, player.y, 190, 'campfire').length === 0) {
    return { ok: false, reason: 'Cook it at a campfire.' };
  }
  // Structures need clear ground — settle the spot before spending anything.
  let spot = null;
  if (recipe.id === 'campfire' || recipe.id === 'wall') {
    spot = findPlacement(player, world);
    if (!spot) {
      return { ok: false, reason: 'No clear ground nearby — step somewhere open and try again.' };
    }
  }
  for (const [k, v] of Object.entries(recipe.cost)) player.inv[k] -= v;

  switch (recipe.id) {
    case 'campfire':
    case 'wall': {
      world.addStructure(recipe.id, spot.x, spot.y);
      player.built += 1;
      return { ok: true, message: `${recipe.name} built!` };
    }
    case 'axe':
      player.hasAxe = true;
      return { ok: true, message: 'Stone Axe crafted — gather twice as fast!' };
    case 'torch':
      player.hasTorch = true;
      return { ok: true, message: 'Torch lit — the night is less dark.' };
    case 'meal':
      player.heal(GAME.mealHeal);
      player.hunger = clamp(player.hunger + GAME.mealHunger, 0, player.maxHunger);
      return { ok: true, message: `+${GAME.mealHeal} health, +${GAME.mealHunger} hunger. Warm and full.` };
    case 'bandage':
      player.heal(GAME.bandageHeal);
      return { ok: true, message: `+${GAME.bandageHeal} health.` };
    default:
      return { ok: false, reason: 'Unknown recipe.' };
  }
}
