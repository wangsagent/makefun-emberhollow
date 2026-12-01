// Crafting and the inventory. One clear job: know the recipes, check what
// the player can afford, and apply a craft to the world and the inventory.
import { RECIPES, RESOURCE_NAMES } from './config.js';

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
    return { ...r, afford, blocked, missing: blocked ? ['needs a campfire nearby'] : missingFor(player.inv, r.cost) };
  });
}

export function applyCraft(recipeId, player, world) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, reason: 'No such recipe.' };
  if (!canAfford(player.inv, recipe.cost)) {
    return { ok: false, reason: `Need ${missingFor(player.inv, recipe.cost).join(', ')}.` };
  }
  if (recipe.needsFire && world.structuresNear(player.x, player.y, 190, 'campfire').length === 0) {
    return { ok: false, reason: 'Cook it at a campfire.' };
  }
  for (const [k, v] of Object.entries(recipe.cost)) player.inv[k] -= v;

  switch (recipe.id) {
    case 'campfire':
    case 'wall': {
      const a = player.facing;
      const px = player.x + Math.cos(a) * 64;
      const py = player.y + Math.sin(a) * 64;
      world.addStructure(recipe.id, px, py);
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
      player.heal(34);
      return { ok: true, message: '+34 health. Warm and full.' };
    case 'bandage':
      player.heal(16);
      return { ok: true, message: '+16 health.' };
    default:
      return { ok: false, reason: 'Unknown recipe.' };
  }
}
