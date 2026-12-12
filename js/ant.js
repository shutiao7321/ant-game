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
    digTask: null,
    digStepsLeft: 0,
    digCooldown: 40,
    stuckFrames: 0,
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

export function carveCircle(state, x, y, radiusCells = 2) {
  const rInt = Math.ceil(radiusCells);
  const gxCenter = Math.floor(x / CONFIG.CELL);
  const gyCenter = Math.floor(y / CONFIG.CELL);
  const rSq = radiusCells * radiusCells;

  for (let dy = -rInt; dy <= rInt; dy++) {
    for (let dx = -rInt; dx <= rInt; dx++) {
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

// 建立 6~10 個不可重疊的適中巢穴，通道數介於 N-1 到所有可能通道之間（任兩區塊間最多 1 條通道）
function getBlockNestPlan(state) {
  if (state._blockPlan) return state._blockPlan;

  state.chambers = [];

  const blockCount = 6 + Math.floor(Math.random() * 5); // 6 ~ 10 個巢穴
  const chamberRadiusCells = 7;
  const chamberRadiusPx = chamberRadiusCells * CONFIG.CELL;
  const wallGapPx = 32;
  const minSpacing = chamberRadiusPx * 2 + wallGapPx;

  const minX = 80;
  const maxX = CONFIG.WIDTH - 80;
  const minY = CONFIG.SURFACE_Y + 48;
  const maxY = CONFIG.HEIGHT - 48;

  const blocks = [];
  let attempts = 0;
  while (blocks.length < blockCount && attempts < 2500) {
    attempts += 1;
    const bx = minX + Math.random() * (maxX - minX);
    const by = minY + Math.random() * (maxY - minY);

    let overlaps = false;
    for (const b of blocks) {
      const reqDist = b.radiusCells * CONFIG.CELL + chamberRadiusPx + wallGapPx;
      if (Math.hypot(b.x - bx, b.y - by) < reqDist) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      blocks.push({
        id: blocks.length,
        x: bx,
        y: by,
        radiusCells: chamberRadiusCells,
        carvedRadius: 1,
        digProgress: 0, // 累積施工進度（需約 10~12 隻工蟻分批累積才滿）
        carved: false,
      });
    }
  }

  let fallbackGuard = 0;
  while (blocks.length < 6 && fallbackGuard < 800) {
    fallbackGuard += 1;
    const bx = minX + Math.random() * (maxX - minX);
    const by = minY + Math.random() * (maxY - minY);
    if (blocks.every((b) => Math.hypot(b.x - bx, b.y - by) >= minSpacing)) {
      blocks.push({
        id: blocks.length,
        x: bx,
        y: by,
        radiusCells: chamberRadiusCells,
        carvedRadius: 1,
        digProgress: 0,
        carved: false,
      });
    }
  }

  const connected = new Set([0]);
  const tunnels = [];
  const usedPairs = new Set();

  // 1. Prim 連通所有區塊（N-1 條通道）
  while (connected.size < blocks.length) {
    let bestA = -1;
    let bestB = -1;
    let bestDist = Infinity;

    for (const aIdx of connected) {
      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        if (connected.has(bIdx)) continue;
        const pairKey = `${Math.min(aIdx, bIdx)}-${Math.max(aIdx, bIdx)}`;
        if (usedPairs.has(pairKey)) continue;
        const d = Math.hypot(blocks[aIdx].x - blocks[bIdx].x, blocks[aIdx].y - blocks[bIdx].y);
        if (d < bestDist) {
          bestDist = d;
          bestA = aIdx;
          bestB = bIdx;
        }
      }
    }

    if (bestA === -1 || bestB === -1) break;
    const pairKey = `${Math.min(bestA, bestB)}-${Math.max(bestA, bestB)}`;
    usedPairs.add(pairKey);
    connected.add(bestB);

    tunnels.push({
      fromId: blocks[bestA].id,
      toId: blocks[bestB].id,
      fromX: blocks[bestA].x,
      fromY: blocks[bestA].y,
      toX: blocks[bestB].x,
      toY: blocks[bestB].y,
      length: bestDist,
      progress: 0, // 通道已開鑿的累積長度（px）
      direction: 0, // 0: 未定, 1: from->to, -1: to->from
      radiusCells: 1.4,
      carved: false,
    });
  }

  // 2. 隨機加一些額外通道，使總數落在 (N-1) 到所有相鄰可能通道之間
  const extraCandidates = [];
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const pairKey = `${i}-${j}`;
      if (usedPairs.has(pairKey)) continue;
      const dist = Math.hypot(blocks[i].x - blocks[j].x, blocks[i].y - blocks[j].y);
      extraCandidates.push({ i, j, pairKey, dist });
    }
  }
  extraCandidates.sort((a, b) => a.dist - b.dist);

  const maxExtra = Math.min(extraCandidates.length, Math.max(1, Math.floor(blocks.length * 0.5)));
  const extraCount = Math.floor(Math.random() * (maxExtra + 1));
  for (let k = 0; k < extraCount; k++) {
    const cand = extraCandidates[k];
    if (cand.dist > 230) continue;
    if (Math.random() < 0.65) {
      usedPairs.add(cand.pairKey);
      tunnels.push({
        fromId: blocks[cand.i].id,
        toId: blocks[cand.j].id,
        fromX: blocks[cand.i].x,
        fromY: blocks[cand.i].y,
        toX: blocks[cand.j].x,
        toY: blocks[cand.j].y,
        length: cand.dist,
        progress: 0,
        direction: 0,
        radiusCells: 1.4,
        carved: false,
      });
    }
  }

  // 挑最靠近地表巢穴的區塊接上主入口通道
  let entryBlock = blocks[0];
  let bestEntryDist = Infinity;
  for (const b of blocks) {
    const d = Math.hypot(b.x - CONFIG.NEST.x, b.y - CONFIG.SURFACE_Y);
    if (d < bestEntryDist) {
      bestEntryDist = d;
      entryBlock = b;
    }
  }

  const entranceTunnel = {
    fromX: CONFIG.NEST.x,
    fromY: CONFIG.SURFACE_Y + 4,
    toX: entryBlock.x,
    toY: entryBlock.y,
    toId: entryBlock.id,
    radiusCells: 1.4,
    carved: true,
  };

  // 開局僅打通主入口通道與首個入口巢穴的核心落腳點（半徑 2 格），其餘空間留待工蟻分批擴張
  carveSegment(state, entranceTunnel.fromX, entranceTunnel.fromY, entranceTunnel.toX, entranceTunnel.toY, 1.4);
  carveCircle(state, entryBlock.x, entryBlock.y, 2);
  entryBlock.carvedRadius = 2;
  entryBlock.digProgress = 0;
  entryBlock.carved = true;
  state.chambers.push({ x: entryBlock.x, y: entryBlock.y });

  state._blockPlan = { blocks, tunnels, entranceTunnel, entryBlockId: entryBlock.id };
  return state._blockPlan;
}

// 計算地底螞蟻（閒置工蟻／兵蟻）沿著已挖通巢室與通道返回地表出口的下一個導航目標點
function getUndergroundExitTarget(state, ant) {
  const plan = getBlockNestPlan(state);
  const { blocks, tunnels, entryBlockId } = plan;
  const entryBlock = blocks[entryBlockId];
  if (!entryBlock) {
    return { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
  }

  // BFS 建立各已挖通巢室回到 entryBlock 的最短路徑父節點
  const parentMap = new Map();
  parentMap.set(entryBlockId, null);
  const queue = [entryBlockId];
  let head = 0;

  while (head < queue.length) {
    const curId = queue[head++];
    for (const t of tunnels) {
      if (!t.carved) continue;
      let neighborId = -1;
      if (t.fromId === curId) neighborId = t.toId;
      else if (t.toId === curId) neighborId = t.fromId;

      if (neighborId !== -1 && !parentMap.has(neighborId) && blocks[neighborId]?.carved) {
        parentMap.set(neighborId, curId);
        queue.push(neighborId);
      }
    }
  }

  // 1. 檢查螞蟻是否正處於某個已挖通的巢室範圍內
  for (const b of blocks) {
    if (!b.carved) continue;
    const chamberRadiusPx = Math.max(2, b.carvedRadius) * CONFIG.CELL;
    if (Math.hypot(ant.x - b.x, ant.y - b.y) <= chamberRadiusPx) {
      if (b.id === entryBlockId) {
        return { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
      }
      const nextId = parentMap.get(b.id);
      if (nextId !== undefined && nextId !== null && blocks[nextId]) {
        return { x: blocks[nextId].x, y: blocks[nextId].y };
      }
    }
  }

  // 2. 若在通道中，找出距離最近的已挖通通道（含主入口通道），朝較靠近出口的一端前進
  let bestTarget = null;
  let bestSegDist = Infinity;

  const checkSegment = (ax, ay, bx, by, targetX, targetY) => {
    const vx = bx - ax;
    const vy = by - ay;
    const lenSq = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((ant.x - ax) * vx + (ant.y - ay) * vy) / lenSq));
    const projX = ax + vx * t;
    const projY = ay + vy * t;
    const d = Math.hypot(ant.x - projX, ant.y - projY);
    if (d < bestSegDist) {
      bestSegDist = d;
      bestTarget = { x: targetX, y: targetY };
    }
  };

  // 主入口通道：往地表出口前進
  checkSegment(
    plan.entranceTunnel.fromX,
    plan.entranceTunnel.fromY,
    plan.entranceTunnel.toX,
    plan.entranceTunnel.toY,
    state.nest.x,
    CONFIG.SURFACE_Y - 10
  );

  // 各已挖通巢室間通道：往父節點（較靠近 entryBlock）那一端前進
  for (const t of tunnels) {
    if (!t.carved) continue;
    const fromIsParent = parentMap.get(t.toId) === t.fromId;
    const targetBlk = fromIsParent ? blocks[t.fromId] : blocks[t.toId];
    if (targetBlk) {
      checkSegment(t.fromX, t.fromY, t.toX, t.toY, targetBlk.x, targetBlk.y);
    }
  }

  return bestTarget || { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
}

// 挑選下一個分批施工任務：
// 1. 優先集中擴建「已打通但尚未挖滿」的巢室（需約 10+ 隻工蟻沿邊緣分批擴張）
// 2. 當前巢室完工後，才分段開鑿通往下一個未開發巢室的通道（每隻只推進一小段）
function pickNextDigTask(state) {
  const plan = getBlockNestPlan(state);

  // 1. 優先把已經打通但半徑尚未達到目標的巢室逐步挖滿
  const growingBlock = plan.blocks.find((b) => b.carved && b.carvedRadius < b.radiusCells);
  if (growingBlock) {
    const startAngle = Math.random() * Math.PI * 2;
    const edgeDist = Math.max(4, growingBlock.carvedRadius * CONFIG.CELL * 0.75);
    return {
      kind: "expand_block",
      startX: growingBlock.x + Math.cos(startAngle) * edgeDist,
      startY: growingBlock.y + Math.sin(startAngle) * edgeDist,
      orbitAngle: startAngle,
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      ref: growingBlock,
    };
  }

  // 2. 找一條連接到「已打通巢室」且尚未挖通的通道，從目前進度點接力往前挖
  const connectedUnfinishedTunnel = plan.tunnels.find((t) => {
    if (t.carved) return false;
    const fromBlk = plan.blocks[t.fromId];
    const toBlk = plan.blocks[t.toId];
    return (fromBlk && fromBlk.carved) || (toBlk && toBlk.carved);
  });

  const nextTunnel = connectedUnfinishedTunnel || plan.tunnels.find((t) => !t.carved);
  if (nextTunnel) {
    if (nextTunnel.direction === 0) {
      const fromBlk = plan.blocks[nextTunnel.fromId];
      nextTunnel.direction = fromBlk && fromBlk.carved ? 1 : -1;
    }

    const sx = nextTunnel.direction === 1 ? nextTunnel.fromX : nextTunnel.toX;
    const sy = nextTunnel.direction === 1 ? nextTunnel.fromY : nextTunnel.toY;
    const ex = nextTunnel.direction === 1 ? nextTunnel.toX : nextTunnel.fromX;
    const ey = nextTunnel.direction === 1 ? nextTunnel.toY : nextTunnel.fromY;

    const totalLen = Math.max(1, Math.hypot(ex - sx, ey - sy));
    const ratio = Math.min(1, nextTunnel.progress / totalLen);
    const curX = sx + (ex - sx) * ratio;
    const curY = sy + (ey - sy) * ratio;

    return {
      kind: "tunnel",
      startX: curX,
      startY: curY,
      originX: sx,
      originY: sy,
      toX: ex,
      toY: ey,
      totalLen,
      ref: nextTunnel,
    };
  }

  return null;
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

export function spawnEgg(state, role) {
  const plan = getBlockNestPlan(state);
  const carvedBlocks = plan.blocks.filter((b) => b.carved);
  if (carvedBlocks.length === 0) return;

  const blk = carvedBlocks[Math.floor(Math.random() * carvedBlocks.length)];
  const spreadPx = Math.max(2, blk.carvedRadius - 1) * CONFIG.CELL * 0.4;
  const angle = Math.random() * Math.PI * 2;
  const r = Math.random() * spreadPx;

  state.eggs.push({
    x: blk.x + Math.cos(angle) * r,
    y: blk.y + Math.sin(angle) * r,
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

function finishWorkerDigShift(ant) {
  ant.digging = false;
  ant.digTask = null;
  ant.digStepsLeft = 0;
  ant.digCooldown = CONFIG.WORKER.digCooldownFrames;
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, soldierRatio, ants, eggs } = state;

  // 地底分批施工階段：每隻工蟻僅有有限的挖土配額（digStepsLeft），耗盡即收工等下一批接力
  if (ant.digging && ant.digTask) {
    const task = ant.digTask;
    const digSpeed = CONFIG.WORKER.speedEmpty * 0.32;
    ant.digStepsLeft -= 1;

    if (task.kind === "tunnel") {
      if (task.ref.carved) {
        finishWorkerDigShift(ant);
        return;
      }

      const dx = task.toX - ant.x;
      const dy = task.toY - ant.y;
      const dist = Math.hypot(dx, dy);
      ant.angle = Math.atan2(dy, dx);

      const stepX = ant.x + Math.cos(ant.angle) * digSpeed;
      const stepY = ant.y + Math.sin(ant.angle) * digSpeed;

      if (stepY >= CONFIG.SURFACE_Y) {
        carveCircle(state, stepX, stepY, 1.4);
      }
      ant.x = stepX;
      ant.y = stepY;

      // 更新通道累積進度，方便下一批工蟻直接從斷點接續往前挖
      const advanced = Math.hypot(ant.x - task.originX, ant.y - task.originY);
      task.ref.progress = Math.max(task.ref.progress, advanced);

      // 打通終點巢室：僅先挖出半徑 2 格的核心落腳點，後續擴張交給多批工蟻慢慢挖
      if (dist <= 6 || task.ref.progress >= task.totalLen) {
        if (ant.y >= CONFIG.SURFACE_Y) {
          carveCircle(state, task.toX, task.toY, 1.4);
          task.ref.carved = true;
          task.ref.progress = task.totalLen;

          const plan = getBlockNestPlan(state);
          const toBlk = plan.blocks.find((b) => Math.hypot(b.x - task.toX, b.y - task.toY) < 4);
          if (toBlk && !toBlk.carved) {
            toBlk.carved = true;
            toBlk.carvedRadius = 2;
            toBlk.digProgress = 0;
            carveCircle(state, toBlk.x, toBlk.y, 2);
            state.chambers.push({ x: toBlk.x, y: toBlk.y });
          }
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

      // 工蟻沿著目前巢室邊緣弧線移動並啃食土壁，逐步累積巢室擴張進度
      task.orbitAngle += task.orbitDir * 0.14;
      const currentEdgePx = Math.max(4, (blk.carvedRadius - 0.5) * CONFIG.CELL);
      const targetX = blk.x + Math.cos(task.orbitAngle) * currentEdgePx;
      const targetY = blk.y + Math.sin(task.orbitAngle) * currentEdgePx;

      ant.angle = Math.atan2(targetY - ant.y, targetX - ant.x);
      ant.x = targetX;
      ant.y = targetY;

      if (ant.y >= CONFIG.SURFACE_Y) {
        carveCircle(state, ant.x, ant.y, 1);
      }

      // 每 2 隻完整工班（約 48 步）才讓半徑擴大 1 格；從 2 格擴滿到 7 格需要約 10~12 隻工蟻
      blk.digProgress += 1;
      const stepsPerRadiusCell = CONFIG.WORKER.digStepsPerTrip * 2.2;
      const targetRadius = Math.min(
        blk.radiusCells,
        2 + Math.floor(blk.digProgress / stepsPerRadiusCell)
      );

      if (targetRadius > blk.carvedRadius) {
        blk.carvedRadius = targetRadius;
        carveCircle(state, blk.x, blk.y, blk.carvedRadius);
      }
    }

    // 單趟挖土體力耗盡，收工爬回地表，讓其他工蟻接力
    if (ant.digStepsLeft <= 0) {
      finishWorkerDigShift(ant);
    }
    return;
  }

  const gx = Math.max(0, Math.min(cols - 1, Math.floor(ant.x / CONFIG.CELL)));
  const gy = Math.max(0, Math.min(rows - 1, Math.floor(ant.y / CONFIG.CELL)));

  if (!ant.hasFood) {
    if (ant.y >= CONFIG.SURFACE_Y) {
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
    const fallbackAngle = findWalkableAngle(state, ant, ant.angle, speed);
    if (fallbackAngle !== null) {
      ant.angle = fallbackAngle;
      ant.x += Math.cos(ant.angle) * speed;
      ant.y += Math.sin(ant.angle) * speed;
      ant.stuckFrames = 0;
    } else {
      ant.stuckFrames += 1;
      if (ant.stuckFrames > 40) {
        const plan = getBlockNestPlan(state);
        const carved = plan.blocks.filter((b) => b.carved);
        if (carved.length > 0) {
          const nearest = carved.reduce((best, b) =>
            Math.hypot(b.x - ant.x, b.y - ant.y) < Math.hypot(best.x - ant.x, best.y - ant.y) ? b : best
          );
          ant.x = nearest.x;
          ant.y = nearest.y;
        } else {
          ant.x = nest.x;
          ant.y = CONFIG.SURFACE_Y - 6;
        }
        ant.stuckFrames = 0;
      }
    }
    return;
  }

  ant.stuckFrames = 0;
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

    if (ant.digCooldown === 0 && Math.random() < CONFIG.WORKER.digChance) {
      const task = pickNextDigTask(state);
      if (task) {
        ant.x = task.startX;
        ant.y = task.startY;
        ant.digging = true;
        ant.digTask = task;
        ant.digStepsLeft = CONFIG.WORKER.digStepsPerTrip;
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
    const exitTarget = getUndergroundExitTarget(state, ant);
    const toExit = Math.atan2(exitTarget.y - ant.y, exitTarget.x - ant.x);
    const upSpeed = CONFIG.SOLDIER.speed * 0.85;
    const walkable = findWalkableAngle(state, ant, toExit, upSpeed);
    if (walkable !== null) {
      ant.angle = walkable;
      ant.x += Math.cos(ant.angle) * upSpeed;
      ant.y += Math.sin(ant.angle) * upSpeed;
    } else {
      // 若暫時被牆壁擋住，先朝出口目標微調移動而非垂直穿牆
      ant.angle = toExit + (Math.random() - 0.5) * 0.8;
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