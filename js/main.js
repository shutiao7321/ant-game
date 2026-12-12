import { CONFIG, syncConfigViewport } from "./config.js";
import { createAnt, updateAnts, updateEggs } from "./ant.js";
import { spawnEnemy, updateEnemies } from "./enemy.js";
import { createQueen, updateQueen, requestQueenEgg } from "./queen.js";
import { renderSimulation } from "./renderer.js";

const canvas = document.getElementById("sim");
const ctx = canvas.getContext("2d");

syncConfigViewport(window.innerWidth, window.innerHeight);
canvas.width = CONFIG.WIDTH;
canvas.height = CONFIG.HEIGHT;

let COLS = Math.floor(CONFIG.WIDTH / CONFIG.CELL);
let ROWS = Math.floor(CONFIG.HEIGHT / CONFIG.CELL);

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
  queen: null,
  foods: [],
  drops: [],
  enemies: [],
  ants: [],
  eggs: [],
  chambers: [],
  links: [],
  dug: null,
  pheromone: null,
  _blockPlan: null,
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

function initSim() {
  state.nest = { x: CONFIG.NEST.x, y: CONFIG.NEST.y, radius: CONFIG.NEST.radius, food: 0 };
  // 蟻后開局位於地表入口，親自往下開挖第一個巢室
  state.queen = createQueen(CONFIG.NEST.x, CONFIG.NEST.y + 4);
  state.foods = [
    { x: CONFIG.WIDTH * 0.78, y: CONFIG.SURFACE_Y * 0.38, amount: 85, isMeat: false },
    { x: CONFIG.WIDTH * 0.22, y: CONFIG.SURFACE_Y * 0.52, amount: 85, isMeat: false },
    { x: CONFIG.WIDTH * 0.64, y: CONFIG.SURFACE_Y * 0.72, amount: 70, isMeat: false },
  ];
  state.drops = [];
  state.enemies = [];
  state.eggs = [];
  state.chambers = [];
  state.links = [];
  state._blockPlan = null;
  state.dug = new Uint8Array(COLS * ROWS);
  state.pheromone = new Float32Array(COLS * ROWS);
  state.ants = [];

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

// 視窗大小動態縮放時，等比例平移並保留現有地底洞穴、巢室藍圖與場上實體，不打斷遊玩進度
function handleResize() {
  const oldW = CONFIG.WIDTH;
  const oldH = CONFIG.HEIGHT;
  const oldSurfaceY = CONFIG.SURFACE_Y;
  const oldNestX = CONFIG.NEST.x;
  const oldCols = COLS;
  const oldRows = ROWS;
  const oldDug = state.dug;
  const oldPheromone = state.pheromone;

  syncConfigViewport(window.innerWidth, window.innerHeight);
  canvas.width = CONFIG.WIDTH;
  canvas.height = CONFIG.HEIGHT;
  COLS = Math.floor(CONFIG.WIDTH / CONFIG.CELL);
  ROWS = Math.floor(CONFIG.HEIGHT / CONFIG.CELL);
  state.cols = COLS;
  state.rows = ROWS;

  const dx = CONFIG.NEST.x - oldNestX;
  const dySurface = CONFIG.SURFACE_Y - oldSurfaceY;
  const scaleX = CONFIG.WIDTH / oldW;
  const scaleSurfaceY = CONFIG.SURFACE_Y / oldSurfaceY;

  if (state.nest) {
    state.nest.x = CONFIG.NEST.x;
    state.nest.y = CONFIG.NEST.y;
  }

  for (const f of state.foods) {
    f.x = Math.max(20, Math.min(CONFIG.WIDTH - 20, f.x * scaleX));
    f.y = Math.max(20, Math.min(CONFIG.SURFACE_Y - 18, f.y * scaleSurfaceY));
  }

  for (const e of state.enemies) {
    e.x = Math.max(12, Math.min(CONFIG.WIDTH - 12, e.x * scaleX));
    e.y = Math.max(12, Math.min(CONFIG.SURFACE_Y - 8, e.y * scaleSurfaceY));
  }

  for (const ant of state.ants) {
    if (ant.y >= oldSurfaceY) {
      ant.x = Math.max(8, Math.min(CONFIG.WIDTH - 8, ant.x + dx));
      ant.y = Math.max(CONFIG.SURFACE_Y, Math.min(CONFIG.HEIGHT - 8, ant.y + dySurface));
    } else {
      ant.x = Math.max(8, Math.min(CONFIG.WIDTH - 8, ant.x * scaleX));
      ant.y = Math.max(8, Math.min(CONFIG.SURFACE_Y - 4, ant.y * scaleSurfaceY));
    }
  }

  for (const egg of state.eggs) {
    egg.x = Math.max(8, Math.min(CONFIG.WIDTH - 8, egg.x + dx));
    egg.y = Math.max(CONFIG.SURFACE_Y + 4, Math.min(CONFIG.HEIGHT - 8, egg.y + dySurface));
  }

  if (state.queen) {
    if (state.queen.y >= oldSurfaceY) {
      state.queen.x = Math.max(12, Math.min(CONFIG.WIDTH - 12, state.queen.x + dx));
      state.queen.y = Math.max(CONFIG.SURFACE_Y, Math.min(CONFIG.HEIGHT - 12, state.queen.y + dySurface));
    } else {
      state.queen.x = CONFIG.NEST.x;
      state.queen.y = CONFIG.NEST.y + 4;
    }
  }

  if (state._blockPlan) {
    state._blockPlan.undergroundFull = false;
    for (const b of state._blockPlan.blocks) {
      b.x += dx;
      b.y += dySurface;
    }
    for (const t of state._blockPlan.tunnels) {
      t.fromX += dx;
      t.fromY += dySurface;
      t.toX += dx;
      t.toY += dySurface;
      if (t.pathData && t.pathData.points) {
        for (const pt of t.pathData.points) {
          pt.x += dx;
          pt.y += dySurface;
        }
      }
    }
  }

  const newDug = new Uint8Array(COLS * ROWS);
  const newPheromone = new Float32Array(COLS * ROWS);
  const shiftGx = Math.round(dx / CONFIG.CELL);
  const shiftGy = Math.round(dySurface / CONFIG.CELL);

  if (oldDug) {
    for (let gy = 0; gy < oldRows; gy++) {
      const py = gy * CONFIG.CELL;
      if (py < oldSurfaceY) continue;
      const ngy = gy + shiftGy;
      if (ngy < 0 || ngy >= ROWS) continue;
      for (let gx = 0; gx < oldCols; gx++) {
        if (oldDug[gy * oldCols + gx] === 1) {
          const ngx = gx + shiftGx;
          if (ngx >= 0 && ngx < COLS) {
            newDug[ngy * COLS + ngx] = 1;
          }
        }
      }
    }
  }

  if (oldPheromone) {
    for (let gy = 0; gy < oldRows; gy++) {
      if (gy * CONFIG.CELL >= oldSurfaceY) continue;
      const ngy = Math.min(ROWS - 1, Math.round(gy * scaleSurfaceY));
      for (let gx = 0; gx < oldCols; gx++) {
        const val = oldPheromone[gy * oldCols + gx];
        if (val > 0.005) {
          const ngx = Math.min(COLS - 1, Math.round(gx * scaleX));
          newPheromone[ngy * COLS + ngx] = val;
        }
      }
    }
  }

  state.dug = newDug;
  state.pheromone = newPheromone;
}

window.addEventListener("resize", handleResize);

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

  updateEggs(state);
  updateQueen(state);
  updateAnts(state);
  updateEnemies(state);
}

function draw() {
  renderSimulation(ctx, state);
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
  requestQueenEgg(state, "soldier");
});

const btnFullscreen = document.getElementById("btnFullscreen");
if (btnFullscreen) {
  btnFullscreen.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });
}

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