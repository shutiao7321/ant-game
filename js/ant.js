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
    digRadiusCells: 2,
    digIsChamber: false,
    digNodeRef: null,
    digCooldown: 90,
    wobblePhase: Math.random() * Math.PI * 2,
    lastNestDist: Infinity,
    trailEndX: null,
    trailEndY: null,
    randomWalkTimer: 0,
  };
}

export function isDugAt(state, x, y) {
  if (y < CONFIG.SURFACE_Y) return true;
  const gx = Math.floor(x / CONFIG.CELL);
  const gy = Math.floor(y / CONFIG.CELL);
  if (gx < 0 || gx >= state.cols || gy < 0 || gy >= state.rows) return false;
  return state.dug[gy * state.cols + gx] === 1;
}

export function carveCircle(state, x, y, radiusCells = 1) {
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

export function carveSegment(state, x1, y1, x2, y2, radiusCells = 1) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(dist / 3));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    carveCircle(state, px, py, radiusCells);
  }
}

// 規劃清楚分明的巢狀結構：中央主豎道 + 左右分叉 + 間隔足夠的獨立巢室
function getNestStructureNodes(state) {
  if (!state._nestNodes) {
    const nestX = CONFIG.NEST.x;
    const topY = CONFIG.SURFACE_Y + 34;
    const bottomY = CONFIG.HEIGHT - 42;
    const usableH = Math.max(120, bottomY - topY);

    const y1 = topY + usableH * 0.25;
    const y2 = topY + usableH * 0.58;
    const y3 = topY + usableH * 0.88;

    const nodes = [
      // 第 1 層：主豎道下方左右兩側巢室
      { id: "n1_l", tier: 1, x: nestX - 70, y: y1, hubX: nestX, hubY: y1, carved: false },
      { id: "n1_r", tier: 1, x: nestX + 70, y: y1, hubX: nestX, hubY: y1, carved: false },
      // 第 2 層：較寬分支上的巢室
      { id: "n2_l", tier: 2, x: nestX - 135, y: y2, hubX: nestX, hubY: y2, carved: false },
      { id: "n2_c", tier: 2, x: nestX, y: y2 + 12, hubX: nestX, hubY: y2, carved: false },
      { id: "n2_r", tier: 2, x: nestX + 135, y: y2, hubX: nestX, hubY: y2, carved: false },
      // 第 3 層：深層巢室
      { id: "n3_l", tier: 3, x: nestX - 95, y: Math.min(bottomY, y3), hubX: nestX, hubY: Math.min(bottomY, y3), carved: false },
      { id: "n3_r", tier: 3, x: Math.min(CONFIG.WIDTH - 45, nestX + 95), y: Math.min(bottomY, y3), hubX: nestX, hubY: Math.min(bottomY, y3), carved: false },
    ];

    state._nestNodes = nodes;
  }
  return state._nestNodes;
}

function pickStructuredDigTask(state) {
  const nodes = getNestStructureNodes(state);
  const uncarved = nodes.filter((n) => !n.carved);

  if (uncarved.length > 0) {
    uncarved.sort((a, b) => a.tier - b.tier);
    const chosen = uncarved[0];
    return {
      fromX: chosen.hubX,
      fromY: chosen.hubY,
      tx: chosen.x,
      ty: chosen.y,
      radiusCells: 2,
      isChamber: true,
      nodeRef: chosen,
    };
  }

  return null;
}

export function spawnEgg(state, role) {
  // 只在已挖出的巢室中心生成卵
  const chamberPool = state.chambers.filter((ch) => isDugAt(state, ch.x, ch.y));
  if (chamberPool.length === 0) return;

  const ch = chamberPool[Math.floor(Math.random() * chamberPool.length)];
  state.eggs.push({
    x: ch.x,
    y: ch.y,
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

    if (ant.digCooldown > 0) ant.digCooldown -= 1;
    if (ant.randomWalkTimer > 0) ant.randomWalkTimer -= 1;
    ant.wobblePhase += 0.14;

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

function getFoodRadius(food) {
  return 6 + Math.sqrt(Math.max(0, food.amount)) * 1.4;
}

function traceConnectedFoodPheromone(ant, state, idx) {
  const { pheromone, foods, cols, rows } = state;
  const frontX = ant.x + Math.cos(ant.angle) * (CONFIG.CELL * 2);
  const frontY = ant.y + Math.sin(ant.angle) * (CONFIG.CELL * 2);
  const startGx = Math.floor(frontX / CONFIG.CELL);
  const startGy = Math.floor(frontY / CONFIG.CELL);

  if (
    startGx < 0 || startGx >= cols ||
    startGy < 0 || startGy >= rows ||
    pheromone[idx(startGx, startGy)] <= 0.02
  ) {
    return { connectedToFood: false, targetFood: null, endX: null, endY: null };
  }

  const visited = new Uint8Array(cols * rows);
  const queue = [{ gx: startGx, gy: startGy }];
  visited[idx(startGx, startGy)] = 1;

  let head = 0;
  let lastGx = startGx;
  let lastGy = startGy;
  const maxNodes = 260;

  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];

  while (head < queue.length && head < maxNodes) {
    const cur = queue[head++];
    lastGx = cur.gx;
    lastGy = cur.gy;
    const cx = cur.gx * CONFIG.CELL + CONFIG.CELL * 0.5;
    const cy = cur.gy * CONFIG.CELL + CONFIG.CELL * 0.5;

    for (const f of foods) {
      if (f.amount <= 0) continue;
      const reach = getFoodRadius(f) * 2.5 + 24;
      if (Math.hypot(f.x - cx, f.y - cy) <= reach) {
        return { connectedToFood: true, targetFood: f, endX: null, endY: null };
      }
    }

    for (const [dx, dy] of dirs) {
      const ngx = cur.gx + dx;
      const ngy = cur.gy + dy;
      if (ngx < 0 || ngx >= cols || ngy < 0 || ngy >= rows) continue;
      const nIdx = idx(ngx, ngy);
      if (visited[nIdx]) continue;
      if (pheromone[nIdx] > 0.02) {
        visited[nIdx] = 1;
        queue.push({ gx: ngx, gy: ngy });
      }
    }
  }

  return {
    connectedToFood: false,
    targetFood: null,
    endX: lastGx * CONFIG.CELL + CONFIG.CELL * 0.5,
    endY: lastGy * CONFIG.CELL + CONFIG.CELL * 0.5,
  };
}

function senseClosestToNestPheromone(grid, ant, nest, cols, rows, idx) {
  let bestAngle = ant.angle;
  let bestDistToNest = Infinity;
  let found = false;

  for (let a = -1.2; a <= 1.2; a += 0.3) {
    const checkAngle = ant.angle + a;
    const px = ant.x + Math.cos(checkAngle) * 18;
    const py = ant.y + Math.sin(checkAngle) * 18;
    const gx = Math.max(0, Math.min(cols - 1, Math.floor(px / CONFIG.CELL)));
    const gy = Math.max(0, Math.min(rows - 1, Math.floor(py / CONFIG.CELL)));
    if (grid[idx(gx, gy)] > 0.02) {
      const dNest = Math.hypot(px - nest.x, py - nest.y);
      if (dNest < bestDistToNest) {
        bestDistToNest = dNest;
        bestAngle = checkAngle;
        found = true;
      }
    }
  }

  return { bestAngle, found };
}

function normalizeAngleDiff(target, current) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, soldierRatio, ants, eggs } = state;

  if (ant.digging) {
    const dx = ant.digTargetX - ant.x;
    const dy = ant.digTargetY - ant.y;
    const dist = Math.hypot(dx, dy);
    ant.angle = Math.atan2(dy, dx);

    const digSpeed = CONFIG.WORKER.speedEmpty * 0.65;
    ant.x += Math.cos(ant.angle) * digSpeed;
    ant.y += Math.sin(ant.angle) * digSpeed;

    if (ant.y >= CONFIG.SURFACE_Y) {
      carveCircle(state, ant.x, ant.y, 1);
    }

    if (dist < 7) {
      if (ant.y >= CONFIG.SURFACE_Y) {
        carveCircle(state, ant.x, ant.y, ant.digRadiusCells);
        if (ant.digIsChamber) {
          state.chambers.push({ x: ant.digTargetX, y: ant.digTargetY });
        }
        if (ant.digNodeRef) {
          ant.digNodeRef.carved = true;
        }
      }
      ant.digging = false;
      ant.digNodeRef = null;
      ant.digCooldown = 140;
    }
    return;
  }

  const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
  const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));

  if (!ant.hasFood) {
    let nearFood = null;
    let bestNearDist = Infinity;
    for (const f of foods) {
      if (f.amount <= 0) continue;
      const d = Math.hypot(f.x - ant.x, f.y - ant.y);
      const twoRadius = getFoodRadius(f) * 2;
      if (d <= twoRadius && d < bestNearDist) {
        bestNearDist = d;
        nearFood = f;
      }
    }

    if (nearFood) {
      ant.trailEndX = null;
      ant.trailEndY = null;
      ant.randomWalkTimer = 0;
      const toFoodAngle = Math.atan2(nearFood.y - ant.y, nearFood.x - ant.x);
      ant.angle += normalizeAngleDiff(toFoodAngle, ant.angle) * 0.75;
    } else if (ant.trailEndX !== null && ant.trailEndY !== null) {
      const dEnd = Math.hypot(ant.trailEndX - ant.x, ant.trailEndY - ant.y);
      if (dEnd <= 6) {
        ant.trailEndX = null;
        ant.trailEndY = null;
        ant.randomWalkTimer = 45;
        ant.angle += (Math.random() - 0.5) * Math.PI * 1.2;
      } else {
        const toEnd = Math.atan2(ant.trailEndY - ant.y, ant.trailEndX - ant.x);
        ant.angle += normalizeAngleDiff(toEnd, ant.angle) * 0.55;
      }
    } else if (ant.randomWalkTimer > 0) {
      ant.angle += Math.sin(ant.wobblePhase) * 0.25 + (Math.random() - 0.5) * 0.85;
    } else {
      const trace = traceConnectedFoodPheromone(ant, state, idx);
      if (trace.connectedToFood && trace.targetFood) {
        const toFoodAngle = Math.atan2(trace.targetFood.y - ant.y, trace.targetFood.x - ant.x);
        ant.angle += normalizeAngleDiff(toFoodAngle, ant.angle) * 0.48 + (Math.random() - 0.5) * 0.16;
      } else if (trace.endX !== null && trace.endY !== null) {
        ant.trailEndX = trace.endX;
        ant.trailEndY = trace.endY;
        const toEnd = Math.atan2(trace.endY - ant.y, trace.endX - ant.x);
        ant.angle += normalizeAngleDiff(toEnd, ant.angle) * 0.5;
      } else {
        let sepX = 0;
        let sepY = 0;
        let nearCount = 0;
        for (let i = 0; i < ants.length; i += 2) {
          const other = ants[i];
          if (other === ant || other.hasFood || other.role !== "worker") continue;
          const dx = ant.x - other.x;
          const dy = ant.y - other.y;
          const d = Math.hypot(dx, dy);
          if (d > 0.1 && d < 18) {
            sepX += dx / d;
            sepY += dy / d;
            nearCount += 1;
          }
        }
        ant.angle += Math.sin(ant.wobblePhase) * 0.18 + (Math.random() - 0.5) * 0.65;
        if (nearCount > 2) {
          const awayAngle = Math.atan2(sepY, sepX);
          ant.angle += normalizeAngleDiff(awayAngle, ant.angle) * 0.2;
        }
      }
    }

    if (ant.y > CONFIG.SURFACE_Y + 12 && Math.random() < 0.14) {
      ant.angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.7;
    }
  } else {
    const currentDist = Math.hypot(ant.x - nest.x, ant.y - nest.y);
    const movingAwayFromNest = currentDist > ant.lastNestDist + 0.15;

    if (movingAwayFromNest) {
      ant.angle += Math.sin(ant.wobblePhase) * 0.25 + (Math.random() - 0.5) * 0.85;
    } else {
      const sensedFoodTrail = senseClosestToNestPheromone(pheromone, ant, nest, cols, rows, idx);
      if (sensedFoodTrail.found) {
        ant.angle += normalizeAngleDiff(sensedFoodTrail.bestAngle, ant.angle) * 0.5 + (Math.random() - 0.5) * 0.15;
      } else {
        ant.angle += Math.sin(ant.wobblePhase) * 0.22 + (Math.random() - 0.5) * 0.75;
      }
    }

    ant.lastNestDist = currentDist;

    if (ant.y < CONFIG.SURFACE_Y) {
      pheromone[idx(gx, gy)] = Math.min(1, pheromone[idx(gx, gy)] + 0.65);
    }
  }

  const speed = ant.hasFood ? CONFIG.WORKER.speedCarry : CONFIG.WORKER.speedEmpty;
  const nextX = ant.x + Math.cos(ant.angle) * speed;
  const nextY = ant.y + Math.sin(ant.angle) * speed;

  if (nextY >= CONFIG.SURFACE_Y && !isDugAt(state, nextX, nextY)) {
    ant.angle += (Math.random() < 0.5 ? 1 : -1) * (Math.PI * 0.65);
    return;
  }

  ant.x = nextX;
  ant.y = nextY;

  if (!ant.hasFood) {
    for (const f of foods) {
      if (f.amount > 0) {
        const d = Math.hypot(ant.x - f.x, ant.y - f.y);
        const r = getFoodRadius(f);
        if (d <= Math.max(14, r * 0.85)) {
          ant.hasFood = true;
          ant.trailEndX = null;
          ant.trailEndY = null;
          ant.randomWalkTimer = 0;
          ant.lastNestDist = Math.hypot(ant.x - nest.x, ant.y - nest.y);
          f.amount -= 1;
          ant.angle += Math.PI + (Math.random() - 0.5) * 0.8;
          break;
        }
      }
    }
  } else if (Math.hypot(ant.x - nest.x, ant.y - nest.y) < nest.radius + 5) {
    ant.hasFood = false;
    ant.lastNestDist = Infinity;
    nest.food += 1;
    ant.angle = Math.random() * Math.PI * 2;

    while (nest.food >= CONFIG.NEST.spawnCost && (ants.length + eggs.length) < CONFIG.NEST.maxAnts) {
      nest.food -= CONFIG.NEST.spawnCost;
      const role = Math.random() < soldierRatio ? "soldier" : "worker";
      spawnEgg(state, role);
    }

    if (ant.digCooldown === 0 && Math.random() < Math.max(CONFIG.WORKER.digChance, 0.35)) {
      const task = pickStructuredDigTask(state);
      if (task) {
        // 先把中央主豎道挖通到該層分叉點，再從分叉點往巢室挖
        carveSegment(state, nest.x, CONFIG.SURFACE_Y + 6, task.fromX, task.fromY, 1);
        carveSegment(state, task.fromX, task.fromY, task.tx, task.ty, 1);
        ant.x = task.fromX;
        ant.y = task.fromY;
        ant.digging = true;
        ant.digTargetX = task.tx;
        ant.digTargetY = task.ty;
        ant.digRadiusCells = task.radiusCells;
        ant.digIsChamber = task.isChamber;
        ant.digNodeRef = task.nodeRef;
      }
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

  if (ant.y >= CONFIG.SURFACE_Y) {
    const exitX = nest.x;
    const exitY = CONFIG.SURFACE_Y - 10;
    ant.angle = Math.atan2(exitY - ant.y, exitX - ant.x);
    const upSpeed = CONFIG.SOLDIER.speed * 0.85;
    let nx = ant.x + Math.cos(ant.angle) * upSpeed;
    let ny = ant.y + Math.sin(ant.angle) * upSpeed;

    if (!isDugAt(state, nx, ny)) {
      const toShaftX = Math.sign(nest.x - ant.x) * 0.35;
      ant.angle = -Math.PI / 2 + toShaftX;
      nx = ant.x + Math.cos(ant.angle) * upSpeed;
      ny = ant.y + Math.sin(ant.angle) * upSpeed;
      if (!isDugAt(state, nx, ny)) {
        ant.y = Math.max(CONFIG.SURFACE_Y - 6, ant.y - upSpeed);
        return;
      }
    }

    ant.x = nx;
    ant.y = ny;
    return;
  }

  if (target) {
    ant.angle = Math.atan2(target.y - ant.y, target.x - ant.x);
  } else {
    const dx = ant.x - nest.x;
    const dy = ant.y - nest.y;
    const distFromNest = Math.hypot(dx, dy);
    if (distFromNest < CONFIG.SOLDIER.patrolMinDist) {
      ant.angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.4;
    } else if (distFromNest > CONFIG.SOLDIER.patrolMaxDist) {
      ant.angle = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 0.4;
    } else {
      ant.angle += (Math.random() - 0.5) * 0.35;
    }
  }

  const speed = target ? CONFIG.SOLDIER.speed : CONFIG.SOLDIER.speed * 0.75;
  let nextX = ant.x + Math.cos(ant.angle) * speed;
  let nextY = ant.y + Math.sin(ant.angle) * speed;

  if (nextY >= CONFIG.SURFACE_Y) {
    nextY = CONFIG.SURFACE_Y - 5;
    ant.angle = -Math.abs(ant.angle);
  }

  const dNest = Math.hypot(nextX - nest.x, nextY - nest.y);
  if (dNest < 22) {
    ant.angle = Math.atan2(nextY - nest.y, nextX - nest.x);
    nextX = nest.x + Math.cos(ant.angle) * 22;
    nextY = nest.y + Math.sin(ant.angle) * 22;
  }

  ant.x = nextX;
  ant.y = nextY;

  if (target && minDist <= CONFIG.SOLDIER.attackRange) {
    target.hp -= CONFIG.SOLDIER.atk;
  }
}