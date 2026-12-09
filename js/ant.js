import { CONFIG } from "./config.js";

export function createAnt(x, y, role = "worker") {
  const isSoldier = role === "soldier";
  return {
    x,
    y,
    role,
    hp: isSoldier ? CONFIG.SOLDIER.hp : CONFIG.WORKER.hp,
    maxHp: isSoldier ? CONFIG.SOLDIER.hp : CONFIG.WORKER.hp,
    angle: Math.random() * Math.PI * 2,
    hasFood: false,
  };
}

export function updateAnts(state) {
  const { ants, nest, foods, enemies, pheromone, cols, rows, speedMultiplier } = state;
  const idx = (gx, gy) => gy * cols + gx;

  for (let i = ants.length - 1; i >= 0; i--) {
    const ant = ants[i];

    // 死亡移除
    if (ant.hp <= 0) {
      ants.splice(i, 1);
      continue;
    }

    if (ant.role === "soldier") {
      updateSoldier(ant, state);
    } else {
      updateWorker(ant, state, idx);
    }

    // 邊界反彈
    if (ant.x < 5 || ant.x > CONFIG.WIDTH - 5) {
      ant.angle = Math.PI - ant.angle;
      ant.x = Math.max(5, Math.min(CONFIG.WIDTH - 5, ant.x));
    }
    if (ant.y < 5 || ant.y > CONFIG.HEIGHT - 5) {
      ant.angle = -ant.angle;
      ant.y = Math.max(5, Math.min(CONFIG.HEIGHT - 5, ant.y));
    }
  }
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, speedMultiplier, soldierRatio, ants } = state;

  if (!ant.hasFood) {
    let bestAngle = ant.angle;
    let bestVal = 0.02;
    for (let a = -0.9; a <= 0.9; a += 0.3) {
      const checkAngle = ant.angle + a;
      const nx = Math.max(0, Math.min(cols - 1, Math.floor((ant.x + Math.cos(checkAngle) * 16) / CONFIG.CELL)));
      const ny = Math.max(0, Math.min(rows - 1, Math.floor((ant.y + Math.sin(checkAngle) * 16) / CONFIG.CELL)));
      const val = pheromone[idx(nx, ny)];
      if (val > bestVal) {
        bestVal = val;
        bestAngle = checkAngle;
      }
    }
    ant.angle = bestAngle + (Math.random() - 0.5) * 0.45;
  } else {
    const targetAngle = Math.atan2(nest.y - ant.y, nest.x - ant.x);
    ant.angle = targetAngle + (Math.random() - 0.5) * 0.25;

    const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
    const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));
    pheromone[idx(gx, gy)] = Math.min(1, pheromone[idx(gx, gy)] + 0.65);
  }

  const speed = (ant.hasFood ? CONFIG.WORKER.speedCarry : CONFIG.WORKER.speedEmpty) * speedMultiplier;
  ant.x += Math.cos(ant.angle) * speed;
  ant.y += Math.sin(ant.angle) * speed;

  if (!ant.hasFood) {
    for (const f of foods) {
      if (f.amount > 0 && Math.hypot(ant.x - f.x, ant.y - f.y) < 14) {
        ant.hasFood = true;
        f.amount -= 1;
        ant.angle += Math.PI;
        break;
      }
    }
  } else if (Math.hypot(ant.x - nest.x, ant.y - nest.y) < nest.radius) {
    ant.hasFood = false;
    nest.food += 1;
    ant.angle += Math.PI;

    // 存糧達標孵化新螞蟻（依比例決定兵蟻或工蟻）
    if (nest.food % CONFIG.NEST.spawnCost === 0 && ants.length < CONFIG.NEST.maxAnts) {
      const role = Math.random() < soldierRatio ? "soldier" : "worker";
      ants.push(createAnt(nest.x, nest.y, role));
    }
  }
}

function updateSoldier(ant, state) {
  const { enemies, nest, speedMultiplier } = state;

  // 尋找警戒範圍內最近的敵對昆蟲
  let target = null;
  let minDist = CONFIG.SOLDIER.aggroRange;
  for (const e of enemies) {
    const d = Math.hypot(e.x - ant.x, e.y - ant.y);
    if (d < minDist) {
      minDist = d;
      target = e;
    }
  }

  if (target) {
    ant.angle = Math.atan2(target.y - ant.y, target.x - ant.x);
    if (minDist > CONFIG.SOLDIER.attackRange) {
      const speed = CONFIG.SOLDIER.speed * speedMultiplier;
      ant.x += Math.cos(ant.angle) * speed;
      ant.y += Math.sin(ant.angle) * speed;
    } else {
      // 貼身攻擊敵蟲
      target.hp -= CONFIG.SOLDIER.atk * speedMultiplier;
    }
  } else {
    // 沒敵人時在巢穴中前場區域巡邏
    const distFromNest = Math.hypot(ant.x - nest.x, ant.y - nest.y);
    if (distFromNest > 360) {
      ant.angle = Math.atan2(nest.y - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 0.4;
    } else {
      ant.angle += (Math.random() - 0.5) * 0.35;
    }
    const speed = CONFIG.SOLDIER.speed * 0.75 * speedMultiplier;
    ant.x += Math.cos(ant.angle) * speed;
    ant.y += Math.sin(ant.angle) * speed;
  }
}