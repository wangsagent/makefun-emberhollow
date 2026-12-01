// EMBERHOLLOW — tuning constants. One clear job: every number the game
// balances on lives here so the rest of the code reads as behaviour.
export const GAME = {
  title: 'EMBERHOLLOW',
  subtitle: 'Survive five days in the hollow',
  canvasWidth: 1280,
  canvasHeight: 720,
  worldWidth: 3200,
  worldHeight: 2400,
  tile: 64,
  dayLengthSec: 75,
  nightLengthSec: 55,
  daysToWin: 5,
  playerSpeed: 205,
  rollSpeed: 520,
  rollTimeSec: 0.22,
  rollCooldownSec: 0.9,
  gatherRange: 92,
  attackRange: 96,
  axeDamage: 34,
  wolfDamage: 9,
  wolfSpeed: 132,
  wolfHealth: 55,
  hungerDrainPerSec: 0.55,
  hungerStarveDps: 2.2,
  healthRegenNearFirePerSec: 2.5,
  fireLightRadius: 260,
  playerLightRadius: 190,
  torchLightRadius: 150,
  berryHeal: 12,
  mealHeal: 34,
  bandageHeal: 16,
};

export const RECIPES = [
  {
    id: 'campfire',
    name: 'Campfire',
    cost: { wood: 6, stone: 4 },
    desc: 'Warmth, light and a place to cook. Heals you nearby.',
    key: '1',
  },
  {
    id: 'axe',
    name: 'Stone Axe',
    cost: { wood: 3, stone: 2 },
    desc: 'Gather twice as fast, hit twice as hard.',
    key: '2',
  },
  {
    id: 'torch',
    name: 'Torch',
    cost: { wood: 2, fiber: 1 },
    desc: 'Carry light with you through the night.',
    key: '3',
  },
  {
    id: 'wall',
    name: 'Palisade',
    cost: { wood: 4 },
    desc: 'A wooden wall. Wolves must chew through it.',
    key: '4',
  },
  {
    id: 'meal',
    name: 'Cooked Meal',
    cost: { food: 3 },
    desc: 'Needs a campfire nearby. Restores 34 health.',
    key: '5',
    needsFire: true,
  },
  {
    id: 'bandage',
    name: 'Fiber Bandage',
    cost: { fiber: 2 },
    desc: 'Restores 16 health, anywhere.',
    key: '6',
  },
];

export const RESOURCE_NAMES = { wood: 'Wood', stone: 'Stone', food: 'Food', fiber: 'Fiber' };

export const DAY_PHASES = [
  { name: 'Dawn', sky: '#f7c873' },
  { name: 'Day', sky: '#a8d8ea' },
  { name: 'Dusk', sky: '#e8956b' },
  { name: 'Night', sky: '#101a33' },
];
