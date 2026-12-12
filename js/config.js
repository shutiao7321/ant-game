export const CONFIG = {
  WIDTH: window.innerWidth || 1440,
  HEIGHT: window.innerHeight || 860,
  SURFACE_Y: Math.round((window.innerHeight || 860) * 0.56),
  CELL: 4,
  FPS: 60,

  NEST: {
    x: Math.round((window.innerWidth || 1440) / 2),
    y: Math.round((window.innerHeight || 860) * 0.56) - 4,
    radius: 18,
    spawnCost: 10,
    maxAnts: 360,
    eggHatchSec: 1.8, // 加快卵的孵化速度
  },

  QUEEN: {
    hp: 400,
    speed: 1.25,
    layCooldownFrames: 18, // 蟻后每次產卵間隔（約 0.3 秒）
  },

  WORKER: {
    hp: 35,
    speedEmpty: 2.2,
    speedCarry: 1.9,
    digChance: 0.55,        // 卸糧後接下挖洞任務的機率
    digStepsPerTrip: 24,    // 單隻工蟻每次接單最多能施工的步數
    digCooldownFrames: 100, // 完工後的休息冷卻幀數
  },

  SOLDIER: {
    hp: 130,
    atk: 1.15,
    speed: 2.45,
    aggroRange: 190,
    attackRange: 14,
    patrolMinDist: 45,
    patrolMaxDist: 680,
  },

  ENEMY: {
    hp: 115,
    atk: 0.42,
    speed: 1.05,
    aggroRange: 140,
    attackRange: 13,
    foodDrop: 45,
    spawnIntervalSec: 16,
    maxEnemies: 5,
  },
};

export function syncConfigViewport(width, height) {
  CONFIG.WIDTH = Math.max(480, Math.floor(width));
  CONFIG.HEIGHT = Math.max(420, Math.floor(height));
  CONFIG.SURFACE_Y = Math.round(CONFIG.HEIGHT * 0.56);
  CONFIG.NEST.x = Math.round(CONFIG.WIDTH / 2);
  CONFIG.NEST.y = CONFIG.SURFACE_Y - 4;
  CONFIG.SOLDIER.patrolMaxDist = Math.max(220, Math.round(CONFIG.WIDTH * 0.47));
}