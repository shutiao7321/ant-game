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

function carveTunnel(state, x, y, radiusCells = 1) {
  const gxCenter = Math.floor(x / CONFIG.CELL);
  const gyCenter = Math.floor(y / CONFIG.CELL);
  for (let dy = -radiusCells; dy <= radiusCells; dy++) {
    for (let dx = -radiusCells; dx <= radiusCells; dx++) {
      const gx = gxCenter + dx;
      const gy = gyCenter + dy;
      if (gx >= 0 && gx < state.cols && gy >= 0 && gy < state.rows) {
        const py = gy * CONFIG.CELL;
        if (py >= CONFIG.SURFACE_Y) {
          state.dug[gy * state.cols + gx] = 1;
        }
      }
    }
  }
}

export function spawnEgg(state, role) {
  // 優先放在已挖通的地底巢室附近
  let ex = CONFIG.NEST.x + (Math.random() - 0.5) * 90;
  let ey = CONFIG.SURFACE_Y + 35 + Math.random() * (CONFIG.HEIGHT - CONFIG.SURFACE_Y - 60);

  if (state.chambers.length > 0) {
    const ch = state.chambers[Math.floor(Math.random() * state.chambers.length)];
    ex = ch.x + (Math.random() - 0.5) * 20;
    ey = ch.y + (Math.random() - 0.5) * 20;
  }

  ex = Math.max(20, Math.min(CONFIG.WIDTH - 20, ex));
  ey = Math.max(CONFIG.SURFACE_Y + 14, Math.min(CONFIG.HEIGHT - 16, ey));
  carveTunnel(state, ex, ey, 1);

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

    // 地底挖洞痕跡
    if (ant.y >= CONFIG.SURFACE_Y) {
      carveTunnel(state, ant.x, ant.y, 1);
    }

    // 左右與底部邊界
    if (ant.x < 5 || ant.x > CONFIG.WIDTH - 5) {
      ant.angle = Math.PI - ant.angle;
      ant.x = Math.max(5, Math.min(CONFIG.WIDTH - 5, ant.x));
    }
    if (ant.y > CONFIG.HEIGHT - 5) {
      ant.angle = -Math.abs(ant.angle);
      ant.y = CONFIG.HEIGHT - 5;
    }
    // 頂部邊界（地表天空上限）
    if (ant.y < 5) {
      ant.angle = Math.abs(ant.angle);
      ant.y = 5;
    }
  }
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, soldierRatio, ants, eggs } = state;

  // 若正在地底挖洞築巢
  if (ant.digging) {
    const dx = ant.digTargetX - ant.x;
    const dy = ant.digTargetY - ant.y;
    const dist = Math.hypot(dx, dy);
    ant.angle = Math.atan2(dy, dx);
    ant.x += Math.cos(ant.angle) * (CONFIG.WORKER.speedEmpty * 0.75);
    ant.y += Math.sin(ant.angle) * (CONFIG.WORKER.speedEmpty * 0.75);
    carveTunnel(state, ant.x, ant.y, 1);

    if (dist < 8) {
      // 挖出一個小巢室
      carveTunnel(state, ant.x, ant.y, 2);
      state.chambers.push({ x: ant.x, y: ant.y });
      if (state.chambers.length > 10) state.chambers.shift();
      ant.digging = false;
    }
    return;
  }

  if (!ant.hasFood) {
    // 沒拿食物時盡量往地表移動找食物或跟隨費洛蒙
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

    // 若在地底且沒食物，稍微往地表方向偏
    if (ant.y > CONFIG.SURFACE_Y + 12 && Math.random() < 0.12) {
      ant.angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.7;
    }
  } else {
    // 帶著食物往地表巢穴走，並在地表留下費洛蒙
    const targetAngle = Math.atan2(nest.y - ant.y, nest.x - ant.x);
    ant.angle = targetAngle + (Math.random() - 0.5) * 0.25;

    if (ant.y < CONFIG.SURFACE_Y) {
      const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
      const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));
      pheromone[idx(gx, gy)] = Math.min(1, pheromone[idx(gx, gy)] + 0.65);
    }
  }

  const speed = ant.hasFood ? CONFIG.WORKER.speedCarry : CONFIG.WORKER.speedEmpty;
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
  } else if (Math.hypot(ant.x - nest.x, ant.y - nest.y) < nest.radius + 4) {
    ant.hasFood = false;
    nest.food += 1;
    ant.angle += Math.PI;

    // 存糧達標：扣除糧食並生出「卵」（先產卵，再孵化成新螞蟻）
    while (nest.food >= CONFIG.NEST.spawnCost && (ants.length + eggs.length) < CONFIG.NEST.maxAnts) {
      nest.food -= CONFIG.NEST.spawnCost;
      const role = Math.random() < soldierRatio ? "soldier" : "worker";
      spawnEgg(state, role);
    }

    // 卸完貨後，部分工蟻鑽進地底挖洞築巢
    if (Math.random() < CONFIG.WORKER.digChance) {
      ant.digging = true;
      ant.digTargetX = 60 + Math.random() * (CONFIG.WIDTH - 120);
      ant.digTargetY = CONFIG.SURFACE_Y + 28 + Math.random() * (CONFIG.HEIGHT - CONFIG.SURFACE_Y - 50);
    }
  }
}

function updateSoldier(ant, state) {
  const { enemies, nest } = state;

  // 兵蟻主要在地表巡邏與迎戰敵蟲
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
      ant.x += Math.cos(ant.angle) * CONFIG.SOLDIER.speed;
      ant.y += Math.sin(ant.angle) * CONFIG.SOLDIER.speed;
    } else {
      target.hp -= CONFIG.SOLDIER.atk;
    }
  } else {
    // 回到地表巢穴附近巡邏
    if (ant.y > CONFIG.SURFACE_Y - 15) {
      ant.angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.5;
    } else {
      const distFromNest = Math.hypot(ant.x - nest.x, ant.y - nest.y);
      if (distFromNest > 380) {
        ant.angle = Math.atan2(nest.y - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 0.4;
      } else {
        ant.angle += (Math.random() - 0.5) * 0.35;
      }
    }
    const speed = CONFIG.SOLDIER.speed * 0.75;
    ant.x += Math.cos(ant.angle) * speed;
    ant.y += Math.sin(ant.angle) * speed;
    if (ant.y > CONFIG.SURFACE_Y - 4) ant.y = CONFIG.SURFACE_Y - 4;
  }
}