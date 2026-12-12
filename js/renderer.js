import { CONFIG } from "./config.js";

// 繪製地表環境（星夜漸層、遠山、草皮與地底土壤岩層紋理）
function drawEnvironment(ctx, state, timeSec) {
  // 1. 地表深邃夜空漸層
  const skyGrad = ctx.createLinearGradient(0, 0, 0, CONFIG.SURFACE_Y);
  skyGrad.addColorStop(0, "#070b14");
  skyGrad.addColorStop(0.65, "#0f172a");
  skyGrad.addColorStop(1, "#172033");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.SURFACE_Y);

  // 月亮與微光
  const moonX = CONFIG.WIDTH * 0.84;
  const moonY = CONFIG.SURFACE_Y * 0.22;
  const moonGlow = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, 68);
  moonGlow.addColorStop(0, "rgba(254, 249, 195, 0.35)");
  moonGlow.addColorStop(1, "rgba(254, 249, 195, 0)");
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 68, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fef9c3";
  ctx.beginPath();
  ctx.arc(moonX, moonY, 14, 0, Math.PI * 2);
  ctx.fill();

  // 遠方山巒剪影
  ctx.fillStyle = "#0b111e";
  ctx.beginPath();
  ctx.moveTo(0, CONFIG.SURFACE_Y);
  const hillStep = 140;
  for (let x = 0; x <= CONFIG.WIDTH + hillStep; x += hillStep) {
    const h = 38 + Math.sin(x * 0.008) * 22 + Math.cos(x * 0.019) * 14;
    ctx.lineTo(x, CONFIG.SURFACE_Y - h);
  }
  ctx.lineTo(CONFIG.WIDTH, CONFIG.SURFACE_Y);
  ctx.closePath();
  ctx.fill();

  // 2. 地底土壤漸層
  const soilGrad = ctx.createLinearGradient(0, CONFIG.SURFACE_Y, 0, CONFIG.HEIGHT);
  soilGrad.addColorStop(0, "#422e1e");
  soilGrad.addColorStop(0.45, "#332215");
  soilGrad.addColorStop(1, "#22160d");
  ctx.fillStyle = soilGrad;
  ctx.fillRect(0, CONFIG.SURFACE_Y, CONFIG.WIDTH, CONFIG.HEIGHT - CONFIG.SURFACE_Y);

  // 地底天然小礫石與層理紋理（固定雜湊座標，避免閃爍）
  ctx.fillStyle = "rgba(255, 228, 196, 0.045)";
  for (let y = CONFIG.SURFACE_Y + 18; y < CONFIG.HEIGHT - 10; y += 26) {
    for (let x = 16; x < CONFIG.WIDTH - 16; x += 38) {
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const frac = hash - Math.floor(hash);
      if (frac > 0.45) {
        const px = x + (frac - 0.5) * 20;
        const py = y + ((frac * 7) % 10) - 5;
        ctx.beginPath();
        ctx.ellipse(px, py, 2.5 + frac * 3, 1.5 + frac * 1.5, frac * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 3. 地下洞穴先畫一層暖褐土壁外框（內陰影層次），再挖出深黑洞穴核心
  const { cols, rows, dug } = state;
  ctx.fillStyle = "#1c120b";
  for (let gy = 0; gy < rows; gy++) {
    const py = gy * CONFIG.CELL + CONFIG.CELL * 0.5;
    if (py < CONFIG.SURFACE_Y) continue;
    for (let gx = 0; gx < cols; gx++) {
      if (dug[gy * cols + gx] === 1) {
        const px = gx * CONFIG.CELL + CONFIG.CELL * 0.5;
        ctx.beginPath();
        ctx.arc(px, py, CONFIG.CELL * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.fillStyle = "#0e0906";
  for (let gy = 0; gy < rows; gy++) {
    const py = gy * CONFIG.CELL + CONFIG.CELL * 0.5;
    if (py < CONFIG.SURFACE_Y) continue;
    for (let gx = 0; gx < cols; gx++) {
      if (dug[gy * cols + gx] === 1) {
        const px = gx * CONFIG.CELL + CONFIG.CELL * 0.5;
        ctx.beginPath();
        ctx.arc(px, py, CONFIG.CELL * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 4. 地表草皮與微風搖曳小草
  ctx.fillStyle = "#15803d";
  ctx.fillRect(0, CONFIG.SURFACE_Y - 3, CONFIG.WIDTH, 4);
  ctx.strokeStyle = "#4ade80";
  ctx.lineWidth = 1.2;
  for (let x = 8; x < CONFIG.WIDTH; x += 14) {
    if (Math.abs(x - state.nest.x) < state.nest.radius + 10) continue;
    const sway = Math.sin(timeSec * 2.2 + x * 0.05) * 2.5;
    const bladeH = 5 + ((x * 13) % 5);
    ctx.beginPath();
    ctx.moveTo(x, CONFIG.SURFACE_Y - 2);
    ctx.quadraticCurveTo(x + sway * 0.5, CONFIG.SURFACE_Y - bladeH * 0.6, x + sway, CONFIG.SURFACE_Y - bladeH);
    ctx.stroke();
  }
}

// 繪製單隻擬真螞蟻（頭、胸、腹 + 觸角 + 動態六足）
function drawAntBody(ctx, ant, timeSec) {
  const isSoldier = ant.role === "soldier";
  const scale = isSoldier ? 1.28 : 0.95;
  const legSwing = Math.sin(timeSec * 24 + ant.wobblePhase) * 1.4;

  ctx.save();
  ctx.translate(ant.x, ant.y);
  ctx.rotate(ant.angle);
  ctx.scale(scale, scale);

  // 六隻步足
  ctx.strokeStyle = isSoldier ? "#fca5a5" : (ant.digging ? "#fde047" : "#cbd5e1");
  ctx.lineWidth = 0.85;
  const legX = [-1.8, 0, 1.8];
  for (let i = 0; i < 3; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const swing = legSwing * dir;
    ctx.beginPath();
    ctx.moveTo(legX[i], 0);
    ctx.lineTo(legX[i] + swing, -4.2);
    ctx.moveTo(legX[i], 0);
    ctx.lineTo(legX[i] - swing, 4.2);
    ctx.stroke();
  }

  // 主體顏色
  let bodyColor = "#f1f5f9";
  let abdomenColor = "#e2e8f0";
  if (isSoldier) {
    bodyColor = "#ef4444";
    abdomenColor = "#b91c1c";
  } else if (ant.digging) {
    bodyColor = "#fde047";
    abdomenColor = "#eab308";
  } else if (ant.hasFood) {
    bodyColor = "#fb923c";
    abdomenColor = "#ea580c";
  }

  // 腹部（Gaster）
  ctx.fillStyle = abdomenColor;
  ctx.beginPath();
  ctx.ellipse(-3.1, 0, 2.3, 1.65, 0, 0, Math.PI * 2);
  ctx.fill();

  // 胸部（Thorax）
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.ellipse(-0.2, 0, 1.5, 1.05, 0, 0, Math.PI * 2);
  ctx.fill();

  // 頭部（Head）
  ctx.beginPath();
  ctx.arc(2.3, 0, isSoldier ? 1.65 : 1.3, 0, Math.PI * 2);
  ctx.fill();

  // 觸角與大顎
  ctx.strokeStyle = bodyColor;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(3.2, -0.5);
  ctx.lineTo(4.8, -1.8);
  ctx.moveTo(3.2, 0.5);
  ctx.lineTo(4.8, 1.8);
  ctx.stroke();

  // 若搬運食物，在大顎前方畫一顆發光食糧
  if (ant.hasFood) {
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.arc(4.4, 0, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// 繪製蟻后（皇室金琥珀體態 + 六足 + 光暈）
function drawQueen(ctx, queen, timeSec) {
  if (!queen) return;
  const legSwing = Math.sin(timeSec * 14) * 1.3;

  ctx.save();
  ctx.translate(queen.x, queen.y);
  ctx.rotate(queen.angle);

  // 柔和皇室光暈
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 16);
  glow.addColorStop(0, "rgba(250, 204, 21, 0.35)");
  glow.addColorStop(1, "rgba(250, 204, 21, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();

  // 六足
  ctx.strokeStyle = "#fcd34d";
  ctx.lineWidth = 1.2;
  const legX = [-2.5, 0.5, 3.2];
  for (let i = 0; i < 3; i++) {
    const s = legSwing * (i % 2 === 0 ? 1 : -1);
    ctx.beginPath();
    ctx.moveTo(legX[i], 0);
    ctx.lineTo(legX[i] + s, -6.5);
    ctx.moveTo(legX[i], 0);
    ctx.lineTo(legX[i] - s, 6.5);
    ctx.stroke();
  }

  // 巨大腹節（帶深琥珀條紋）
  ctx.fillStyle = "#d97706";
  ctx.beginPath();
  ctx.ellipse(-4.6, 0, 6.4, 4.3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.ellipse(-4.2, 0, 4.6, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // 胸部與頭部
  ctx.fillStyle = "#fbbf24";
  ctx.beginPath();
  ctx.ellipse(1.8, 0, 2.8, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fef08a";
  ctx.beginPath();
  ctx.arc(5.2, 0, 2.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// 繪製食物果實與肉塊
function drawFoods(ctx, foods) {
  let totalFood = 0;
  for (const f of foods) {
    if (f.amount <= 0) continue;
    totalFood += f.amount;
    const r = 6 + Math.sqrt(f.amount) * 1.4;

    if (f.isMeat) {
      // 敵蟲掉落的鮮紅肉塊
      ctx.fillStyle = "#e11d48";
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fda4af";
      ctx.beginPath();
      ctx.arc(f.x - r * 0.28, f.y - r * 0.28, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 翠綠植物果實 + 高光 + 小葉片
      const grad = ctx.createRadialGradient(f.x - r * 0.3, f.y - r * 0.3, r * 0.1, f.x, f.y, r);
      grad.addColorStop(0, "#86efac");
      grad.addColorStop(0.65, "#22c55e");
      grad.addColorStop(1, "#15803d");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#166534";
      ctx.beginPath();
      ctx.ellipse(f.x + r * 0.2, f.y - r * 0.92, r * 0.35, r * 0.18, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return totalFood;
}

// 繪製敵蟲甲蟲
function drawEnemies(ctx, enemies, timeSec) {
  for (const e of enemies) {
    const legWiggle = Math.sin(timeSec * 18 + e.x * 0.1) * 2;
    ctx.save();
    ctx.translate(e.x, e.y);

    // 六足
    ctx.strokeStyle = "#d8b4fe";
    ctx.lineWidth = 1.4;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 3, 0);
      ctx.lineTo(i * 4 + legWiggle, -10);
      ctx.moveTo(i * 3, 0);
      ctx.lineTo(i * 4 - legWiggle, 10);
      ctx.stroke();
    }

    // 甲殼背甲
    const shellGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, 8.5);
    shellGrad.addColorStop(0, "#c084fc");
    shellGrad.addColorStop(0.6, "#7e22ce");
    shellGrad.addColorStop(1, "#4c1d95");
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.5, 6.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 血條
    const barW = 24;
    const hpRatio = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(-barW / 2, -15, barW, 3.5);
    ctx.fillStyle = "#e879f9";
    ctx.fillRect(-barW / 2, -15, barW * hpRatio, 3.5);

    ctx.restore();
  }
}

export function renderSimulation(ctx, state) {
  const timeSec = performance.now() * 0.001;
  ctx.clearRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  drawEnvironment(ctx, state, timeSec);

  // 地表費洛蒙發光軌跡
  for (let gy = 0; gy < state.rows; gy++) {
    const py = gy * CONFIG.CELL;
    if (py >= CONFIG.SURFACE_Y) continue;
    for (let gx = 0; gx < state.cols; gx++) {
      const p = state.pheromone[gy * state.cols + gx];
      if (p > 0.01) {
        ctx.fillStyle = `rgba(56, 189, 248, ${p * 0.42})`;
        ctx.fillRect(gx * CONFIG.CELL, py, CONFIG.CELL, CONFIG.CELL);
      }
    }
  }

  const totalFood = drawFoods(ctx, state.foods);

  // 波紋特效
  for (const d of state.drops) {
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = Math.max(0, d.alpha);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 地表立體蟻丘入口
  const moundGrad = ctx.createRadialGradient(
    state.nest.x - 4,
    state.nest.y - 4,
    2,
    state.nest.x,
    state.nest.y,
    state.nest.radius
  );
  moundGrad.addColorStop(0, "#fde047");
  moundGrad.addColorStop(0.65, "#eab308");
  moundGrad.addColorStop(1, "#a16207");
  ctx.fillStyle = moundGrad;
  ctx.beginPath();
  ctx.arc(state.nest.x, state.nest.y, state.nest.radius, 0, Math.PI * 2);
  ctx.fill();

  // 入口中央深色洞口
  ctx.fillStyle = "#422006";
  ctx.beginPath();
  ctx.ellipse(state.nest.x, state.nest.y + 3, 7, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 繪製地底各巢室儲存的糧食堆（金黃／翠綠穀粒堆）
  let chamberStoredFood = 0;
  if (state._blockPlan) {
    for (const blk of state._blockPlan.blocks) {
      if (!blk.carved || blk.isEntranceVestibule || !blk.storedFood) continue;
      chamberStoredFood += blk.storedFood;
      const pileCount = Math.min(28, blk.storedFood);
      for (let p = 0; p < pileCount; p++) {
        const ang = p * 2.39996; // 黃金角螺旋排列成自然糧堆
        const dist = Math.sqrt(p / pileCount) * Math.max(6, blk.carvedRadius * CONFIG.CELL * 0.52);
        const fx = blk.x + Math.cos(ang) * dist;
        const fy = blk.y + Math.sin(ang) * dist * 0.78;
        ctx.fillStyle = p % 3 === 0 ? "#86efac" : "#facc15";
        ctx.beginPath();
        ctx.arc(fx, fy, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 畫地底的「卵」
  for (const egg of state.eggs) {
    const progress = 1 - egg.timerFrames / egg.maxFrames;
    ctx.fillStyle = egg.role === "soldier" ? "#fda4af" : "#fef9c3";
    ctx.beginPath();
    ctx.ellipse(egg.x, egg.y, 3.4 + progress * 1.2, 2.3 + progress * 0.8, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  drawQueen(ctx, state.queen, timeSec);

  let workers = 0;
  let soldiers = 0;
  for (const ant of state.ants) {
    if (ant.role === "soldier") soldiers += 1;
    else workers += 1;
    drawAntBody(ctx, ant, timeSec);
  }

  drawEnemies(ctx, state.enemies, timeSec);

  // 更新 HUD 數據
  document.getElementById("workerCount").textContent = workers;
  document.getElementById("soldierCount").textContent = soldiers;
  document.getElementById("eggCount").textContent = state.eggs.length;
  document.getElementById("enemyCount").textContent = state.enemies.length;
  const chamberEl = document.getElementById("chamberCount");
  if (chamberEl && state._blockPlan) {
    chamberEl.textContent = state._blockPlan.blocks.filter((b) => b.carved && !b.isEntranceVestibule).length;
  }
  const totalStored = state.nest.food + (state.queen ? state.queen.foodBuffer : 0) + chamberStoredFood;
  document.getElementById("foodStored").textContent = totalStored;
  document.getElementById("foodRemain").textContent = totalFood;
  document.getElementById("nextDrop").textContent = state.autoDropEnabled
    ? `${Math.max(0, state.dropTimerFrames / CONFIG.FPS).toFixed(1)}s`
    : "已關閉";
}