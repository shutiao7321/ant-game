export const CONFIG = {
  WIDTH: 800,
  HEIGHT: 500,
  SURFACE_Y: 280, // y < 280 為地表，y >= 280 為地底
  CELL: 8,
  FPS: 60,

  NEST: {
    x: 130,
    y: CONFIG_SURFACE_FALLBACK(),
    radius: 16,
    spawnCost: 10,
    maxAnts: 260,
    eggHatchSec: 3.5,
  },

  WORKER: {
    hp: 35,
    speedEmpty: 2.1,
    speedCarry: 1.8,
    digChance: 0.04,
  },

  SOLDIER: {
    hp: 130,
    atk: 1.15,
    speed: 2.35,
    aggroRange: 165,
    attackRange: 14,
  },

  ENEMY: {
    hp: 115,         // 原本 220，削弱一半
    atk: 0.42,        // 原本 0.9，大幅降低咬人痛度
    speed: 1.0,       // 原本 1.25，移動略慢方便包圍
    aggroRange: 125,
    attackRange: 13,
    foodDrop: 45,
    spawnIntervalSec: 18,
    maxEnemies: 4,
  },
};

function CONFIG_SURFACE_FALLBACK() {
  return 276;
}