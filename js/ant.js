import { CONFIG } from "./config.js";
import {
  isDugAt,
  carveCircle,
  carveOrganicChamber,
  getPointAlongTunnel,
  getBlockNestPlan,
  pickNextDigTask,
  getUndergroundExitTarget,
  getUndergroundTravelWaypoint,
  getFlowFieldTargetTo,
} from "./nest.js";
import { getQueenCurrentChamber } from "./queen.js";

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
    digTraveling: false,
    digTravelFrames: 0,
    digTask: null,
    digStepsLeft: 0,
    digCooldown: 40,
    stuckFrames: 0,
    wobblePhase: Math.random() * Math.PI * 2,
    wanderBias: (Math.random() - 0.5) * 0.08,
    lastNestDist: Infinity,
    trailEndX: null,
    trailEndY: null,
    randomWalkTimer: 0,
    deliveringToQueen: false,
    storingChamberId: null,
    nursePatrolTimer: 0,
    nurseTargetBlockId: null,
    anchorX: x,
    anchorY: y,
    anchorTimer: 0,
    stallChecks: 0,
  };
}

function findWalkableAngle(state, ant, preferredAngle, speed) {
  const offsets = [0, 0.35, -0.35, 0.7, -0.7, 1.15, -1.15, 1.65, -1.65, Math.PI];
  for (const off of offsets) {
    const candidate = preferredAngle + off;
    const nx = ant.x + Math.cos(candidate) * speed;
    const ny = ant.y + Math.sin(candidate) * speed;
    if (isDugAt(state, nx, ny)) {
      return candidate;
    }
  }
  return null;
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

    // 偵測原地打轉或小範圍重複震盪：每 2 秒檢查一次淨位移，連續未脫離則傳送回巢穴
    ant.anchorTimer += 1;
    if (ant.anchorTimer >= CONFIG.FPS * 2) {
      const movedDist = Math.hypot(ant.x - ant.anchorX, ant.y - ant.anchorY);
      const isActivelyOrbitDigging = ant.digging && !ant.digTraveling && ant.digTask?.kind === "expand_block";
      if (!isActivelyOrbitDigging && movedDist < 14) {
        ant.stallChecks += 1;
        if (ant.stallChecks >= 2) {
          finishWorkerDigShift(ant);
          ant.deliveringToQueen = false;
          ant.storingChamberId = null;
          ant.nursePatrolTimer = 0;
          ant.nurseTargetBlockId = null;
          ant.trailEndX = null;
          ant.trailEndY = null;
          ant.stuckFrames = 0;
          ant.stallChecks = 0;
          ant.x = state.nest.x + (Math.random() - 0.5) * 10;
          ant.y = CONFIG.SURFACE_Y - 8;
          ant.angle = -Math.PI * (0.2 + Math.random() * 0.6);
          state.drops.push({ x: ant.x, y: ant.y, radius: 3, alpha: 0.75, color: "#38bdf8" });
        }
      } else {
        ant.stallChecks = 0;
      }
      ant.anchorX = ant.x;
      ant.anchorY = ant.y;
      ant.anchorTimer = 0;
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

function finishWorkerDigShift(ant) {
  ant.digging = false;
  ant.digTraveling = false;
  ant.digTravelFrames = 0;
  ant.digTask = null;
  ant.digStepsLeft = 0;
  ant.digCooldown = CONFIG.WORKER.digCooldownFrames;
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, ants, queen } = state;

  // 地底分批施工階段（1. 步行前往工地 -> 2. 抵達後實際揮顎開鑿）
  if (ant.digging && ant.digTask) {
    const task = ant.digTask;

    if (
      (task.kind === "tunnel" && task.ref.carved) ||
      (task.kind === "expand_block" && task.ref.carvedRadius >= task.ref.radiusCells)
    ) {
      finishWorkerDigShift(ant);
      return;
    }

    if (ant.digTraveling) {
      ant.digTravelFrames += 1;
      if (ant.digTravelFrames > 1800) {
        finishWorkerDigShift(ant);
        return;
      }

      const plan = getBlockNestPlan(state);
      const targetBlk = plan.blocks[task.targetBlockId];
      const inTargetChamber =
        targetBlk &&
        targetBlk.carved &&
        Math.hypot(targetBlk.x - ant.x, targetBlk.y - ant.y) <=
          Math.max(4, targetBlk.carvedRadius) * CONFIG.CELL + 4;

      const distToSite = Math.hypot(task.startX - ant.x, task.startY - ant.y);
      if (distToSite <= 20 || (inTargetChamber && distToSite <= 36)) {
        if (task.kind === "tunnel") {
          carveCircle(state, task.startX, task.startY, 2.3);
        }
        ant.x = task.startX;
        ant.y = task.startY;
        ant.digTraveling = false;
        ant.stuckFrames = 0;
        return;
      }

      const wp =
        getFlowFieldTargetTo(state, ant, task.startX, task.startY) ||
        getUndergroundTravelWaypoint(state, ant, task);
      const desiredAngle = Math.atan2(wp.y - ant.y, wp.x - ant.x);
      const travelSpeed = CONFIG.WORKER.speedEmpty * 0.95;
      const walkable = findWalkableAngle(state, ant, desiredAngle, travelSpeed);

      if (walkable !== null) {
        ant.angle = walkable;
        ant.x += Math.cos(ant.angle) * travelSpeed;
        ant.y += Math.sin(ant.angle) * travelSpeed;
        ant.stuckFrames = 0;
      } else if (distToSite <= 32) {
        if (task.kind === "tunnel") {
          carveCircle(state, task.startX, task.startY, 2.3);
        }
        ant.x = task.startX;
        ant.y = task.startY;
        ant.digTraveling = false;
        ant.stuckFrames = 0;
      } else {
        ant.stuckFrames += 1;
        if (ant.stuckFrames > 14) {
          carveCircle(state, wp.x, wp.y, 2.2);
          ant.x = wp.x;
          ant.y = wp.y;
          ant.stuckFrames = 0;
        }
      }
      return;
    }

    // 正式開挖階段：消耗單趟施工體力
    ant.digStepsLeft -= 1;

    if (task.kind === "tunnel") {
      const digSpeed = CONFIG.WORKER.speedEmpty * 0.36;
      task.ref.progress = Math.min(task.totalLen, task.ref.progress + digSpeed);

      const distAlong =
        task.ref.direction === 1
          ? task.ref.progress
          : Math.max(0, task.totalLen - task.ref.progress);
      const nextPt = getPointAlongTunnel(task.ref, distAlong);
      const dx = nextPt.x - ant.x;
      const dy = nextPt.y - ant.y;
      if (Math.hypot(dx, dy) > 0.01) {
        ant.angle = Math.atan2(dy, dx);
      }

      ant.x = nextPt.x;
      ant.y = nextPt.y;

      if (ant.y >= CONFIG.SURFACE_Y) {
        const organicR = 2.05 + Math.sin(task.ref.progress * 0.16) * 0.25;
        carveCircle(state, ant.x, ant.y, organicR);
      }

      if (task.ref.progress >= task.totalLen) {
        task.ref.carved = true;
        const plan = getBlockNestPlan(state);
        const targetBlkId = task.ref.direction === 1 ? task.ref.toId : task.ref.fromId;
        const toBlk = plan.blocks[targetBlkId];
        if (toBlk && !toBlk.carved) {
          toBlk.carved = true;
          toBlk.carvedRadius = 2.4;
          carveOrganicChamber(state, toBlk);
          state.chambers.push({ x: toBlk.x, y: toBlk.y });
        }
        finishWorkerDigShift(ant);
        return;
      }
    } else if (task.kind === "expand_block") {
      const blk = task.ref;
      if (blk.carvedRadius >= blk.radiusCells) {
        finishWorkerDigShift(ant);
        return;
      }

      task.orbitAngle += task.orbitDir * 0.14;
      const edgePx = Math.max(4, (blk.carvedRadius - 0.4) * CONFIG.CELL);
      const targetX = blk.x + Math.cos(task.orbitAngle) * edgePx;
      const targetY = blk.y + Math.sin(task.orbitAngle) * edgePx * 0.85;

      ant.angle = Math.atan2(targetY - ant.y, targetX - ant.x);
      ant.x = targetX;
      ant.y = targetY;

      if (ant.y >= CONFIG.SURFACE_Y) {
        carveCircle(state, ant.x, ant.y, 1.3);
      }

      blk.digProgress += 1;
      const stepsPerRadiusCell = CONFIG.WORKER.digStepsPerTrip * 1.15;
      const targetRadius = Math.min(
        blk.radiusCells,
        2.4 + Math.floor(blk.digProgress / stepsPerRadiusCell)
      );
      if (targetRadius > blk.carvedRadius) {
        blk.carvedRadius = targetRadius;
        carveOrganicChamber(state, blk);
      }
    }

    if (ant.digStepsLeft <= 0) {
      finishWorkerDigShift(ant);
    }
    return;
  }

  const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
  const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));

  if (!ant.hasFood) {
    ant.deliveringToQueen = false;
    ant.storingChamberId = null;

    // 內勤育幼／巡檢工蟻：在地底各個巢室之間巡視照料卵堆，讓地下王國充滿生機
    if (ant.nursePatrolTimer > 0 && ant.y >= CONFIG.SURFACE_Y) {
      ant.nursePatrolTimer -= 1;
      const plan = getBlockNestPlan(state);
      let targetBlk = ant.nurseTargetBlockId !== null ? plan.blocks[ant.nurseTargetBlockId] : null;
      if (!targetBlk || !targetBlk.carved || Math.hypot(targetBlk.x - ant.x, targetBlk.y - ant.y) <= 14) {
        const carvedChambers = plan.blocks.filter((b) => b.carved && !b.isEntranceVestibule);
        if (carvedChambers.length > 0) {
          targetBlk = carvedChambers[Math.floor(Math.random() * carvedChambers.length)];
          ant.nurseTargetBlockId = targetBlk.id;
        }
      }

      if (targetBlk) {
        const wp = getFlowFieldTargetTo(state, ant, targetBlk.x, targetBlk.y) || {
          x: targetBlk.x,
          y: targetBlk.y,
        };
        const toChamber = Math.atan2(wp.y - ant.y, wp.x - ant.x);
        ant.angle += normalizeAngleDiff(toChamber, ant.angle) * 0.55;
      }
    } else if (ant.y >= CONFIG.SURFACE_Y) {
      ant.nursePatrolTimer = 0;
      ant.nurseTargetBlockId = null;
      const exitTarget = getUndergroundExitTarget(state, ant);
      const toExitAngle = Math.atan2(exitTarget.y - ant.y, exitTarget.x - ant.x);
      ant.angle += normalizeAngleDiff(toExitAngle, ant.angle) * 0.65;
    } else {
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
        ant.angle += normalizeAngleDiff(toFoodAngle, ant.angle) * 0.72;
      } else if (ant.trailEndX !== null && ant.trailEndY !== null) {
        const dEnd = Math.hypot(ant.trailEndX - ant.x, ant.trailEndY - ant.y);
        if (dEnd <= 8) {
          ant.trailEndX = null;
          ant.trailEndY = null;
          ant.randomWalkTimer = 35;
          ant.wanderBias = (Math.random() - 0.5) * 0.14;
          ant.angle += (Math.random() - 0.5) * 1.1;
        } else {
          const toEnd = Math.atan2(ant.trailEndY - ant.y, ant.trailEndX - ant.x);
          ant.angle += normalizeAngleDiff(toEnd, ant.angle) * 0.52;
        }
      } else if (ant.randomWalkTimer > 0) {
        ant.wanderBias = Math.max(-0.12, Math.min(0.12, ant.wanderBias + (Math.random() - 0.5) * 0.02));
        ant.angle += ant.wanderBias + Math.sin(ant.wobblePhase * 0.5) * 0.04;
      } else {
        const trace = traceConnectedFoodPheromone(ant, state, idx);
        if (trace.connectedToFood && trace.targetFood) {
          const toFoodAngle = Math.atan2(trace.targetFood.y - ant.y, trace.targetFood.x - ant.x);
          ant.angle += normalizeAngleDiff(toFoodAngle, ant.angle) * 0.52 + (Math.random() - 0.5) * 0.06;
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
            if (d > 0.1 && d < 20) {
              sepX += dx / d;
              sepY += dy / d;
              nearCount += 1;
            }
          }
          if (nearCount > 0) {
            const awayAngle = Math.atan2(sepY, sepX);
            ant.angle += normalizeAngleDiff(awayAngle, ant.angle) * 0.14;
          }
          ant.wanderBias = Math.max(-0.1, Math.min(0.1, ant.wanderBias + (Math.random() - 0.5) * 0.015));
          ant.angle += ant.wanderBias + Math.sin(ant.wobblePhase * 0.5) * 0.035;
        }
      }
    }
  } else if (ant.storingChamberId !== null) {
    // 帶著多餘食物前往地底儲糧巢室存放
    const plan = getBlockNestPlan(state);
    const storeBlk = plan.blocks[ant.storingChamberId];
    if (!storeBlk || !storeBlk.carved) {
      ant.storingChamberId = null;
      ant.deliveringToQueen = true;
    } else {
      const wp = getFlowFieldTargetTo(state, ant, storeBlk.x, storeBlk.y) || {
        x: storeBlk.x,
        y: storeBlk.y,
      };
      const toStore = Math.atan2(wp.y - ant.y, wp.x - ant.x);
      ant.angle += normalizeAngleDiff(toStore, ant.angle) * 0.65;
    }
  } else if (ant.deliveringToQueen && queen && queen.y >= CONFIG.SURFACE_Y) {
    // 帶著食物進入地底，沿著真實網格流場走去親手交給蟻后
    const queenChamber = getQueenCurrentChamber(state, queen);
    const navTask = {
      kind: "expand_block",
      targetBlockId: queenChamber ? queenChamber.id : getBlockNestPlan(state).entryBlockId,
      startX: queen.x,
      startY: queen.y,
    };
    const wp =
      getFlowFieldTargetTo(state, ant, queen.x, queen.y) ||
      getUndergroundTravelWaypoint(state, ant, navTask);
    const toQueen = Math.atan2(wp.y - ant.y, wp.x - ant.x);
    ant.angle += normalizeAngleDiff(toQueen, ant.angle) * 0.65;
  } else {
    // 地表搬糧回程：結合費洛蒙引導與微弱巢穴方向感，讓路線收斂成清晰高速公路
    const currentDist = Math.hypot(ant.x - nest.x, ant.y - nest.y);
    const toNestAngle = Math.atan2(nest.y - ant.y, nest.x - ant.x);
    const sensedFoodTrail = senseClosestToNestPheromone(pheromone, ant, nest, cols, rows, idx);

    if (sensedFoodTrail.found) {
      ant.angle += normalizeAngleDiff(sensedFoodTrail.bestAngle, ant.angle) * 0.45;
      ant.angle += normalizeAngleDiff(toNestAngle, ant.angle) * 0.22 + (Math.random() - 0.5) * 0.06;
    } else {
      ant.angle += normalizeAngleDiff(toNestAngle, ant.angle) * 0.35 + Math.sin(ant.wobblePhase * 0.5) * 0.08;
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
    const fallbackAngle = findWalkableAngle(state, ant, ant.angle, speed);
    if (fallbackAngle !== null) {
      ant.angle = fallbackAngle;
      ant.x += Math.cos(ant.angle) * speed;
      ant.y += Math.sin(ant.angle) * speed;
      ant.stuckFrames = 0;
    } else {
      ant.angle += Math.PI + (Math.random() - 0.5) * 0.6;
      ant.stuckFrames += 1;
      if (ant.stuckFrames > 16) {
        const escapeTarget =
          ant.storingChamberId !== null
            ? getBlockNestPlan(state).blocks[ant.storingChamberId] || getUndergroundExitTarget(state, ant)
            : ant.deliveringToQueen && queen
              ? getFlowFieldTargetTo(state, ant, queen.x, queen.y) || getUndergroundExitTarget(state, ant)
              : getUndergroundExitTarget(state, ant);
        carveCircle(state, escapeTarget.x, escapeTarget.y, 1.9);
        ant.x = escapeTarget.x;
        ant.y = escapeTarget.y;
        ant.stuckFrames = 0;
      }
    }
  } else {
    ant.x = nextX;
    ant.y = nextY;
    ant.stuckFrames = 0;
  }

  if (!ant.hasFood) {
    for (const f of foods) {
      if (f.amount <= 0) continue;
      const r = getFoodRadius(f);
      if (Math.hypot(ant.x - f.x, ant.y - f.y) < r + 2) {
        f.amount -= 1;
        ant.hasFood = true;
        ant.trailEndX = null;
        ant.trailEndY = null;
        ant.randomWalkTimer = 0;
        ant.lastNestDist = Math.hypot(ant.x - nest.x, ant.y - nest.y);
        ant.angle = Math.atan2(nest.y - ant.y, nest.x - ant.x) + (Math.random() - 0.5) * 0.25;
        break;
      }
    }
  } else if (!ant.deliveringToQueen && ant.storingChamberId === null && Math.hypot(ant.x - nest.x, ant.y - nest.y) < nest.radius + 5) {
    // 抵達地表入口：若蟻后身上糧食充足，部分工蟻會將食物搬進地底儲糧室儲存；否則直接交給蟻后產卵
    if (queen && queen.y >= CONFIG.SURFACE_Y && queen.state !== "dig_first") {
      const plan = getBlockNestPlan(state);
      const storageChambers = plan.blocks.filter(
        (b) => b.carved && !b.isEntranceVestibule && b.storedFood < b.maxFood
      );
      if (queen.foodBuffer >= CONFIG.NEST.spawnCost * 2 && storageChambers.length > 0 && Math.random() < 0.6) {
        const chosen = storageChambers[Math.floor(Math.random() * storageChambers.length)];
        ant.storingChamberId = chosen.id;
      } else {
        ant.deliveringToQueen = true;
      }
      ant.x = nest.x;
      ant.y = CONFIG.SURFACE_Y + 2;
    } else {
      ant.hasFood = false;
      ant.lastNestDist = Infinity;
      nest.food += 1;
      ant.angle = Math.random() * Math.PI * 2;
      tryAssignWorkerDigTask(ant, state);
    }
  } else if (ant.storingChamberId !== null) {
    const plan = getBlockNestPlan(state);
    const storeBlk = plan.blocks[ant.storingChamberId];
    if (storeBlk && Math.hypot(ant.x - storeBlk.x, ant.y - storeBlk.y) <= Math.max(14, storeBlk.carvedRadius * CONFIG.CELL * 0.7)) {
      storeBlk.storedFood = Math.min(storeBlk.maxFood, storeBlk.storedFood + 1);
      ant.hasFood = false;
      ant.storingChamberId = null;
      ant.lastNestDist = Infinity;
      ant.angle += Math.PI;
      assignUndergroundPostDeliveryRole(ant, state);
    }
  } else if (ant.deliveringToQueen) {
    // 已進入地底交糧：走到蟻后身邊即完成交付
    if (!queen || queen.y < CONFIG.SURFACE_Y) {
      ant.hasFood = false;
      ant.deliveringToQueen = false;
      nest.food += 1;
    } else if (Math.hypot(ant.x - queen.x, ant.y - queen.y) <= 16) {
      ant.hasFood = false;
      ant.deliveringToQueen = false;
      ant.lastNestDist = Infinity;
      queen.foodBuffer += 1;
      ant.angle += Math.PI;
      assignUndergroundPostDeliveryRole(ant, state);
    }
  }
}

function assignUndergroundPostDeliveryRole(ant, state) {
  if (state.queen && state.queen.state === "dig_first") return;
  const roll = Math.random();
  if (ant.digCooldown === 0 && roll < CONFIG.WORKER.digChance) {
    const task = pickNextDigTask(state);
    if (task) {
      ant.digging = true;
      ant.digTraveling = true;
      ant.digTravelFrames = 0;
      ant.digTask = task;
      ant.digStepsLeft = CONFIG.WORKER.digStepsPerTrip;
      return;
    }
  }
  // 留在地底擔任內勤育幼／巡檢工蟻一段時間，讓地下巢室與通道充滿活動的螞蟻
  if (roll < CONFIG.WORKER.digChance + CONFIG.WORKER.nurseChance) {
    ant.nursePatrolTimer = Math.round((8 + Math.random() * 10) * CONFIG.FPS);
    ant.nurseTargetBlockId = null;
  }
}

function tryAssignWorkerDigTask(ant, state) {
  const { nest } = state;
  if (state.queen && state.queen.state === "dig_first") return;
  if (ant.digCooldown === 0 && Math.random() < CONFIG.WORKER.digChance) {
    const task = pickNextDigTask(state);
    if (task) {
      ant.x = nest.x;
      ant.y = CONFIG.SURFACE_Y + 2;
      ant.digging = true;
      ant.digTraveling = true;
      ant.digTravelFrames = 0;
      ant.digTask = task;
      ant.digStepsLeft = CONFIG.WORKER.digStepsPerTrip;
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
    const exitTarget = getUndergroundExitTarget(state, ant);
    const toExit = Math.atan2(exitTarget.y - ant.y, exitTarget.x - ant.x);
    const upSpeed = CONFIG.SOLDIER.speed * 0.85;
    const walkable = findWalkableAngle(state, ant, toExit, upSpeed);
    if (walkable !== null) {
      ant.angle = walkable;
      ant.x += Math.cos(ant.angle) * upSpeed;
      ant.y += Math.sin(ant.angle) * upSpeed;
      ant.stuckFrames = 0;
    } else {
      ant.stuckFrames += 1;
      ant.angle = toExit;
      if (ant.stuckFrames > 16) {
        carveCircle(state, exitTarget.x, exitTarget.y, 1.9);
        ant.x = exitTarget.x;
        ant.y = exitTarget.y;
        ant.stuckFrames = 0;
      }
    }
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