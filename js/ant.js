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
    angularVel: 0,
    hasFood: false,
    digging: false,
    digTargetX: 0,
    digTargetY: 0,
    digWave: Math.random() * Math.PI * 2,
    digCooldown: 0,
    turnTimer: Math.floor(Math.random() * 12),
    wobblePhase: Math.random() * Math.PI * 2,
  };
}

export function isDugAt(state, x, y) {
  if (y < CONFIG.SURFACE_Y) return true;
  const gx = Math.floor(x / CONFIG.CELL);
  const gy = Math.floor(y / CONFIG.CELL);
  if (gx < 0 || gx >= state.cols || gy < 0 || gy >= state.rows) return false;
  return state.dug[gy * state.cols + gx] === 1;
}

export function carveCircle(state, x, y, radiusCells = 2) {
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
          state.dug[gy * COLS_SAFE(state) + gx] = 1;
        }
      }
    }
  }
}

function COLS_SAFE(state) {
  return state.cols;
}

export function carveSegment(state, x1, y1, x2, y2, radiusCells = 2) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(dist / 3));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    carveCircle(state, px, py, radiusCells);
  }
}

export function spawnEgg(state, role) {
  let ex = CONFIG.NEST.x + (Math.random() - 0.5) * 60;
  let ey = CONFIG.SURFACE_Y + 50 + Math.random() * (CONFIG.HEIGHT - CONFIG.SURFACE_Y - 85);

  if (state.chambers.length > 0) {
    const ch = state.chambers[Math.floor(Math.random() * state.chambers.length)];
    ex = ch.x + (Math.random() - 0.5) * 16;
    ey = ch.y + (Math.random() - 0.5) * 12;
  }

  ex = Math.max(28, Math.min(CONFIG.WIDTH - 28, ex));
  ey = Math.max(CONFIG.SURFACE_Y + 20, Math.min(CONFIG.HEIGHT - 22, ey));
  carveCircle(state, ex, ey, 2);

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

function steerSmooth(ant, desiredAngle, maxTurnSpeed = 0.08, inertia = 0.78) {
  let diff = desiredAngle - ant.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const targetVel = Math.max(-maxTurnSpeed, Math.min(maxTurnSpeed, diff * 0.28));
  ant.angularVel = ant.angularVel * inertia + targetVel * (1 - inertia);
  ant.angle += ant.angularVel;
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

    if (ant.digCooldown > 0) ant.digCooldown -= 1;
    if (ant.turnTimer > 0) ant.turnTimer -= 1;
    ant.wobblePhase += 0.06;

    if (ant.role === "soldier") {
      updateSoldier(ant, state);
    } else {
      updateWorker(ant, state, idx);
    }

    if (ant.x < 6 || ant.x > CONFIG.WIDTH - 6) {
      ant.angle = Math.PI - ant.angle;
      ant.angularVel = 0;
      ant.x = Math.max(6, Math.min(CONFIG.WIDTH - 6, ant.x));
    }
    if (ant.y > CONFIG.HEIGHT - 6) {
      ant.angle = -Math.abs(ant.angle);
      ant.angularVel = 0;
      ant.y = CONFIG.HEIGHT - 6;
    }
    if (ant.y < 6) {
      ant.angle = Math.abs(ant.angle);
      ant.angularVel = 0;
      ant.y = 6;
    }
  }
}

function senseGrid(grid, ant, cols, rows, idx) {
  let bestAngle = ant.angle;
  let bestVal = 0.025;
  for (let a = -0.9; a <= 0.9; a += 0.3) {
    const checkAngle = ant.angle + a;
    const nx = Math.max(0, Math.min(cols - 1, Math.floor((ant.x + Math.cos(checkAngle) * 20) / CONFIG.CELL)));
    const ny = Math.max(0, Math.min(rows - 1, Math.floor((ant.y + Math.sin(checkAngle) * 20) / CONFIG.CELL)));
    const val = grid[idx(nx, ny)];
    if (val > bestVal) {
      bestVal = val;
      bestAngle = checkAngle;
    }
  }
  return { bestAngle, found: bestVal > 0.025 };
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, homePheromone, cols, rows, soldierRatio, ants, eggs } = state;

  // 蜿蜒挖洞並建立巢狀通道網
  if (ant.digging) {
    ant.digWave += 0.11;
    const dx = ant.digTargetX - ant.x;
    const dy = ant.digTargetY - ant.y;
    const dist = Math.hypot(dx, dy);

    const baseToTarget = Math.atan2(dy, dx);
    const curveOffset = Math.sin(ant.digWave) * 0.65;
    steerSmooth(ant, baseToTarget + curveOffset, 0.075, 0.82);

    const prevX = ant.x;
    const prevY = ant.y;
    const digSpeed = CONFIG.WORKER.speedEmpty * 0.42;
    ant.x += Math.cos(ant.angle) * digSpeed;
    ant.y += Math.sin(ant.angle) * digSpeed;

    carveSegment(state, prevX, prevY, ant.x, ant.y, 2);

    if (dist < 14) {
      const chamber = { x: ant.x, y: ant.y, rx: 18, ry: 12 };
      state.chambers.push(chamber);
      if (state.chambers.length > 14) state.chambers.shift();
      carveCircle(state, chamber.x, chamber.y, 4);

      // 連接到鄰近巢室形成巢狀結構
      let nearest = null;
      let bestDist = Infinity;
      for (const other of state.chambers) {
        if (other === chamber) continue;
        const d = Math.hypot(other.x - chamber.x, other.y - chamber.y);
        if (d < bestDist) {
          bestDist = d;
          nearest = other;
        }
      }
      if (nearest) {
        const midX = (chamber.x + nearest.x) * 0.5 + (Math.random() - 0.5) * 26;
        const midY = (chamber.y + nearest.y) * 0.5 + (Math.random() - 0.5) * 18;
        state.links.push({ x1: chamber.x, y1: chamber.y, cx: midX, cy: midY, x2: nearest.x, y2: nearest.y });
        carveSegment(state, chamber.x, chamber.y, midX, midY, 2);
        carveSegment(state, midX, midY, nearest.x, nearest.y, 2);
        if (state.links.length > 24) state.links.shift();
      }

      ant.digging = false;
      ant.digCooldown = 300;
    }
    return;
  }

  const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
  const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));

  if (ant.turnTimer === 0) {
    ant.turnTimer = 10 + Math.floor(Math.random() * 12);

    if (!ant.hasFood) {
      if (ant.y < CONFIG.SURFACE_Y) {
        const distNest = Math.hypot(ant.x - nest.x, ant.y - nest.y);
        const trailStrength = Math.max(0.05, 0.7 - distNest / 1000);
        homePheromone[idx(gx, gy)] = Math.max(homePheromone[idx(gx, gy)], trailStrength);
      }

      const sensedFood = senseGrid(pheromone, ant, cols, rows, idx);
      let desired = sensedFood.found
        ? sensedFood.bestAngle + (Math.random() - 0.5) * 0.22
        : ant.angle + (Math.random() - 0.5) * 0.45;

      if (ant.y > CONFIG.SURFACE_Y + 14 && Math.random() < 0.25) {
        desired = -Math.PI / 2 + (Math.random() - 0.5) * 0.5;
      }
      steerSmooth(ant, desired, 0.085, 0.78);
    } else {
      const sensedHome = senseGrid(homePheromone, ant, cols, rows, idx);
      let desired = sensedHome.found
        ? sensedHome.bestAngle + (Math.random() - 0.5) * 0.2
        : ant.angle + Math.sin(ant.wobblePhase) * 0.25 + (Math.random() - 0.5) * 0.4;

      steerSmooth(ant, desired, 0.08, 0.8);
    }
  } else {
    steerSmooth(ant, ant.angle, 0.05, 0.85);
  }

  if (ant.hasFood && ant.y < CONFIG.SURFACE_Y) {
    pheromone[idx(gx, gy)] = Math.min(1, pheromone[idx(gx, gy)] + 0.65);
  }

  const speed = ant.hasFood ? CONFIG.WORKER.speedCarry : CONFIG.WORKER.speedEmpty;
  const nextX = ant.x + Math.cos(ant.angle) * speed;
  const nextY = ant.y + Math.sin(ant.angle) * speed;

  if (nextY >= CONFIG.SURFACE_Y && !isDugAt(state, nextX, nextY)) {
    ant.angle += (Math.random() < 0.5 ? 1 : -1) * (Math.PI * 0.65);
    ant.angularVel = 0;
    return;
  }

  ant.x = nextX;
  ant.y = nextY;

  if (!ant.hasFood) {
    for (const f of foods) {
      if (f.amount > 0 && Math.hypot(ant.x - f.x, ant.y - f.y) < 14) {
        ant.hasFood = true;
        f.amount -= 1;
        ant.angle += Math.PI + (Math.random() - 0.5) * 0.6;
        ant.angularVel = 0;
        break;
      }
    }
  } else if (Math.hypot(ant.x - nest.x, ant.y - nest.y) < nest.radius + 5) {
    ant.hasFood = false;
    nest.food += 1;
    ant.angle = Math.random() * Math.PI * 2;
    ant.angularVel = 0;

    while (nest.food >= CONFIG.NEST.spawnCost && (ants.length + eggs.length) < CONFIG.NEST.maxAnts) {
      nest.food -= CONFIG.NEST.spawnCost;
      const role = Math.random() < soldierRatio ? "soldier" : "worker";
      spawnEgg(state, role);
    }

    if (ant.digCooldown === 0 && Math.random() < CONFIG.WORKER.digChance) {
      ant.digging = true;
      ant.digWave = Math.random() * Math.PI * 2;
      ant.digTargetX = 75 + Math.random() * (CONFIG.WIDTH - 150);
      ant.digTargetY = CONFIG.SURFACE_Y + 40 + Math.random() * (CONFIG.HEIGHT - CONFIG.SURFACE_Y - 70);
    }
  }
}

function updateSoldier(ant, state) {
  const { enemies, nest } = state;

  let target = null;
  let minDist = CONFIG.SOLDIER.aggroRange;
  for (const e of enemies) {
    if (e.y > CONFIG.SURFACE_Y) continue;
    const d = Math.hypot(e.x - ant.x, e.y - ant.y);
    if (d < minDist) {
      minDist = d;
      target = e;
    }
  }

  if (target && ant.y <= CONFIG.SURFACE_Y) {
    steerSmooth(ant, Math.atan2(target.y - ant.y, target.x - ant.x), 0.12, 0.7);
  } else if (ant.turnTimer === 0) {
    ant.turnTimer = 14 + Math.floor(Math.random() * 14);
    if (ant.y >= CONFIG.SURFACE_Y) {
      const exitAngle = Math.atan2((CONFIG.SURFACE_Y - 6) - ant.y, nest.x - ant.x);
      steerSmooth(ant, exitAngle + (Math.random() - 0.5) * 0.25, 0.08, 0.8);
    } else {
      const dx = ant.x - nest.x;
      const dy = ant.y - nest.y;
      const distFromNest = Math.hypot(dx, dy);
      let desired = ant.angle + (Math.random() - 0.5) * 0.4;
      if (distFromNest < CONFIG.SOLDIER.patrolMinDist) {
        desired = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.3;
      } else if (distFromNest > CONFIG.SOLDIER.patrolMaxDist) {
        desired = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 0.3;
      }
      steerSmooth(ant, desired, 0.07, 0.82);
    }
  } else {
    steerSmooth(ant, ant.angle, 0.05, 0.85);
  }

  const speed = target ? CONFIG.SOLDIER.speed : CONFIG.SOLDIER.speed * 0.75;
  let nextX = ant.x + Math.cos(ant.angle) * speed;
  let nextY = ant.y + Math.sin(ant.angle) * speed;

  if (nextY >= CONFIG.SURFACE_Y && !isDugAt(state, nextX, nextY)) {
    ant.angle = Math.atan2((CONFIG.SURFACE_Y - 6) - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 0.5;
    ant.angularVel = 0;
    nextX = ant.x + Math.cos(ant.angle) * speed;
    nextY = ant.y + Math.sin(ant.angle) * speed;
    if (nextY >= CONFIG.SURFACE_Y && !isDugAt(state, nextX, nextY)) {
      ant.angle += Math.PI * 0.7;
      return;
    }
  }

  if (nextY < CONFIG.SURFACE_Y) {
    const dNest = Math.hypot(nextX - nest.x, nextY - nest.y);
    if (dNest < 22) {
      ant.angle = Math.atan2(nextY - nest.y, nextX - nest.x);
      nextX = nest.x + Math.cos(ant.angle) * 22;
      nextY = nest.y + Math.sin(ant.angle) * 22;
    }
    if (nextY > CONFIG.SURFACE_Y - 5) nextY = CONFIG.SURFACE_Y - 5;
  }

  ant.x = nextX;
  ant.y = nextY;

  if (target && ant.y <= CONFIG.SURFACE_Y && minDist <= CONFIG.SOLDIER.attackRange) {
    target.hp -= CONFIG.SOLDIER.atk;
  }
}