export const CONFIG = {
  WIDTH: 800,
  HEIGHT: 500,
  CELL: 8,
  FPS: 60,

  NEST: {
    x: 110,
    y: 250,
    radius: 18,
    spawnCost: 10,
    maxAnts: 260,
  },

  WORKER: {
    hp: 25,
    speedEmpty: 2.1,
    speedCarry: 1.8,
  },

  SOLDIER: {
    hp: 95,
    atk: 0.75,
    speed: 2.25,
    aggroRange: 150,
    attackRange: 13,
  },

  ENEMY: {
    hp: 220,
    atk: 0.9,
    speed: 1.25,
    aggroRange: 140,
    attackRange: 14,
    foodDrop: 45,
    spawnIntervalSec: 14,
    maxEnemies: 6,
  },
};