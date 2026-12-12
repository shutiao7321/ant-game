export const CONFIG = {
  WIDTH: 960,
  HEIGHT: 620,
  SURFACE_Y: 340,
  CELL: 4,
  FPS: 60,

  NEST: {
    x: 480, // 移至畫布水平正中央 (WIDTH / 2)
    y: 336,
    radius: 18,
    spawnCost: 10,
    maxAnts: 280,
    eggHatchSec: 3.5,
  },

  WORKER: {
    hp: 35,
    speedEmpty: 2.1,
    speedCarry: 1.8,
    digChance: 0.45,        // 卸糧後接下挖洞任務的機率
    digStepsPerTrip: 24,    // 單隻工蟻每次接單最多能施工的步數（約 10+ 隻才能挖完一巢）
    digCooldownFrames: 120, // 完工後的休息冷卻幀數，避免同一隻連續包辦
  },

  SOLDIER: {
    hp: 130,
    atk: 1.15,
    speed: 2.35,
    aggroRange: 175,
    attackRange: 14,
    patrolMinDist: 45,
    patrolMaxDist: 460,
  },

  ENEMY: {
    hp: 115,
    atk: 0.42,
    speed: 1.0,
    aggroRange: 130,
    attackRange: 13,
    foodDrop: 45,
    spawnIntervalSec: 18,
    maxEnemies: 4,
  },
};