import { CONFIG } from "./config.js";

export function spawnEnemy(enemies) {
  const edge = Math.floor(Math.random() * 2);
  let x, y;
  if (edge === 0) {
    x = CONFIG.WIDTH - 20;
    y = 40 + Math.random() * (CONFIG.SURFACE_Y - 80);
  } else {
    x = 340 + Math.random() * (CONFIG.WIDTH - 370);
    y = 20;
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

    // 只追擊地表上的螞蟻
    let target = null;
    let minDist = CONFIG.ENEMY.aggroRange;
    for (const ant of ants) {
      if (ant.y > CONFIG.SURFACE_Y) continue;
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

    // 限制在地表範圍內
    if (e.x < 12 || e.x > CONFIG.WIDTH - 12) {
      e.angle = Math.PI - e.angle;
      e.x = Math.max(12, Math.min(CONFIG.WIDTH - 12, e.x));
    }
    if (e.y < 12) {
      e.angle = Math.abs(e.angle);
      e.y = 12;
    }
    if (e.y > CONFIG.SURFACE_Y - 8) {
      e.angle = -Math.abs(e.angle);
      e.y = CONFIG.SURFACE_Y - 8;
    }
  }
}