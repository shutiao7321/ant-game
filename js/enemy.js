import { CONFIG } from "./config.js";

export function spawnEnemy(enemies) {
  const edge = Math.floor(Math.random() * 3);
  let x, y;
  if (edge === 0) {
    x = CONFIG.WIDTH - 20;
    y = 40 + Math.random() * (CONFIG.HEIGHT - 80);
  } else if (edge === 1) {
    x = 320 + Math.random() * (CONFIG.WIDTH - 350);
    y = 20;
  } else {
    x = 320 + Math.random() * (CONFIG.WIDTH - 350);
    y = CONFIG.HEIGHT - 20;
  }

  enemies.push({
    x,
    y,
    hp: CONFIG.ENEMY.hp,
    maxHp: CONFIG.ENEMY.hp,
    angle: Math.PI + (Math.random() - 0.5),
  });
}

export function updateEnemies(state) {
  const { enemies, ants, onEnemyKilled } = state;

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];

    if (e.hp <= 0) {
      onEnemyKilled(e.x, e.y, CONFIG.ENEMY.foodDrop);
      enemies.splice(i, 1);
      continue;
    }

    let target = null;
    let minDist = CONFIG.ENEMY.aggroRange;
    for (const ant of ants) {
      const d = Math.hypot(ant.x - e.x, ant.y - e.y);
      if (d < minDist) {
        minDist = d;
        target = ant;
      }
    }

    if (target) {
      e.angle = Math.atan2(target.y - e.y, target.x - e.x);
      if (minDist > CONFIG.ENEMY.attackRange) {
        e.x += Math.cos(e.angle) * CONFIG.ENEMY.speed;
        e.y += Math.sin(e.angle) * CONFIG.ENEMY.speed;
      } else {
        target.hp -= CONFIG.ENEMY.atk;
      }
    } else {
      e.angle += (Math.random() - 0.5) * 0.25;
      const speed = CONFIG.ENEMY.speed * 0.7;
      e.x += Math.cos(e.angle) * speed;
      e.y += Math.sin(e.angle) * speed;
    }

    if (e.x < 12 || e.x > CONFIG.WIDTH - 12) {
      e.angle = Math.PI - e.angle;
      e.x = Math.max(12, Math.min(CONFIG.WIDTH - 12, e.x));
    }
    if (e.y < 12 || e.y > CONFIG.HEIGHT - 12) {
      e.angle = -e.angle;
      e.y = Math.max(12, Math.min(CONFIG.HEIGHT - 12, e.y));
    }
  }
}