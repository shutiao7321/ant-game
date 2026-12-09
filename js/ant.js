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
    digging: false,
    digTargetX: 0,
    digTargetY: 0,
  };
}

export function isDugAt(state, x, y) {
  if (y < CONFIG.SURFACE_Y) return true;
  const gx = Math.floor(x / CONFIG.CELL);
  const gy = Math.floor(y / CONFIG.CELL);
  if (gx < 0 || gx >= state.cols || gy < 0 || gy >= state.rows) return false;
  return state.dug[gy * state.cols + gx] === 1;
}

function carveTunnel(state, x, y, radiusCells = 2) {
  const gxCenter = Math.floor(x / CONFIG.CELL);
  const gyCenter = Math.floor(y / CONFIG.CELL);
  const rSq = radiusCells * radiusCells;

  for (let dy = -radiusCells; dy <= radiusCells; dy++) {
    for (let dx = -radiusCells; dx <= radiusCells; dx++) {
      if (dx * dx + dy * dy > rSq) continue;
      const gx = gxCenter + dx;
      const gy = gyCenter + dy;
      if (gx >= 0 && gx < state.cols && gy >= 0 && gy < state.rows) {
        if (gy * CONFIG.CELL >= CONFIG.SURFACE_Y) {
          state.dug[gy * state.cols + gx] = 1;
        }
      }
    }
  }
}

export function spawnEgg(state, role) {
  let ex = CONFIG.NEST.x + (Math.random() - 0.5) * 90;
  let ey = CONFIG.SURFACE_Y + 45 + Math.random() * (CONFIG.HEIGHT - CONFIG.SURFACE_Y - 75);

  if (state.chambers.length > 0) {
    const ch = state.chambers[Math.floor(Math.random() * state.chambers.length)];
    ex = ch.x + (Math.random() - 0.5) * 22;
    ey = ch.y + (Math.random() - 0.5) * 22;
  }

  ex = Math.max(24, Math.min(CONFIG.WIDTH - 24, ex));
  ey = Math.max(CONFIG.SURFACE_Y + 18, Math.min(CONFIG.HEIGHT - 20, ey));
  carveTunnel(state, ex, ey, 3);

  state.eggs.push({
    x: ex,
    y: ey,
    role,
    timerFrames: Math.round(CONFIG.NEST.eggHatchSec * CONFIG.FPS),
    maxFrames: Math.round(CONFIG.NEST.eggHatchSec * CONFIG.FPS),
  });
}

export function updateEggs(state) {
  for (let i = state.eggs.length - 1; i >= 0; i--) {
    const egg = state.eggs[i];
    egg.timerFrames -= 1;
    if (egg.timerFrames <= 0) {
      // 孵化後留在原地（地底），兵蟻不會瞬移到地表
      state.ants.push(createAnt(egg.x, egg.y, egg.role));
      state.eggs.splice(i, 1);
    }
  }
}

export function updateAnts(state) {
  const { ants } = state;
  const idx = (gx, gy) => gy * state.cols + gx;

  for (let i = ants.length - 1; i >= 0; i--) {
    const ant = ants[i];

    if (ant.hp <= 0) {
      ants.splice(i, 1);
      continue;
    }

    if (ant.role === "soldier") {
      updateSoldier(ant, state);
    } else {
      updateWorker(ant, state, idx);
    }

    if (ant.x < 5 || ant.x > CONFIG.WIDTH - 5) {
      ant.angle = Math.PI - ant.angle;
      ant.x = Math.max(5, Math.min(CONFIG.WIDTH - 5, ant.x));
    }
    if (ant.y > CONFIG.HEIGHT - 5) {
      ant.angle = -Math.abs(ant.angle);
      ant.y = CONFIG.HEIGHT - 5;
    }
    if (ant.y < 5) {
      ant.angle = Math.abs(ant.angle);
      ant.y = 5;
    }
  }
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, soldierRatio, ants, eggs } = state;

  // 僅工蟻能挖洞築巢
  if (ant.digging) {
    const dx = ant.digTargetX - ant.x;
    const dy = ant.digTargetY - ant.y;
    const dist = Math.hypot(dx, dy);
    ant.angle = Math.atan2(dy, dx);
    const nx = ant.x + Math.cos(ant.angle) * (CONFIG.WORKER.speedEmpty * 0.75);
    const ny = ant.y + Math.sin(ant.angle) * (CONFIG.WORKER.speedEmpty * 0.75);
    ant.x = nx;
    ant.y = ny;
    carveTunnel(state, ant.x, ant.y, 2);

    if (dist < 10) {
      carveTunnel(state, ant.x, ant.y, 4);
      state.chambers.push({ x: ant.x, y: ant.y });
      if (state.chambers.length > 12) state.chambers.shift();
      ant.digging = false;
    }
    return;
  }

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

    if (ant.y > CONFIG.SURFACE_Y + 12 && Math.random() < 0.14) {
      ant.angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.7;
    }
  } else {
    const targetAngle = Math.atan2(nest.y - ant.y, nest.x - ant.x);
    ant.angle = targetAngle + (Math.random() - 0.5) * 0.25;

    if (ant.y < CONFIG.SURFACE_Y) {
      const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
      const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));
      pheromone[idx(gx, gy)] = Math.min(1, pheromone[idx(gx, gy)] + 0.65);
    }
  }

  const speed = ant.hasFood ? CONFIG.WORKER.speedCarry : CONFIG.WORKER.speedEmpty;
  const nextX = ant.x + Math.cos(ant.angle) * speed;
  const nextY = ant.y + Math.sin(ant.angle) * speed;

  // 若在地底遇到未挖開的岩土，工蟻直接挖開通行
  if (nextY >= CONFIG.SURFACE_Y && !isDugAt(state, nextX, nextY)) {
    carveTunnel(state, nextX, nextY, 2);
  }
  ant.x = nextX;
  ant.y = nextY;

  if (!ant.hasFood) {
    for (const f of foods) {
      if (f.amount > 0 && Math.hypot(ant.x - f.x, ant.y - f.y) < 14) {
        ant.hasFood = true;
        f.amount -= 1;
        ant.angle += Math.PI;
        break;
      }
    }
  } else if (Math.hypot(ant.x - nest.x, ant.y - nest.y) < nest.radius + 5) {
    ant.hasFood = false;
    nest.food += 1;
    ant.angle += Math.PI;

    while (nest.food >= CONFIG.NEST.spawnCost && (ants.length + eggs.length) < CONFIG.NEST.maxAnts) {
      nest.food -= CONFIG.NEST.spawnCost;
      const role = Math.random() < soldierRatio ? "soldier" : "worker";
      spawnEgg(state, role);
    }

    if (Math.random() < CONFIG.WORKER.digChance) {
      ant.digging = true;
      ant.digTargetX = 70 + Math.random() * (CONFIG.WIDTH - 140);
      ant.digTargetY = CONFIG.SURFACE_Y + 35 + Math.random() * (CONFIG.HEIGHT - CONFIG.SURFACE_Y - 65);
    }
  }
}

function updateSoldier(ant, state) {
  const { enemies, nest } = state;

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
  } else if (ant.y > CONFIG.SURFACE_Y - 10) {
    // 兵蟻在地底時往巢穴／地表通道方向移動，不能穿未挖開的土
    ant.angle = Math.atan2(nest.y - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 0.45;
  } else {
    const distFromNest = Math.hypot(ant.x - nest.x, ant.y - nest.y);
    if (distFromNest > 440) {
      ant.angle = Math.atan2(nest.y - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 0.4;
    } else {
      ant.angle += (Math.random() - 0.5) * 0.35;
    }
  }

  const speed = (target ? CONFIG.SOLDIER.speed : CONFIG.SOLDIER.speed * 0.75);
  const nextX = ant.x + Math.cos(ant.angle) * speed;
  const nextY = ant.y + Math.sin(ant.angle) * speed;

  // 兵蟻不能挖洞：若下一步是未挖通的地底岩土，改往巢穴方向或轉向
  if (nextY >= CONFIG.SURFACE_Y && !isDugAt(state, nextX, nextY)) {
    ant.angle = Math.atan2(nest.y - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 1.2;
    return;
  }

  ant.x = nextX;
  ant.y = nextY;

  if (target && minDist <= CONFIG.SOLDIER.attackRange) {
    target.hp -= CONFIG.SOLDIER.atk;
  }
}