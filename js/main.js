import { CONFIG } from "./config.js";
import { createAnt, updateAnts } from "./ant.js";
import { spawnEnemy, updateEnemies } from "./enemy.js";

const canvas = document.getElementById("sim");
const ctx = canvas.getContext("2d");

const COLS = Math.floor(CONFIG.WIDTH / CONFIG.CELL);
const ROWS = Math.floor(CONFIG.HEIGHT / CONFIG.CELL);

const state = {
  paused: false,
  simSteps: 1,
  speedMultiplier: 1.0,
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
  pheromone: null,
  onEnemyKilled(x, y, amount) {
    spawnFood(x, y, amount, "#f43f5e");
  },
};

function spawnFood(x, y, amount = 60, ringColor = "#4ade80") {
  state.foods.push({ x, y, amount, isMeat: ringColor !== "#4ade80" });
  state.drops.push({ x, y, radius: 4, alpha: 0.95, color: ringColor });
}

function dropRandomFood() {
  const margin = 60;
  let x, y;
  do {
    x = margin + Math.random() * (CONFIG.WIDTH - margin * 2);
    y = margin + Math.random() * (CONFIG.HEIGHT - margin * 2);
  } while (Math.hypot(x - state.nest.x, y - state.nest.y) < 110);

  spawnFood(x, y, 55 + Math.floor(Math.random() * 35));
}

function initSim() {
  state.nest = { x: CONFIG.NEST.x, y: CONFIG.NEST.y, radius: CONFIG.NEST.radius, food: 0 };
  state.foods = [
    { x: 620, y: 140, amount: 80, isMeat: false },
    { x: 660, y: 340, amount: 80, isMeat: false },
    { x: 520, y: 250, amount: 60, isMeat: false },
  ];
  state.drops = [];
  state.enemies = [];
  state.dropTimerFrames = Math.round(state.dropIntervalSec * CONFIG.FPS);
  state.enemySpawnTimer = Math.round(6 * CONFIG.FPS);
  state.pheromone = new Float32Array(COLS * ROWS);
  state.ants = [];

  for (let i = 0; i < 30; i++) {
    state.ants.push(createAnt(state.nest.x, state.nest.y, "worker"));
  }
  for (let i = 0; i < 6; i++) {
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

  // 定時刷新敵對昆蟲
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

  updateAnts(state);
  updateEnemies(state);
}

function draw() {
  ctx.clearRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  // 畫費洛蒙
  for (let gy = 0; gy < ROWS; gy++) {
    for (let gx = 0; gx < COLS; gx++) {
      const p = state.pheromone[gy * COLS + gx];
      if (p > 0.01) {
        ctx.fillStyle = `rgba(96, 165, 250, ${p * 0.45})`;
        ctx.fillRect(gx * CONFIG.CELL, gy * CONFIG.CELL, CONFIG.CELL, CONFIG.CELL);
      }
    }
  }

  // 畫食物（一般植物食物為綠色，敵蟲屍體轉化為粉紅色肉塊）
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

  // 畫巢穴
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(state.nest.x, state.nest.y, state.nest.radius, 0, Math.PI * 2);
  ctx.fill();

  // 畫螞蟻（區分工蟻與兵蟻）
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
      ctx.fillStyle = ant.hasFood ? "#fb923c" : "#f8fafc";
      ctx.beginPath();
      ctx.arc(ant.x, ant.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 畫敵對昆蟲與血條
  for (const e of state.enemies) {
    ctx.fillStyle = "#a855f7";
    ctx.beginPath();
    ctx.arc(e.x, e.y, 7.5, 0, Math.PI * 2);
    ctx.fill();

    // 血條
    const barW = 22;
    const hpRatio = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(e.x - barW / 2, e.y - 13, barW, 3);
    ctx.fillStyle = "#c084fc";
    ctx.fillRect(e.x - barW / 2, e.y - 13, barW * hpRatio, 3);
  }

  document.getElementById("workerCount").textContent = workers;
  document.getElementById("soldierCount").textContent = soldiers;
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

// 事件綁定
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
  if (state.nest.food >= 10 && state.ants.length < CONFIG.NEST.maxAnts) {
    state.nest.food -= 10;
    state.ants.push(createAnt(state.nest.x, state.nest.y, "soldier"));
  }
});

document.getElementById("btnReset").addEventListener("click", initSim);

document.getElementById("sliderSpeed").addEventListener("input", (e) => {
  state.speedMultiplier = parseFloat(e.target.value);
  document.getElementById("valSpeed").textContent = state.speedMultiplier.toFixed(1);
});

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
  spawnFood(e.clientX - rect.left, e.clientY - rect.top, 60);
});

initSim();
loop();