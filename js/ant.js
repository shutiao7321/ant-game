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
    digTraveling: false,
    digTravelFrames: 0,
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

// 挖掘有機不規則形狀的巢室（由多個微幅偏移、不同比例的圓團疊合而成，避免標準幾何正圓）
function carveOrganicChamber(state, blk, scaleRatio = 1) {
  const maxR = Math.max(2, blk.carvedRadius * scaleRatio);
  for (const lobe of blk.lobes) {
    const lx = blk.x + lobe.dx * scaleRatio;
    const ly = blk.y + lobe.dy * scaleRatio;
    const lr = Math.max(1.5, lobe.r * (maxR / blk.radiusCells));
    carveCircle(state, lx, ly, lr);
  }
}

// 產生兩點之間自然蜿蜒曲折的路徑點陣列，打破筆直線段幾何感
function buildOrganicTunnelPoints(x1, y1, x2, y2) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const segCount = Math.max(3, Math.min(7, Math.round(dist / 34)));
  const nx = -(y2 - y1) / (dist || 1);
  const ny = (x2 - x1) / (dist || 1);

  const pts = [{ x: x1, y: y1 }];
  let prevOffset = 0;
  for (let i = 1; i < segCount; i++) {
    const t = i / segCount;
    const envelope = Math.sin(t * Math.PI); // 兩端收斂、中段擺幅較大
    const maxSway = Math.min(26, dist * 0.22) * envelope;
    const offset = prevOffset * 0.45 + (Math.random() * 2 - 1) * maxSway;
    prevOffset = offset;

    const px = x1 + (x2 - x1) * t + nx * offset;
    const py = Math.max(CONFIG.SURFACE_Y + 10, Math.min(CONFIG.HEIGHT - 16, y1 + (y2 - y1) * t + ny * offset));
    pts.push({ x: px, y: py });
  }
  pts.push({ x: x2, y: y2 });

  // 計算累積長度表以便分段接力開鑿
  let totalLen = 0;
  const cumLengths = [0];
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cumLengths.push(totalLen);
  }
  return { points: pts, cumLengths, totalLen: Math.max(1, totalLen) };
}

// 根據累積進度距離，取得蜿蜒通道上的座標
function getPointAlongTunnel(tunnel, distAlong) {
  const { points, cumLengths, totalLen } = tunnel.pathData;
  const clamped = Math.max(0, Math.min(totalLen, distAlong));
  for (let i = 1; i < points.length; i++) {
    if (clamped <= cumLengths[i] || i === points.length - 1) {
      const segStart = cumLengths[i - 1];
      const segLen = Math.max(0.001, cumLengths[i] - segStart);
      const localT = Math.max(0, Math.min(1, (clamped - segStart) / segLen));
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * localT,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * localT,
      };
    }
  }
  return { x: points[points.length - 1].x, y: points[points.length - 1].y };
}

// 為單一巢室生成自然不規則的團塊結構（扁平育幼室、多葉片不對稱洞穴）
function createOrganicBlock(id, bx, by, baseRadiusCells) {
  const lobes = [];
  const lobeCount = 4 + Math.floor(Math.random() * 4); // 4~7 個大小不一的次凹室
  const stretchX = 1.15 + Math.random() * 0.45;        // 真實蟻室通常偏橫向扁平
  const stretchY = 0.65 + Math.random() * 0.35;

  lobes.push({ dx: 0, dy: 0, r: baseRadiusCells * 0.72 });
  for (let i = 0; i < lobeCount; i++) {
    const ang = (Math.PI * 2 * i) / lobeCount + (Math.random() - 0.5) * 0.65;
    const dist = baseRadiusCells * CONFIG.CELL * (0.28 + Math.random() * 0.36);
    lobes.push({
      dx: Math.cos(ang) * dist * stretchX,
      dy: Math.sin(ang) * dist * stretchY,
      r: baseRadiusCells * (0.45 + Math.random() * 0.38),
    });
  }

  return {
    id,
    x: bx,
    y: by,
    radiusCells: baseRadiusCells,
    carvedRadius: 1,
    digProgress: 0,
    carved: false,
    isEntranceVestibule: false,
    lobes,
  };
}

// 建立 6~10 個不可重疊的自然不規則巢穴，通道為蜿蜒折線，且主入口通道同樣由工蟻分批慢慢挖開
function getBlockNestPlan(state) {
  if (state._blockPlan) return state._blockPlan;

  state.chambers = [];

  const blockCount = 6 + Math.floor(Math.random() * 5); // 6 ~ 10 個巢穴
  const wallGapPx = 30;

  const minX = 75;
  const maxX = CONFIG.WIDTH - 75;
  const minY = CONFIG.SURFACE_Y + 62;
  const maxY = CONFIG.HEIGHT - 46;

  // 0 號區塊為地表出口正下方的「入口玄關」，開局僅挖出極小落腳點（半徑 2 格），主通道需由工蟻慢慢往下挖
  const vestibule = createOrganicBlock(0, CONFIG.NEST.x, CONFIG.SURFACE_Y + 14, 3.5);
  vestibule.isEntranceVestibule = true;
  vestibule.carved = true;
  vestibule.carvedRadius = 2;
  carveCircle(state, vestibule.x, vestibule.y, 2);

  const blocks = [vestibule];
  let attempts = 0;
  while (blocks.length < blockCount + 1 && attempts < 2800) {
    attempts += 1;
    const radCells = 5.5 + Math.random() * 3.0; // 巢室大小自然參差 (5.5 ~ 8.5 格)
    const radPx = radCells * CONFIG.CELL;
    const bx = minX + Math.random() * (maxX - minX);
    const by = minY + Math.random() * (maxY - minY);

    let overlaps = false;
    for (const b of blocks) {
      const reqDist = b.radiusCells * CONFIG.CELL + radPx + wallGapPx;
      if (Math.hypot(b.x - bx, b.y - by) < reqDist) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      blocks.push(createOrganicBlock(blocks.length, bx, by, radCells));
    }
  }

  let fallbackGuard = 0;
  while (blocks.length < 7 && fallbackGuard < 900) {
    fallbackGuard += 1;
    const radCells = 6;
    const bx = minX + Math.random() * (maxX - minX);
    const by = minY + Math.random() * (maxY - minY);
    if (blocks.every((b) => Math.hypot(b.x - bx, b.y - by) >= (b.radiusCells + radCells) * CONFIG.CELL + wallGapPx)) {
      blocks.push(createOrganicBlock(blocks.length, bx, by, radCells));
    }
  }

  const connected = new Set([0]);
  const tunnels = [];
  const usedPairs = new Set();

  // 1. Prim 連通所有區塊（含入口玄關 0 號到第一個地底主巢室的通道，同樣由工蟻慢慢挖）
  while (connected.size < blocks.length) {
    let bestA = -1;
    let bestB = -1;
    let bestDist = Infinity;

    for (const aIdx of connected) {
      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        if (connected.has(bIdx)) continue;
        // 入口玄關(0)只連 1 條主通道往下，避免地表正下方放射狀開太多洞
        if (aIdx === 0 && usedPairs.size > 0) continue;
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

    const pathData = buildOrganicTunnelPoints(
      blocks[bestA].x,
      blocks[bestA].y,
      blocks[bestB].x,
      blocks[bestB].y
    );

    tunnels.push({
      fromId: blocks[bestA].id,
      toId: blocks[bestB].id,
      fromX: blocks[bestA].x,
      fromY: blocks[bestA].y,
      toX: blocks[bestB].x,
      toY: blocks[bestB].y,
      pathData,
      length: pathData.totalLen,
      progress: 0,
      direction: bestA === 0 ? 1 : 0, // 從入口玄關出發的通道固定由上往下挖
      radiusCells: 1.5,
      carved: false,
    });
  }

  // 2. 隨機加一些額外蜿蜒通道（排除入口玄關 0 號），使總數落在 (N-1) 到相鄰可連通上限之間
  const extraCandidates = [];
  for (let i = 1; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const pairKey = `${i}-${j}`;
      if (usedPairs.has(pairKey)) continue;
      const dist = Math.hypot(blocks[i].x - blocks[j].x, blocks[i].y - blocks[j].y);
      extraCandidates.push({ i, j, pairKey, dist });
    }
  }
  extraCandidates.sort((a, b) => a.dist - b.dist);

  const maxExtra = Math.min(extraCandidates.length, Math.max(1, Math.floor((blocks.length - 1) * 0.5)));
  const extraCount = Math.floor(Math.random() * (maxExtra + 1));
  for (let k = 0; k < extraCount; k++) {
    const cand = extraCandidates[k];
    if (cand.dist > 240) continue;
    if (Math.random() < 0.65) {
      usedPairs.add(cand.pairKey);
      const pathData = buildOrganicTunnelPoints(
        blocks[cand.i].x,
        blocks[cand.i].y,
        blocks[cand.j].x,
        blocks[cand.j].y
      );
      tunnels.push({
        fromId: blocks[cand.i].id,
        toId: blocks[cand.j].id,
        fromX: blocks[cand.i].x,
        fromY: blocks[cand.i].y,
        toX: blocks[cand.j].x,
        toY: blocks[cand.j].y,
        pathData,
        length: pathData.totalLen,
        progress: 0,
        direction: 0,
        radiusCells: 1.5,
        carved: false,
      });
    }
  }

  const entranceTunnel = {
    fromX: CONFIG.NEST.x,
    fromY: CONFIG.SURFACE_Y + 2,
    toX: vestibule.x,
    toY: vestibule.y,
    toId: vestibule.id,
    radiusCells: 1.5,
    carved: true,
  };
  carveSegment(state, entranceTunnel.fromX, entranceTunnel.fromY, entranceTunnel.toX, entranceTunnel.toY, 1.5);
  state.chambers.push({ x: vestibule.x, y: vestibule.y });

  state._blockPlan = { blocks, tunnels, entranceTunnel, entryBlockId: vestibule.id };
  return state._blockPlan;
}

// 計算地底螞蟻（閒置工蟻／兵蟻）沿著蜿蜒通道折線與有機巢室返回地表出口的下一個導航目標點
function getUndergroundExitTarget(state, ant) {
  const plan = getBlockNestPlan(state);
  const { blocks, tunnels, entryBlockId } = plan;
  const entryBlock = blocks[entryBlockId];
  if (!entryBlock) {
    return { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
  }

  // BFS 建立各已挖通巢室回到入口玄關 (entryBlockId = 0) 的最短路徑父節點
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

  // 1. 若已在入口玄關內，直接朝地表黃色巢穴出口爬出
  const entryRadiusPx = Math.max(2, entryBlock.carvedRadius) * CONFIG.CELL + 6;
  if (Math.hypot(ant.x - entryBlock.x, ant.y - entryBlock.y) <= entryRadiusPx) {
    return { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
  }

  // 2. 若在已挖通或施工中的蜿蜒通道折線上，沿折線節點朝「更靠近出口」的一端前進
  let bestTarget = null;
  let bestSegDist = Infinity;

  for (const t of tunnels) {
    if (!t.carved && t.progress <= 0) continue;

    let goTowardFrom = false;
    if (t.carved) {
      if (parentMap.get(t.toId) === t.fromId) {
        goTowardFrom = true;
      } else if (parentMap.get(t.fromId) === t.toId) {
        goTowardFrom = false;
      } else {
        const dFrom = Math.hypot(blocks[t.fromId].x - entryBlock.x, blocks[t.fromId].y - entryBlock.y);
        const dTo = Math.hypot(blocks[t.toId].x - entryBlock.x, blocks[t.toId].y - entryBlock.y);
        goTowardFrom = dFrom <= dTo;
      }
    } else {
      // 施工到一半的通道，退回原本的出發巢室
      goTowardFrom = t.direction === 1;
    }

    const pts = t.pathData.points;
    if (goTowardFrom) {
      for (let i = 1; i < pts.length; i++) {
        const vx = pts[i].x - pts[i - 1].x;
        const vy = pts[i].y - pts[i - 1].y;
        const lenSq = vx * vx + vy * vy || 1;
        const projT = Math.max(0, Math.min(1, ((ant.x - pts[i - 1].x) * vx + (ant.y - pts[i - 1].y) * vy) / lenSq));
        const d = Math.hypot(ant.x - (pts[i - 1].x + vx * projT), ant.y - (pts[i - 1].y + vy * projT));
        if (d < bestSegDist) {
          bestSegDist = d;
          const distNode = Math.hypot(ant.x - pts[i - 1].x, ant.y - pts[i - 1].y);
          const nextPt = i >= 2 ? pts[i - 2] : blocks[t.fromId];
          bestTarget = distNode < 9 && nextPt ? { x: nextPt.x, y: nextPt.y } : { x: pts[i - 1].x, y: pts[i - 1].y };
        }
      }
    } else {
      for (let i = 0; i < pts.length - 1; i++) {
        const vx = pts[i + 1].x - pts[i].x;
        const vy = pts[i + 1].y - pts[i].y;
        const lenSq = vx * vx + vy * vy || 1;
        const projT = Math.max(0, Math.min(1, ((ant.x - pts[i].x) * vx + (ant.y - pts[i].y) * vy) / lenSq));
        const d = Math.hypot(ant.x - (pts[i].x + vx * projT), ant.y - (pts[i].y + vy * projT));
        if (d < bestSegDist) {
          bestSegDist = d;
          const distNode = Math.hypot(ant.x - pts[i + 1].x, ant.y - pts[i + 1].y);
          const nextPt = i + 2 < pts.length ? pts[i + 2] : blocks[t.toId];
          bestTarget = distNode < 9 && nextPt ? { x: nextPt.x, y: nextPt.y } : { x: pts[i + 1].x, y: pts[i + 1].y };
        }
      }
    }
  }

  // 3. 若在某個一般巢室內，前往通往父巢室的通道第一個折線節點
  for (const b of blocks) {
    if (!b.carved) continue;
    const rPx = Math.max(2, b.carvedRadius) * CONFIG.CELL;
    if (Math.hypot(ant.x - b.x, ant.y - b.y) <= rPx) {
      const parentId = parentMap.get(b.id);
      if (parentId !== undefined && parentId !== null) {
        const linkTunnel = tunnels.find(
          (t) => t.carved && ((t.fromId === b.id && t.toId === parentId) || (t.toId === b.id && t.fromId === parentId))
        );
        if (linkTunnel) {
          const pts = linkTunnel.pathData.points;
          return linkTunnel.fromId === b.id ? pts[1] : pts[pts.length - 2];
        }
        if (blocks[parentId]) return { x: blocks[parentId].x, y: blocks[parentId].y };
      }
      return { x: entryBlock.x, y: entryBlock.y };
    }
  }

  return bestTarget || { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
}

// 挑選下一個分批挖洞任務：優先集中擴滿已打通的巢室，再往前推進蜿蜒通道
function pickNextDigTask(state) {
  const plan = getBlockNestPlan(state);

  // 1. 優先把已經打通但半徑尚未達到目標的巢室逐步挖滿
  const growingBlock = plan.blocks.find((b) => !b.isEntranceVestibule && b.carved && b.carvedRadius < b.radiusCells);
  if (growingBlock) {
    const startAngle = Math.random() * Math.PI * 2;
    const edgeDist = Math.max(4, growingBlock.carvedRadius * CONFIG.CELL * 0.72);
    return {
      kind: "expand_block",
      targetBlockId: growingBlock.id,
      startX: growingBlock.x + Math.cos(startAngle) * edgeDist,
      startY: growingBlock.y + Math.sin(startAngle) * edgeDist,
      orbitAngle: startAngle,
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      ref: growingBlock,
    };
  }

  // 2. 找一條連接到「已打通巢室/入口玄關」且尚未挖通的蜿蜒通道，從目前進度點接力往前挖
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

    const originBlockId = nextTunnel.direction === 1 ? nextTunnel.fromId : nextTunnel.toId;
    const distFromOrigin =
      nextTunnel.direction === 1
        ? nextTunnel.progress
        : Math.max(0, nextTunnel.length - nextTunnel.progress);
    const startPt = getPointAlongTunnel(nextTunnel, distFromOrigin);

    return {
      kind: "tunnel",
      targetBlockId: originBlockId,
      startX: startPt.x,
      startY: startPt.y,
      toX: nextTunnel.direction === 1 ? nextTunnel.toX : nextTunnel.fromX,
      toY: nextTunnel.direction === 1 ? nextTunnel.toY : nextTunnel.fromY,
      totalLen: nextTunnel.length,
      ref: nextTunnel,
    };
  }

  return null;
}

// 通用地底尋路：引導工蟻從地表一路走過已挖通的蜿蜒通道前往目標巢室（destBlockId）的施工起點
function getUndergroundTravelWaypoint(state, ant, task) {
  const plan = getBlockNestPlan(state);
  const { blocks, tunnels, entryBlockId } = plan;
  const destBlockId = task.targetBlockId ?? entryBlockId;

  // 若還在入口玄關上方，先下到入口玄關中心
  const vestibule = blocks[entryBlockId];
  if (vestibule && ant.y < vestibule.y - 2 && Math.hypot(ant.x - vestibule.x, ant.y - vestibule.y) > 8) {
    return { x: vestibule.x, y: vestibule.y };
  }

  // 以 destBlockId 為終點做反向 BFS，建立每個已挖通巢室前往目標巢室的下一跳（nextHopMap）
  const nextHopMap = new Map();
  nextHopMap.set(destBlockId, null);
  const queue = [destBlockId];
  let head = 0;

  while (head < queue.length) {
    const curId = queue[head++];
    for (const t of tunnels) {
      if (!t.carved) continue;
      let neighborId = -1;
      if (t.fromId === curId) neighborId = t.toId;
      else if (t.toId === curId) neighborId = t.fromId;

      if (neighborId !== -1 && !nextHopMap.has(neighborId) && blocks[neighborId]?.carved) {
        nextHopMap.set(neighborId, curId);
        queue.push(neighborId);
      }
    }
  }

  // 1. 若已在目標巢室內部（或正在施工的半成品通道上），直接走向施工起點 startX / startY
  const destBlk = blocks[destBlockId];
  if (destBlk) {
    const destRadiusPx = Math.max(3, destBlk.carvedRadius) * CONFIG.CELL + 6;
    if (Math.hypot(ant.x - destBlk.x, ant.y - destBlk.y) <= destRadiusPx) {
      return { x: task.startX, y: task.startY };
    }
  }
  if (task.kind === "tunnel" && task.ref.progress > 0) {
    const pts = task.ref.pathData.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const vx = pts[i + 1].x - pts[i].x;
      const vy = pts[i + 1].y - pts[i].y;
      const lenSq = vx * vx + vy * vy || 1;
      const projT = Math.max(0, Math.min(1, ((ant.x - pts[i].x) * vx + (ant.y - pts[i].y) * vy) / lenSq));
      const d = Math.hypot(ant.x - (pts[i].x + vx * projT), ant.y - (pts[i].y + vy * projT));
      if (d <= 12) {
        return { x: task.startX, y: task.startY };
      }
    }
  }

  // 2. 若正在已挖通通道折線上，沿折線節點朝「更接近 destBlockId」的一端前進
  let bestWaypoint = null;
  let bestSegDist = Infinity;

  for (const t of tunnels) {
    if (!t.carved) continue;
    const goTowardTo = nextHopMap.get(t.fromId) === t.toId;
    const goTowardFrom = nextHopMap.get(t.toId) === t.fromId;
    if (!goTowardTo && !goTowardFrom) continue;

    const pts = t.pathData.points;
    if (goTowardTo) {
      for (let i = 0; i < pts.length - 1; i++) {
        const vx = pts[i + 1].x - pts[i].x;
        const vy = pts[i + 1].y - pts[i].y;
        const lenSq = vx * vx + vy * vy || 1;
        const projT = Math.max(0, Math.min(1, ((ant.x - pts[i].x) * vx + (ant.y - pts[i].y) * vy) / lenSq));
        const d = Math.hypot(ant.x - (pts[i].x + vx * projT), ant.y - (pts[i].y + vy * projT));
        if (d < bestSegDist) {
          bestSegDist = d;
          const distNode = Math.hypot(ant.x - pts[i + 1].x, ant.y - pts[i + 1].y);
          const nextPt = i + 2 < pts.length ? pts[i + 2] : blocks[t.toId];
          bestWaypoint = distNode < 9 && nextPt ? { x: nextPt.x, y: nextPt.y } : { x: pts[i + 1].x, y: pts[i + 1].y };
        }
      }
    } else {
      for (let i = 1; i < pts.length; i++) {
        const vx = pts[i].x - pts[i - 1].x;
        const vy = pts[i].y - pts[i - 1].y;
        const lenSq = vx * vx + vy * vy || 1;
        const projT = Math.max(0, Math.min(1, ((ant.x - pts[i - 1].x) * vx + (ant.y - pts[i - 1].y) * vy) / lenSq));
        const d = Math.hypot(ant.x - (pts[i - 1].x + vx * projT), ant.y - (pts[i - 1].y + vy * projT));
        if (d < bestSegDist) {
          bestSegDist = d;
          const distNode = Math.hypot(ant.x - pts[i - 1].x, ant.y - pts[i - 1].y);
          const nextPt = i >= 2 ? pts[i - 2] : blocks[t.fromId];
          bestWaypoint = distNode < 9 && nextPt ? { x: nextPt.x, y: nextPt.y } : { x: pts[i - 1].x, y: pts[i - 1].y };
        }
      }
    }
  }

  // 3. 若在某個中繼巢室內，前往通往 nextHopId 的通道第一個折線節點
  for (const b of blocks) {
    if (!b.carved) continue;
    const rPx = Math.max(2, b.carvedRadius) * CONFIG.CELL;
    if (Math.hypot(ant.x - b.x, ant.y - b.y) <= rPx) {
      const nextId = nextHopMap.get(b.id);
      if (nextId !== undefined && nextId !== null) {
        const linkTunnel = tunnels.find(
          (t) => t.carved && ((t.fromId === b.id && t.toId === nextId) || (t.toId === b.id && t.fromId === nextId))
        );
        if (linkTunnel) {
          const pts = linkTunnel.pathData.points;
          return linkTunnel.fromId === b.id ? pts[1] : pts[pts.length - 2];
        }
        if (blocks[nextId]) return { x: blocks[nextId].x, y: blocks[nextId].y };
      }
    }
  }

  return bestWaypoint || { x: task.startX, y: task.startY };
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
  ant.digTraveling = false;
  ant.digTravelFrames = 0;
  ant.digTask = null;
  ant.digStepsLeft = 0;
  ant.digCooldown = CONFIG.WORKER.digCooldownFrames;
}

function updateWorker(ant, state, idx) {
  const { nest, foods, pheromone, cols, rows, soldierRatio, ants, eggs } = state;

  // 地底分批施工階段（分為 1. 步行前往工地 -> 2. 抵達後實際揮顎開鑿）
  if (ant.digging && ant.digTask) {
    const task = ant.digTask;

    // 若任務在通勤途中已被其他工蟻完工，直接收工返程
    if ((task.kind === "tunnel" && task.ref.carved) || (task.kind === "expand_block" && task.ref.carvedRadius >= task.ref.radiusCells)) {
      finishWorkerDigShift(ant);
      return;
    }

    // 階段一：從地表入口沿著已挖開的通道慢慢走到施工起點，不瞬移
    if (ant.digTraveling) {
      ant.digTravelFrames += 1;
      if (ant.digTravelFrames > 420) {
        finishWorkerDigShift(ant);
        return;
      }

      const distToSite = Math.hypot(task.startX - ant.x, task.startY - ant.y);
      if (distToSite <= 16) {
        ant.x = task.startX;
        ant.y = task.startY;
        ant.digTraveling = false;
        return;
      }

      const wp = getUndergroundTravelWaypoint(state, ant, task);
      const desiredAngle = Math.atan2(wp.y - ant.y, wp.x - ant.x);
      const walkSpeed = CONFIG.WORKER.speedEmpty * 0.9;
      const walkable = findWalkableAngle(state, ant, desiredAngle, walkSpeed);

      if (walkable !== null) {
        ant.angle = walkable;
        ant.x += Math.cos(ant.angle) * walkSpeed;
        ant.y += Math.sin(ant.angle) * walkSpeed;
        ant.stuckFrames = 0;
      } else {
        // 若已接近施工前緣且被未挖土壁擋住，直接進入開挖狀態
        if (distToSite <= 24) {
          ant.x = task.startX;
          ant.y = task.startY;
          ant.digTraveling = false;
          ant.stuckFrames = 0;
          return;
        }
        ant.stuckFrames += 1;
        if (ant.stuckFrames > 35) {
          finishWorkerDigShift(ant);
        }
      }
      return;
    }

    // 階段二：已抵達工地，開始消耗本趟施工體力（digStepsLeft）
    const digSpeed = CONFIG.WORKER.speedEmpty * 0.32;
    ant.digStepsLeft -= 1;

    if (task.kind === "tunnel") {
      if (task.ref.carved) {
        finishWorkerDigShift(ant);
        return;
      }

      // 沿著蜿蜒折線的前方目標點推進，並讓螞蟻位置與折線進度同步，避免轉角誤差
      task.ref.progress = Math.min(task.totalLen, task.ref.progress + digSpeed);
      const distAlongPath =
        task.ref.direction === 1
          ? task.ref.progress
          : Math.max(0, task.totalLen - task.ref.progress);
      const nextPt = getPointAlongTunnel(task.ref, distAlongPath);

      const dx = nextPt.x - ant.x;
      const dy = nextPt.y - ant.y;
      if (Math.hypot(dx, dy) > 0.01) {
        ant.angle = Math.atan2(dy, dx);
      }

      if (nextPt.y >= CONFIG.SURFACE_Y) {
        // 通道寬度隨位置微幅起伏，保持足夠通行寬度並增加天然岩壁質感
        const organicWidth = 1.65 + Math.sin(task.ref.progress * 0.18) * 0.15;
        carveCircle(state, nextPt.x, nextPt.y, organicWidth);
      }
      ant.x = nextPt.x;
      ant.y = nextPt.y;

      if (task.ref.progress >= task.totalLen) {
        if (ant.y >= CONFIG.SURFACE_Y) {
          carveCircle(state, task.toX, task.toY, 2);
          task.ref.carved = true;

          const plan = getBlockNestPlan(state);
          const targetBlkId = task.ref.direction === 1 ? task.ref.toId : task.ref.fromId;
          const toBlk = plan.blocks[targetBlkId];
          if (toBlk && !toBlk.carved) {
            toBlk.carved = true;
            toBlk.carvedRadius = 2.2;
            carveOrganicChamber(state, toBlk);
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

      // 工蟻沿著不規則巢室邊緣弧線移動並啃食土壁，逐步擴張有機洞穴
      task.orbitAngle += task.orbitDir * 0.14;
      const wobble = 1 + Math.sin(task.orbitAngle * 3 + blk.id) * 0.18;
      const currentEdgePx = Math.max(4, (blk.carvedRadius - 0.5) * CONFIG.CELL * wobble);
      const targetX = blk.x + Math.cos(task.orbitAngle) * currentEdgePx * 1.15;
      const targetY = blk.y + Math.sin(task.orbitAngle) * currentEdgePx * 0.85;

      ant.angle = Math.atan2(targetY - ant.y, targetX - ant.x);
      ant.x = targetX;
      ant.y = targetY;

      if (ant.y >= CONFIG.SURFACE_Y) {
        carveCircle(state, ant.x, ant.y, 1.1);
      }

      // 每 2 隻完整工班才讓半徑擴大 1 格；從初始小洞擴滿需要約 10~12 隻工蟻
      blk.digProgress += 1;
      const stepsPerRadiusCell = CONFIG.WORKER.digStepsPerTrip * 2.2;
      const targetRadius = Math.min(
        blk.radiusCells,
        2.2 + Math.floor(blk.digProgress / stepsPerRadiusCell)
      );

      if (targetRadius > blk.carvedRadius) {
        blk.carvedRadius = targetRadius;
        carveOrganicChamber(state, blk);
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
        // 從地表入口鑽進地底，走通道前往工地，不再直接瞬移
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
      ant.angle = toExit + (Math.random() - 0.5) * 0.9;
      if (ant.stuckFrames > 35) {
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