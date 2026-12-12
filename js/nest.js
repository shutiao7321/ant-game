import { CONFIG } from "./config.js";

// 檢查地底座標是否已挖開（地表以上一律視為可通行；加入微量鄰格容錯，消除斜線通道鋸齒隱形牆）
export function isDugAt(state, x, y) {
  if (y < CONFIG.SURFACE_Y) return true;
  if (x < 4 || x >= CONFIG.WIDTH - 4 || y >= CONFIG.HEIGHT - 4) return false;

  const gx = Math.floor(x / CONFIG.CELL);
  const gy = Math.floor(y / CONFIG.CELL);
  if (gx >= 0 && gx < state.cols && gy >= 0 && gy < state.rows) {
    if (state.dug[gy * state.cols + gx] === 1) return true;
  }

  const pad = 1.5;
  const offsets = [
    [pad, 0],
    [-pad, 0],
    [0, pad],
    [0, -pad],
  ];
  for (const [ox, oy] of offsets) {
    const sx = Math.floor((x + ox) / CONFIG.CELL);
    const sy = Math.floor((y + oy) / CONFIG.CELL);
    if (sx >= 0 && sx < state.cols && sy >= 0 && sy < state.rows) {
      if (state.dug[sy * state.cols + sx] === 1) return true;
    }
  }
  return false;
}

// 在地底網格挖出圓形區域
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

// 沿兩點直線挖出通道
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

// 挖掘有機不規則形狀的巢室（由多個微幅偏移、不同比例的圓團疊合而成）
export function carveOrganicChamber(state, blk, scaleRatio = 1) {
  const maxR = Math.max(2, blk.carvedRadius * scaleRatio);
  for (const lobe of blk.lobes) {
    const lx = blk.x + lobe.dx * scaleRatio;
    const ly = blk.y + lobe.dy * scaleRatio;
    const lr = Math.max(1.5, (lobe.r / blk.radiusCells) * maxR);
    carveCircle(state, lx, ly, lr);
  }
}

// 產生兩點之間自然蜿蜒曲折的路徑點陣列，並嚴格限制在可視地底邊界內
export function buildOrganicTunnelPoints(x1, y1, x2, y2) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const segCount = Math.max(3, Math.min(7, Math.round(dist / 34)));
  const nx = -(y2 - y1) / (dist || 1);
  const ny = (x2 - x1) / (dist || 1);

  const minBoundX = 36;
  const maxBoundX = Math.max(minBoundX + 40, CONFIG.WIDTH - 36);
  const minBoundY = CONFIG.SURFACE_Y + 14;
  const maxBoundY = Math.max(minBoundY + 40, CONFIG.HEIGHT - 36);

  const pts = [{ x: x1, y: y1 }];
  let prevOffset = 0;
  for (let i = 1; i < segCount; i++) {
    const t = i / segCount;
    const envelope = Math.sin(t * Math.PI);
    const maxSway = Math.min(24, dist * 0.2) * envelope;
    const offset = prevOffset * 0.45 + (Math.random() * 2 - 1) * maxSway;
    prevOffset = offset;

    const px = Math.max(minBoundX, Math.min(maxBoundX, x1 + (x2 - x1) * t + nx * offset));
    const py = Math.max(minBoundY, Math.min(maxBoundY, y1 + (y2 - y1) * t + ny * offset));
    pts.push({ x: px, y: py });
  }
  pts.push({ x: x2, y: y2 });

  let totalLen = 0;
  const cumLengths = [0];
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cumLengths.push(totalLen);
  }
  return { points: pts, cumLengths, totalLen: Math.max(1, totalLen) };
}

// 根據累積進度距離，取得蜿蜒通道上的座標
export function getPointAlongTunnel(tunnel, distAlong) {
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

// 為單一巢室生成自然不規則的團塊結構
function createOrganicBlock(id, bx, by, baseRadiusCells) {
  const lobes = [];
  const lobeCount = 4 + Math.floor(Math.random() * 4);
  const stretchX = 1.15 + Math.random() * 0.45;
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

// 建立初始巢穴藍圖，並支援後續動態向外擴張直到填滿整片地底土層
export function getBlockNestPlan(state) {
  if (state._blockPlan) return state._blockPlan;

  state.chambers = [];

  const initialBlockCount = 7;
  const wallGapPx = 22;

  const minX = 68;
  const maxX = Math.max(minX + 80, CONFIG.WIDTH - 68);
  const minY = CONFIG.SURFACE_Y + 62;
  const maxY = Math.max(minY + 60, CONFIG.HEIGHT - 64);

  const vestibule = createOrganicBlock(0, CONFIG.NEST.x, CONFIG.SURFACE_Y + 14, 3.5);
  vestibule.isEntranceVestibule = true;
  vestibule.carved = true;
  vestibule.carvedRadius = 2;
  carveCircle(state, vestibule.x, vestibule.y, 2);

  const blocks = [vestibule];
  let attempts = 0;
  while (blocks.length < initialBlockCount + 1 && attempts < 2800) {
    attempts += 1;
    const radCells = 5.2 + Math.random() * 2.5;
    const radPx = radCells * CONFIG.CELL;
    const spreadX = Math.min(maxX - minX, 540);
    const bx = Math.max(minX, Math.min(maxX, CONFIG.NEST.x + (Math.random() - 0.5) * spreadX));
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

  const connected = new Set([0]);
  const tunnels = [];
  const usedPairs = new Set();

  while (connected.size < blocks.length) {
    let bestA = -1;
    let bestB = -1;
    let bestDist = Infinity;

    for (const aIdx of connected) {
      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        if (connected.has(bIdx)) continue;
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
      direction: bestA === 0 ? 1 : 0,
      radiusCells: 2.1,
      carved: false,
    });
  }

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

  const maxExtra = Math.min(extraCandidates.length, Math.max(1, Math.floor((blocks.length - 1) * 0.45)));
  const extraCount = Math.floor(Math.random() * (maxExtra + 1));
  for (let k = 0; k < extraCount; k++) {
    const cand = extraCandidates[k];
    if (cand.dist > 250) continue;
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
        radiusCells: 2.1,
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
    radiusCells: 2.2,
    carved: true,
  };
  carveSegment(state, entranceTunnel.fromX, entranceTunnel.fromY, entranceTunnel.toX, entranceTunnel.toY, 2.2);
  state.chambers.push({ x: vestibule.x, y: vestibule.y });

  state._blockPlan = {
    blocks,
    tunnels,
    usedPairs,
    entranceTunnel,
    entryBlockId: vestibule.id,
    undergroundFull: false,
  };
  return state._blockPlan;
}

// 當既有巢室與通道皆已完工時，自動在地底剩餘空曠土層動態規劃下一批新巢室與連通蟻道
export function expandNestFrontier(state) {
  const plan = getBlockNestPlan(state);
  if (plan.undergroundFull) return false;

  const { blocks, tunnels, usedPairs } = plan;
  const wallGapPx = 18;
  const minX = 64;
  const maxX = Math.max(minX + 80, CONFIG.WIDTH - 64);
  const minY = CONFIG.SURFACE_Y + 58;
  const maxY = Math.max(minY + 60, CONFIG.HEIGHT - 62);

  const carvedBlocks = blocks.filter((b) => b.carved && !b.isEntranceVestibule);
  if (carvedBlocks.length === 0) return false;

  const addedBlocks = [];
  const batchTarget = 4;
  let attempts = 0;

  while (addedBlocks.length < batchTarget && attempts < 3200) {
    attempts += 1;
    const radCells = 5.0 + Math.random() * 2.8;
    const radPx = radCells * CONFIG.CELL;

    const anchor = carvedBlocks[Math.floor(Math.random() * carvedBlocks.length)];
    const ang = Math.random() * Math.PI * 2;
    const stepDist = anchor.radiusCells * CONFIG.CELL + radPx + wallGapPx + Math.random() * 95;
    const bx = anchor.x + Math.cos(ang) * stepDist;
    const by = anchor.y + Math.sin(ang) * stepDist;

    if (bx < minX || bx > maxX || by < minY || by > maxY) continue;

    let overlaps = false;
    for (const b of blocks) {
      const reqDist = b.radiusCells * CONFIG.CELL + radPx + wallGapPx;
      if (Math.hypot(b.x - bx, b.y - by) < reqDist) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      const newBlk = createOrganicBlock(blocks.length, bx, by, radCells);
      blocks.push(newBlk);
      addedBlocks.push(newBlk);
    }
  }

  if (addedBlocks.length === 0) {
    plan.undergroundFull = true;
    return false;
  }

  for (const nb of addedBlocks) {
    const candidates = blocks
      .filter((b) => b.id !== nb.id && !b.isEntranceVestibule)
      .map((b) => ({
        blk: b,
        dist: Math.hypot(b.x - nb.x, b.y - nb.y),
      }))
      .sort((a, b) => a.dist - b.dist);

    const linkCount = candidates.length > 1 && Math.random() < 0.4 ? 2 : 1;
    let linked = 0;
    for (const cand of candidates) {
      if (linked >= linkCount) break;
      const pairKey = `${Math.min(nb.id, cand.blk.id)}-${Math.max(nb.id, cand.blk.id)}`;
      if (usedPairs.has(pairKey)) continue;
      usedPairs.add(pairKey);
      linked += 1;

      const pathData = buildOrganicTunnelPoints(cand.blk.x, cand.blk.y, nb.x, nb.y);
      tunnels.push({
        fromId: cand.blk.id,
        toId: nb.id,
        fromX: cand.blk.x,
        fromY: cand.blk.y,
        toX: nb.x,
        toY: nb.y,
        pathData,
        length: pathData.totalLen,
        progress: 0,
        direction: cand.blk.carved ? 1 : 0,
        radiusCells: 2.1,
        carved: false,
      });
    }
  }

  return true;
}

// 挑選下一個分批挖洞任務
export function pickNextDigTask(state) {
  const plan = getBlockNestPlan(state);

  const activeBlockWorkers = new Map();
  const activeTunnelWorkers = new Map();
  for (const ant of state.ants) {
    if (ant.digging && ant.digTask) {
      if (ant.digTask.kind === "expand_block") {
        const id = ant.digTask.ref.id;
        activeBlockWorkers.set(id, (activeBlockWorkers.get(id) || 0) + 1);
      } else if (ant.digTask.kind === "tunnel") {
        const ref = ant.digTask.ref;
        activeTunnelWorkers.set(ref, (activeTunnelWorkers.get(ref) || 0) + 1);
      }
    }
  }

  const growingBlock = plan.blocks.find(
    (b) =>
      !b.isEntranceVestibule &&
      b.carved &&
      b.carvedRadius < b.radiusCells &&
      (activeBlockWorkers.get(b.id) || 0) < 3
  );
  if (growingBlock) {
    const startAngle = Math.random() * Math.PI * 2;
    const edgeDist = Math.max(4, growingBlock.carvedRadius * CONFIG.CELL * 0.65);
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

  const connectedUnfinishedTunnel = plan.tunnels.find((t) => {
    if (t.carved) return false;
    if ((activeTunnelWorkers.get(t) || 0) >= 3) return false;
    const fromBlk = plan.blocks[t.fromId];
    const toBlk = plan.blocks[t.toId];
    return (fromBlk && fromBlk.carved) || (toBlk && toBlk.carved);
  });

  const nextTunnel =
    connectedUnfinishedTunnel ||
    plan.tunnels.find((t) => !t.carved && (activeTunnelWorkers.get(t) || 0) < 3);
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

  if (expandNestFrontier(state)) {
    return pickNextDigTask(state);
  }

  return null;
}

// 計算地底螞蟻返回地表出口的下一個導航目標點
export function getUndergroundExitTarget(state, ant) {
  const plan = getBlockNestPlan(state);
  const { blocks, tunnels, entryBlockId } = plan;
  const entryBlock = blocks[entryBlockId];
  if (!entryBlock) {
    return { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
  }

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

  const entryRadiusPx = Math.max(2, entryBlock.carvedRadius) * CONFIG.CELL + 6;
  if (Math.hypot(ant.x - entryBlock.x, ant.y - entryBlock.y) <= entryRadiusPx) {
    return { x: state.nest.x, y: CONFIG.SURFACE_Y - 10 };
  }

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

// 通用地底尋路：引導工蟻或蟻后沿著已挖通的蜿蜒通道前往目標巢室（destBlockId）
export function getUndergroundTravelWaypoint(state, ant, task) {
  const plan = getBlockNestPlan(state);
  const { blocks, tunnels, entryBlockId } = plan;
  const destBlockId = task.targetBlockId ?? entryBlockId;

  const vestibule = blocks[entryBlockId];
  if (vestibule && ant.y < vestibule.y - 2 && Math.hypot(ant.x - vestibule.x, ant.y - vestibule.y) > 8) {
    return { x: vestibule.x, y: vestibule.y };
  }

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

  const destBlk = blocks[destBlockId];
  if (destBlk) {
    const destRadiusPx = Math.max(3, destBlk.carvedRadius) * CONFIG.CELL + 6;
    if (Math.hypot(ant.x - destBlk.x, ant.y - destBlk.y) <= destRadiusPx) {
      return { x: task.startX, y: task.startY };
    }
  }

  if (task.kind === "tunnel" && task.ref && task.ref.progress > 0) {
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