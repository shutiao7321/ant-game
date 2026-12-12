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
    eggHatchSec: 6.5, // 延長卵的孵化時間，讓育幼巢室可見豐富卵群
  },

  QUEEN: {
    hp: 400,
    speed: 1.25,
    layCooldownFrames: 24,
    eggsPerChamberRoam: 3, // 蟻后在單一巢室每產下 3 顆卵後，主動巡迴遷徙到其他巢室
  },

  WORKER: {
    hp: 35,
    speedEmpty: 2.2,
    speedCarry: 1.9,
    digChance: 0.55,
    nurseChance: 0.28,      // 卸糧後轉為地底內勤育幼與糧倉巡檢工蟻的機率
    digStepsPerTrip: 24,
    digCooldownFrames: 100,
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