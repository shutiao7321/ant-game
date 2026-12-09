export const CONFIG = {
  WIDTH: 960,
  HEIGHT: 620,
  SURFACE_Y: 340,
  CELL: 4,
  FPS: 60,

  NEST: {
    x: 150,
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
    digChance: 0.015,
  },

  SOLDIER: {
    hp: 130,
    atk: 1.15,
    speed: 2.35,
    aggroRange: 175,
    attackRange: 14,
    patrolMinDist: 45,
    patrolMaxDist: 420,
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