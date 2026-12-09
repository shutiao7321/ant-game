import { CONFIG } from "./config.js";
import { createAnt, spawnEgg, updateAnts, updateEggs, carveSegment, carveCircle } from "./ant.js";
import { spawnEnemy, updateEnemies } from "./enemy.js";

const canvas = document.getElementById("sim");
canvas.width = CONFIG.WIDTH;
canvas.height = CONFIG.HEIGHT;
const ctx = canvas.getContext("2d");

const COLS = Math.floor(CONFIG.WIDTH / CONFIG.CELL);
const ROWS = Math.floor(CONFIG.HEIGHT / CONFIG.CELL);

const state = {
  paused: false,
  simSteps: 1,
  evaporation: 0.992,
  autoDropEnabled: true,
  dropIntervalSec: 5.0,
  dropTimerFrames: 0,
  enemySpawnTimer: 0,
  soldierRatio: 0.3,
  cols: COLS,
  rows: ROWS,
  nest: null,
  foods: [],
  drops: [],
  enemies: [],
  ants: [],
  eggs: [],
  chambers: [],
  links: [],
  dug: null,
  pheromone: null,
  homePheromone: null,
  onEnemyKilled(x, y, amount) {
    spawnFood(x, y, amount, "#f43f5e");
  },
};

function spawnFood(x, y, amount = 60, ringColor = "#4ade80") {
  const safeY = Math.min(y, CONFIG.SURFACE_Y - 18);
  state.foods.push({ x, y: safeY, amount, isMeat: ringColor !== "#4ade80" });
  state.drops.push({ x, y: safeY, radius: 4, alpha: 0.95, color: ringColor });
}

function dropRandomFood() {
  const margin = 55;
  let x, y;
  do {
    x = margin + Math.random() * (CONFIG.WIDTH - margin * 2);
    y = 35 + Math.random() * (CONFIG.SURFACE_Y - 75);
  } while (Math.hypot(x - state.nest.x, y - state.nest.y) < 120);

  spawnFood(x, y, 55 + Math.floor(Math.random() * 35));
}

function initNestNetwork() {
  const nx = CONFIG.NEST.x;
  const sy = CONFIG.SURFACE_Y;

  const c1 = { x: nx, y: sy + 55, rx: 18, ry: 12 };
  const c2 = { x: nx - 55, y: sy + 115, rx: 20, ry: 13 };
  const c3 = { x: nx + 65, y: sy + 125, rx: 20, ry: 13 };
  const c4 = { x: nx, y: sy + 185, rx: 22, ry: 14 };

  state.chambers = [c1, c2, c3, c4];
  state.links = [
    { x1: nx, y1: sy, cx: nx - 4, cy: sy + 28, x2: c1.x, y2: c1.y },
    { x1: c1.x, y1: c1.y, cx: nx - 32, cy: sy + 82, x2: c2.x, y2: c2.y },
    { x1: c1.x, y1: c1.y, cx: nx + 38, cy: sy + 88, x2: c3.x, y2: c3.y },
    { x1: c2.x, y1: c2.y, cx: nx - 28, cy: sy + 152, x2: c4.x, y2: c4.y },
    { x1: c3.x, y1: c3.y, cx: nx + 36, cy: sy + 158, x2: c4.x, y2: c4.y },
  ];

  for (const lk of state.links) {
    carveSegment(state, lk.x1, lk.y1, lk.cx, lk.cy, 2);
    carveSegment(state, lk.cx, lk.cy, lk.x2, lk.y2, 2);
  }
  for (const ch of state.chambers) {
    carveCircle(state, ch.x, ch.y, 4);
  }
}

function initSim() {
  state.nest = { x: CONFIG.NEST.x, y: CONFIG.NEST.y, radius: CONFIG.NEST.radius, food: 0 };
  state.foods = [
    { x: 740, y: 130, amount: 80, isMeat: false },
    { x: 800, y: 255, amount: 80, isMeat: false },
    { x: 580, y: 195, amount: 60, isMeat: false },
  ];
  state.drops = [];
  state.enemies = [];
  state.eggs = [];
  state.chambers = [];
  state.links = [];
  state.dug = new Uint8Array(COLS * ROWS);
  state.pheromone = new Float32Array(COLS * ROWS);
  state.homePheromone = new Float32Array(COLS * ROWS);
  state.ants = [];

  initNestNetwork();

  state.dropTimerFrames = Math.round(state.dropIntervalSec * CONFIG.FPS);
  state.enemySpawnTimer = Math.round(9 * CONFIG.FPS);

  for (let i = 0; i < 28; i++) {
    state.ants.push(createAnt(state.nest.x, state.nest.y, "worker"));
  }
  for (let i = 0; i < 8; i++) {
    state.ants.push(createAnt(state.nest.x, state.nest.y, "soldier"));
  }
  spawnEnemy(state.enemies);
}

function update() {
  if (state.autoDropEnabled) {
    state.dropTimerFrames -= 1;
    if (state.dropTimerFrames <= 0) {
      dropRandomFood();
      state.dropTimerFrames = Math.round(state.dropIntervalSec * CONFIG.FPS);
    }
  }

  state.enemySpawnTimer -= 1;
  if (state.enemySpawnTimer <= 0) {
    if (state.enemies.length < CONFIG.ENEMY.maxEnemies) {
      spawnEnemy(state.enemies);
    }
    state.enemySpawnTimer = Math.round(CONFIG.ENEMY.spawnIntervalSec * CONFIG.FPS);
  }

  for (let i = state.drops.length - 1; i >= 0; i--) {
    state.drops[i].radius += 1.2;
    state.drops[i].alpha -= 0.025;
    if (state.drops[i].alpha <= 0) state.drops.splice(i, 1);
  }

  for (let i = 0; i < state.pheromone.length; i++) {
    state.pheromone[i] *= state.evaporation;
    if (state.pheromone[i] < 0.005) state.pheromone[i] = 0;
  }

  for (let i = 0; i < state.homePheromone.length; i++) {
    state.homePheromone[i] *= state.evaporation;
    if (state.homePheromone[i] < 0.005) state.homePheromone[i] = 0;
  }

  updateEggs(state);
  updateAnts(state);
  updateEnemies(state);
}

function draw() {
  ctx.clearRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  // 地表背景
  ctx.fillStyle = "#0e131b";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.SURFACE_Y);

  // 地底岩土層漸層背景
  const soilGrad = ctx.createLinearGradient(0, CONFIG.SURFACE_Y, 0, CONFIG.HEIGHT);
  soilGrad.addColorStop(0, "#2b1e14");
  soilGrad.addColorStop(1, "#1b120c");
  ctx.fillStyle = soilGrad;
  ctx.fillRect(0, CONFIG.SURFACE_Y, CONFIG.WIDTH, CONFIG.HEIGHT - CONFIG.SURFACE_Y);

  // 畫已挖開的地下網格通道
  ctx.fillStyle = "#110b07";
  for (let gy = 0; gy < ROWS; gy++) {
    const py = gy * CONFIG.CELL + CONFIG.CELL * 0.5;
    if (py < CONFIG.SURFACE_Y) continue;
    for (let gx = 0; gx < COLS; gx++) {
      if (state.dug[gy * COLS + gx] === 1) {
        const px = gx * CONFIG.CELL + CONFIG.CELL * 0.5;
        ctx.beginPath();
        ctx.arc(px, py, CONFIG.CELL * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 畫巢狀結構的曲線通道骨架與室壁
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const lk of state.links) {
    ctx.strokeStyle = "#3b281a";
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(lk.x1, lk.y1);
    ctx.quadraticCurveTo(lk.cx, lk.cy, lk.x2, lk.y2);
    ctx.stroke();

    ctx.strokeStyle = "#120b07";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(lk.x1, lk.y1);
    ctx.quadraticCurveTo(lk.cx, lk.cy, lk.x2, lk.y2);
    ctx.stroke();
  }
  ctx.restore();

  // 畫地下巢室空間
  for (const ch of state.chambers) {
    ctx.fillStyle = "#150e09";
    ctx.strokeStyle = "#3d2a1c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(ch.x, ch.y, ch.rx || 18, ch.ry || 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 地表與地底分界線
  ctx.strokeStyle = "#6e4d32";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, CONFIG.SURFACE_Y);
  ctx.lineTo(CONFIG.WIDTH, CONFIG.SURFACE_Y);
  ctx.stroke();

  // 地表食物費洛蒙
  for (let gy = 0; gy < ROWS; gy++) {
    const py = gy * CONFIG.CELL;
    if (py >= CONFIG.SURFACE_Y) continue;
    for (let gx = 0; gx < COLS; gx++) {
      const p = state.pheromone[gy * COLS + gx];
      if (p > 0.01) {
        ctx.fillStyle = `rgba(96, 165, 250, ${p * 0.45})`;
        ctx.fillRect(gx * CONFIG.CELL, py, CONFIG.CELL, CONFIG.CELL);
      }
    }
  }

  // 畫食物
  let totalFood = 0;
  for (const f of state.foods) {
    if (f.amount > 0) {
      totalFood += f.amount;
      const r = 6 + Math.sqrt(f.amount) * 1.4;
      ctx.fillStyle = f.isMeat ? "#fb7185" : "#4ade80";
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 畫波紋特效
  for (const d of state.drops) {
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = Math.max(0, d.alpha);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 畫地表巢穴
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(state.nest.x, state.nest.y, state.nest.radius, 0, Math.PI * 2);
  ctx.fill();

  // 畫地底的「卵」
  for (const egg of state.eggs) {
    const progress = 1 - egg.timerFrames / egg.maxFrames;
    ctx.fillStyle = egg.role === "soldier" ? "#fca5a5" : "#fef08a";
    ctx.beginPath();
    ctx.ellipse(egg.x, egg.y, 3.4 + progress * 1.2, 2.3 + progress * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 畫螞蟻
  let workers = 0;
  let soldiers = 0;
  for (const ant of state.ants) {
    if (ant.role === "soldier") {
      soldiers += 1;
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.arc(ant.x, ant.y, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      workers += 1;
      ctx.fillStyle = ant.hasFood ? "#fb923c" : (ant.digging ? "#fde047" : "#f8fafc");
      ctx.beginPath();
      ctx.arc(ant.x, ant.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 畫敵蟲與血條
  for (const e of state.enemies) {
    ctx.fillStyle = "#a855f7";
    ctx.beginPath();
    ctx.arc(e.x, e.y, 7.5, 0, Math.PI * 2);
    ctx.fill();

    const barW = 22;
    const hpRatio = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(e.x - barW / 2, e.y - 13, barW, 3);
    ctx.fillStyle = "#c084fc";
    ctx.fillRect(e.x - barW / 2, e.y - 13, barW * hpRatio, 3);
  }

  document.getElementById("workerCount").textContent = workers;
  document.getElementById("soldierCount").textContent = soldiers;
  document.getElementById("eggCount").textContent = state.eggs.length;
  document.getElementById("enemyCount").textContent = state.enemies.length;
  document.getElementById("foodStored").textContent = state.nest.food;
  document.getElementById("foodRemain").textContent = totalFood;
  document.getElementById("nextDrop").textContent = state.autoDropEnabled
    ? `${Math.max(0, state.dropTimerFrames / CONFIG.FPS).toFixed(1)}s`
    : "已關閉";
}

function loop() {
  if (!state.paused) {
    for (let s = 0; s < state.simSteps; s++) {
      update();
    }
  }
  draw();
  requestAnimationFrame(loop);
}

const btnPause = document.getElementById("btnPause");
btnPause.addEventListener("click", () => {
  state.paused = !state.paused;
  btnPause.textContent = state.paused ? "▶ 繼續" : "⏸ 暫停";
  btnPause.classList.toggle("active", state.paused);
});

const speedButtons = [
  { id: "btnSpeed1", step: 1 },
  { id: "btnSpeed2", step: 2 },
  { id: "btnSpeed5", step: 5 },
];
for (const item of speedButtons) {
  document.getElementById(item.id).addEventListener("click", (e) => {
    state.simSteps = item.step;
    speedButtons.forEach((b) => document.getElementById(b.id).classList.remove("active"));
    e.target.classList.add("active");
  });
}

const btnAutoDrop = document.getElementById("btnAutoDrop");
btnAutoDrop.addEventListener("click", () => {
  state.autoDropEnabled = !state.autoDropEnabled;
  btnAutoDrop.textContent = state.autoDropEnabled ? "🌧 自動降食：開" : "🌧 自動降食：關";
  btnAutoDrop.classList.toggle("active", state.autoDropEnabled);
});

document.getElementById("btnSpawnEnemy").addEventListener("click", () => {
  spawnEnemy(state.enemies);
});

document.getElementById("btnRecruitSoldier").addEventListener("click", () => {
  if (state.nest.food >= CONFIG.NEST.spawnCost && (state.ants.length + state.eggs.length) < CONFIG.NEST.maxAnts) {
    state.nest.food -= CONFIG.NEST.spawnCost;
    spawnEgg(state, "soldier");
  }
});

document.getElementById("btnReset").addEventListener("click", initSim);

document.getElementById("sliderEvap").addEventListener("input", (e) => {
  state.evaporation = parseFloat(e.target.value);
  document.getElementById("valEvap").textContent = state.evaporation.toFixed(3);
});

document.getElementById("sliderDrop").addEventListener("input", (e) => {
  state.dropIntervalSec = parseFloat(e.target.value);
  document.getElementById("valDrop").textContent = state.dropIntervalSec.toFixed(1);
  state.dropTimerFrames = Math.min(state.dropTimerFrames, Math.round(state.dropIntervalSec * CONFIG.FPS));
});

document.getElementById("sliderSoldierRatio").addEventListener("input", (e) => {
  state.soldierRatio = parseInt(e.target.value, 10) / 100;
  document.getElementById("valSoldierRatio").textContent = e.target.value;
});

canvas.addEventListener("click", (e) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = CONFIG.WIDTH / rect.width;
  const scaleY = CONFIG.HEIGHT / rect.height;
  spawnFood((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY, 60);
});

initSim();
loop();