import { CONFIG } from "./config.js";
import {
  getBlockNestPlan,
  getPointAlongTunnel,
  carveCircle,
  carveOrganicChamber,
  pickNextDigTask,
  getUndergroundTravelWaypoint,
  getFlowFieldTargetTo,
  isDugAt,
} from "./nest.js";

// 建立蟻后實體
export function createQueen(x, y) {
  return {
    x,
    y,
    angle: Math.PI / 2,
    hp: CONFIG.QUEEN.hp,
    maxHp: CONFIG.QUEEN.hp,
    foodBuffer: 0,
    layCooldown: 0,
    eggsLaidInChamber: 0,
    roamTimer: 0,
    state: "dig_first", // 'dig_first' | 'idle_lay' | 'moving_chamber' | 'digging'
    targetBlockId: null,
    digTask: null,
    digStepsLeft: 0,
    stuckFrames: 0,
  };
}

// 計算單一巢室可容納的卵數量上限
export function getChamberEggCapacity(blk) {
  return Math.max(5, Math.round(blk.radiusCells * 1.4));
}

// 統計指定巢室目前擁有的卵數量
export function countEggsInBlock(state, blk) {
  const radiusPx = Math.max(4, blk.carvedRadius) * CONFIG.CELL + 10;
  let count = 0;
  for (const egg of state.eggs) {
    if (Math.hypot(egg.x - blk.x, egg.y - blk.y) <= radiusPx) {
      count += 1;
    }
  }
  return count;
}

// 在蟻后身邊產下一顆卵
function layEggAtQueen(state, queen, role) {
  const angle = Math.random() * Math.PI * 2;
  const dist = 4 + Math.random() * 8;
  const ex = Math.max(16, Math.min(CONFIG.WIDTH - 16, queen.x + Math.cos(angle) * dist));
  const ey = Math.max(CONFIG.SURFACE_Y + 12, Math.min(CONFIG.HEIGHT - 16, queen.y + Math.sin(angle) * dist));

  state.eggs.push({
    x: ex,
    y: ey,
    role,
    timerFrames: Math.round(CONFIG.NEST.eggHatchSec * CONFIG.FPS),
    maxFrames: Math.round(CONFIG.NEST.eggHatchSec * CONFIG.FPS),
  });
}

// 尋找還有卵空位的已開挖巢室（優先挑選與目前巢室不同的巢室，促使蟻后巡迴產卵）
function findAvailableChamber(state, queen, excludeBlockId = -1) {
  const plan = getBlockNestPlan(state);
  const candidates = plan.blocks.filter((b) => {
    if (b.isEntranceVestibule || !b.carved) return false;
    return countEggsInBlock(state, b) < getChamberEggCapacity(b);
  });

  if (candidates.length === 0) return null;

  const otherChambers = candidates.filter((b) => b.id !== excludeBlockId);
  const pool = otherChambers.length > 0 ? otherChambers : candidates;

  pool.sort(
    (a, b) => Math.hypot(a.x - queen.x, a.y - queen.y) - Math.hypot(b.x - queen.x, b.y - queen.y)
  );
  const pickRange = Math.min(pool.length, 4);
  return pool[Math.floor(Math.random() * pickRange)];
}

// 找出蟻后目前所在的巢室
export function getQueenCurrentChamber(state, queen) {
  const plan = getBlockNestPlan(state);
  for (const b of plan.blocks) {
    if (b.isEntranceVestibule || !b.carved) continue;
    const rPx = Math.max(4, b.carvedRadius) * CONFIG.CELL + 8;
    if (Math.hypot(queen.x - b.x, queen.y - b.y) <= rPx) {
      return b;
    }
  }
  return null;
}

// 更新蟻后行為：開局親挖首個巢穴 -> 接收糧食產卵 -> 巡迴各巢室產卵 -> 無空間時加入挖洞
export function updateQueen(state) {
  const queen = state.queen;
  if (!queen) return;

  const plan = getBlockNestPlan(state);
  if (queen.layCooldown > 0) queen.layCooldown -= 1;

  // 1. 開局階段：在地表的蟻后親自往下挖出第一條主通道與第一個巢室
  if (queen.state === "dig_first") {
    const firstTunnel = plan.tunnels[0];
    if (!firstTunnel || firstTunnel.carved) {
      const firstChamber = plan.blocks.find((b) => !b.isEntranceVestibule && b.carved);
      if (firstChamber) {
        queen.x = firstChamber.x;
        queen.y = firstChamber.y;
        queen.targetBlockId = firstChamber.id;
      }
      queen.state = "idle_lay";
      return;
    }

    const digSpeed = CONFIG.QUEEN.speed * 0.65;
    firstTunnel.progress = Math.min(firstTunnel.length, firstTunnel.progress + digSpeed);
    const pt = getPointAlongTunnel(firstTunnel, firstTunnel.progress);
    const dx = pt.x - queen.x;
    const dy = pt.y - queen.y;
    if (Math.hypot(dx, dy) > 0.01) {
      queen.angle = Math.atan2(dy, dx);
    }
    queen.x = pt.x;
    queen.y = pt.y;

    if (queen.y >= CONFIG.SURFACE_Y) {
      carveCircle(state, queen.x, queen.y, 1.85);
    }

    if (firstTunnel.progress >= firstTunnel.length) {
      firstTunnel.carved = true;
      const targetBlk = plan.blocks[firstTunnel.toId];
      if (targetBlk) {
        targetBlk.carved = true;
        targetBlk.carvedRadius = Math.min(targetBlk.radiusCells, 3.5);
        carveOrganicChamber(state, targetBlk);
        state.chambers.push({ x: targetBlk.x, y: targetBlk.y });
        queen.x = targetBlk.x;
        queen.y = targetBlk.y;
        queen.targetBlockId = targetBlk.id;
      }
      queen.state = "idle_lay";
    }
    return;
  }

  // 2. 蟻后親自挖洞擴巢階段（當所有巢室卵都滿且沒有空間時觸發）
  if (queen.state === "digging" && queen.digTask) {
    const task = queen.digTask;
    queen.digStepsLeft -= 1;

    if (
      (task.kind === "tunnel" && task.ref.carved) ||
      (task.kind === "expand_block" && task.ref.carvedRadius >= task.ref.radiusCells)
    ) {
      queen.digTask = null;
      queen.state = "idle_lay";
      return;
    }

    const distToSite = Math.hypot(task.startX - queen.x, task.startY - queen.y);
    if (distToSite > 14) {
      const wp =
        getFlowFieldTargetTo(state, queen, task.startX, task.startY) ||
        getUndergroundTravelWaypoint(state, queen, task);
      const ang = Math.atan2(wp.y - queen.y, wp.x - queen.x);
      queen.angle = ang;
      const nx = queen.x + Math.cos(ang) * CONFIG.QUEEN.speed;
      const ny = queen.y + Math.sin(ang) * CONFIG.QUEEN.speed;
      if (isDugAt(state, nx, ny)) {
        queen.x = nx;
        queen.y = ny;
      } else {
        queen.x = task.startX;
        queen.y = task.startY;
      }
      return;
    }

    if (task.kind === "tunnel") {
      const digSpeed = CONFIG.QUEEN.speed * 0.55;
      task.ref.progress = Math.min(task.totalLen, task.ref.progress + digSpeed);
      const distAlong =
        task.ref.direction === 1
          ? task.ref.progress
          : Math.max(0, task.totalLen - task.ref.progress);
      const nextPt = getPointAlongTunnel(task.ref, distAlong);
      queen.angle = Math.atan2(nextPt.y - queen.y, nextPt.x - queen.x);
      queen.x = nextPt.x;
      queen.y = nextPt.y;
      carveCircle(state, queen.x, queen.y, 1.75);

      if (task.ref.progress >= task.totalLen) {
        task.ref.carved = true;
        const targetBlkId = task.ref.direction === 1 ? task.ref.toId : task.ref.fromId;
        const toBlk = plan.blocks[targetBlkId];
        if (toBlk && !toBlk.carved) {
          toBlk.carved = true;
          toBlk.carvedRadius = 2.8;
          carveOrganicChamber(state, toBlk);
          state.chambers.push({ x: toBlk.x, y: toBlk.y });
        }
        queen.digTask = null;
        queen.state = "idle_lay";
      }
    } else if (task.kind === "expand_block") {
      const blk = task.ref;
      task.orbitAngle += task.orbitDir * 0.14;
      const edgePx = Math.max(4, (blk.carvedRadius - 0.4) * CONFIG.CELL);
      queen.x = blk.x + Math.cos(task.orbitAngle) * edgePx;
      queen.y = blk.y + Math.sin(task.orbitAngle) * edgePx * 0.85;
      carveCircle(state, queen.x, queen.y, 1.3);

      blk.digProgress += 1.5;
      const stepsPerRadiusCell = CONFIG.WORKER.digStepsPerTrip * 2.0;
      const targetRadius = Math.min(
        blk.radiusCells,
        2.2 + Math.floor(blk.digProgress / stepsPerRadiusCell)
      );
      if (targetRadius > blk.carvedRadius) {
        blk.carvedRadius = targetRadius;
        carveOrganicChamber(state, blk);
      }
      if (blk.carvedRadius >= blk.radiusCells) {
        queen.digTask = null;
        queen.state = "idle_lay";
      }
    }

    if (queen.digStepsLeft <= 0) {
      queen.digTask = null;
      queen.state = "idle_lay";
    }
    return;
  }

  // 3. 移動前往其他有空位的巢室
  if (queen.state === "moving_chamber") {
    const destBlk = plan.blocks[queen.targetBlockId];
    if (!destBlk || !destBlk.carved || countEggsInBlock(state, destBlk) >= getChamberEggCapacity(destBlk)) {
      queen.state = "idle_lay";
      return;
    }

    const dist = Math.hypot(destBlk.x - queen.x, destBlk.y - queen.y);
    if (dist <= 10) {
      queen.x = destBlk.x;
      queen.y = destBlk.y;
      queen.state = "idle_lay";
      queen.eggsLaidInChamber = 0;
      queen.roamTimer = 0;
      queen.stuckFrames = 0;
      return;
    }

    const navTask = {
      kind: "expand_block",
      targetBlockId: destBlk.id,
      startX: destBlk.x,
      startY: destBlk.y,
    };
    const wp =
      getFlowFieldTargetTo(state, queen, destBlk.x, destBlk.y) ||
      getUndergroundTravelWaypoint(state, queen, navTask);
    const desiredAngle = Math.atan2(wp.y - queen.y, wp.x - queen.x);
    queen.angle = desiredAngle;

    const stepX = queen.x + Math.cos(desiredAngle) * CONFIG.QUEEN.speed;
    const stepY = queen.y + Math.sin(desiredAngle) * CONFIG.QUEEN.speed;
    if (isDugAt(state, stepX, stepY)) {
      queen.x = stepX;
      queen.y = stepY;
      queen.stuckFrames = 0;
    } else {
      queen.stuckFrames += 1;
      if (queen.stuckFrames > 30) {
        queen.x = destBlk.x;
        queen.y = destBlk.y;
        queen.state = "idle_lay";
        queen.eggsLaidInChamber = 0;
        queen.roamTimer = 0;
        queen.stuckFrames = 0;
      }
    }
    return;
  }

  // 4. 在巢室內接收糧食並產卵；產下數顆卵或滿巢後巡迴換室，全巢皆滿則親自加入挖洞
  const curChamber = getQueenCurrentChamber(state, queen);
  if (!curChamber) {
    const avail = findAvailableChamber(state, queen);
    if (avail) {
      queen.targetBlockId = avail.id;
      queen.state = "moving_chamber";
    }
    return;
  }

  queen.angle += 0.02;
  const idleX = curChamber.x + Math.cos(queen.angle) * 4;
  const idleY = curChamber.y + Math.sin(queen.angle) * 3;
  if (isDugAt(state, idleX, idleY)) {
    queen.x = idleX;
    queen.y = idleY;
  }

  const curEggs = countEggsInBlock(state, curChamber);
  const curCap = getChamberEggCapacity(curChamber);
  queen.roamTimer += 1;

  const shouldRoamToNext =
    curEggs >= curCap ||
    queen.eggsLaidInChamber >= CONFIG.QUEEN.eggsPerChamberRoam ||
    queen.roamTimer >= CONFIG.FPS * 7;

  if (shouldRoamToNext) {
    const nextChamber = findAvailableChamber(state, queen, curChamber.id);
    if (nextChamber && nextChamber.id !== curChamber.id) {
      queen.targetBlockId = nextChamber.id;
      queen.state = "moving_chamber";
      return;
    }

    if (curEggs >= curCap) {
      const digTask = pickNextDigTask(state);
      if (digTask) {
        queen.digTask = digTask;
        queen.digStepsLeft = CONFIG.WORKER.digStepsPerTrip * 2;
        queen.state = "digging";
        return;
      }
    }
  }

  // 若蟻后身上糧食不足，自動從所在巢室的儲糧堆取用
  if (queen.foodBuffer < CONFIG.NEST.spawnCost && curChamber.storedFood > 0) {
    const take = Math.min(curChamber.storedFood, CONFIG.NEST.spawnCost - queen.foodBuffer);
    curChamber.storedFood -= take;
    queen.foodBuffer += take;
  }

  const totalFoodAvailable = queen.foodBuffer + state.nest.food;
  if (
    totalFoodAvailable >= CONFIG.NEST.spawnCost &&
    queen.layCooldown === 0 &&
    curEggs < curCap &&
    state.ants.length + state.eggs.length < CONFIG.NEST.maxAnts
  ) {
    let need = CONFIG.NEST.spawnCost;
    const fromQueen = Math.min(queen.foodBuffer, need);
    queen.foodBuffer -= fromQueen;
    need -= fromQueen;
    if (need > 0) {
      state.nest.food = Math.max(0, state.nest.food - need);
    }

    const role = Math.random() < state.soldierRatio ? "soldier" : "worker";
    layEggAtQueen(state, queen, role);
    queen.layCooldown = CONFIG.QUEEN.layCooldownFrames;
    queen.eggsLaidInChamber += 1;
  }
}

// 供外部（例如手動徵召兵蟻按鈕）請求蟻后優先產下一顆指定兵種的卵
export function requestQueenEgg(state, role) {
  const queen = state.queen;
  if (!queen) return false;
  if (state.nest.food + queen.foodBuffer < CONFIG.NEST.spawnCost) return false;
  if (state.ants.length + state.eggs.length >= CONFIG.NEST.maxAnts) return false;

  const curChamber = getQueenCurrentChamber(state, queen);
  if (curChamber && countEggsInBlock(state, curChamber) >= getChamberEggCapacity(curChamber)) {
    const nextChamber = findAvailableChamber(state, queen);
    if (nextChamber) {
      queen.targetBlockId = nextChamber.id;
      queen.state = "moving_chamber";
    }
    return false;
  }

  let need = CONFIG.NEST.spawnCost;
  const fromNest = Math.min(state.nest.food, need);
  state.nest.food -= fromNest;
  need -= fromNest;
  if (need > 0) {
    queen.foodBuffer = Math.max(0, queen.foodBuffer - need);
  }

  layEggAtQueen(state, queen, role);
  return true;
}