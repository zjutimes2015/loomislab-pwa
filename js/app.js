import {
  LOOMIS_STEPS,
  createDemoGeo,
  ensureFaceLandmarker,
  fitLoomisFromLandmarks,
  renderLoomisBoard,
} from './loomis.js';
import {
  createDemoWatercolorSource,
  renderWatercolorView,
  solveWatercolorRecipe,
} from './watercolor.js';
import {
  buildShareReportCanvas,
  createDemoSkewedPaper,
  detectPaperCornersCV,
  isOpenCVReady,
  loadOpenCV,
  renderOverlayAndCritique,
  warpPaperToSquare,
} from './critique.js';
import {
  CURATED_MASTERPIECES,
  MASTER_LAYERS,
  createOfflineMasterpieceDemo,
  extractMasterPalette,
  getAicImageUrl,
  renderMasterLayer,
  searchAicPublicDomain,
} from './masterpiece.js';

const $ = (id) => document.getElementById(id);

const S = {
  tab: 'master',
  // Loomis 状态
  step: 1,
  maxStep: LOOMIS_STEPS.length,
  geo: createDemoGeo(22, 6, -2),
  lm: null,
  photo: null,
  demo: true,
  stream: null,
  // 水彩状态
  wcSource: null,
  wcMode: 'value3',
  wcPickedPoint: null,
  // 纠错状态
  paperSource: null,
  paperCorners: [
    { x: 90, y: 70 },
    { x: 550, y: 70 },
    { x: 550, y: 570 },
    { x: 90, y: 570 },
  ],
  draggingCorner: -1,
  warpedUser: null,
  flickerTimer: null,
  flickerState: 'both',
  customRefCanvas: null, // 若从名画工坊送入纠错，优先作为参考线稿
  lastCritiqueReport: null,
  // 世界名画大师工坊状态
  masterMeta: CURATED_MASTERPIECES[0],
  masterSource: null,
  masterLayer: 1,
  masterGuide: 'thirds',
  masterPalette: [],
  // 匿名学习埋点（仅存本地 localStorage）
  events: JSON.parse(localStorage.getItem('loomislab_events_v2') || '[]'),
  stepEnter: performance.now(),
};

const CLOUD_ANALYTICS_EVENTS = new Set([
  'page_open',
  'switch_tab',
  'analyze_ok',
  'wc_pick_color',
  'critique_run',
  'master_load',
  'master_layer',
  'export_png',
  'demo_loomis',
]);

function logEvent(type, extra = {}) {
  const now = performance.now();
  const payload = {
    t: Date.now(),
    tab: S.tab,
    type,
    step: S.step,
    dwellMs: Math.round(now - S.stepEnter),
    ...extra,
  };
  S.events.push(payload);
  if (S.events.length > 5000) S.events = S.events.slice(-5000);
  localStorage.setItem('loomislab_events_v2', JSON.stringify(S.events));

  // 上报匿名功能事件至 Vercel Web Analytics（仅关键漏斗指标，零 PII / 不传照片）
  if (CLOUD_ANALYTICS_EVENTS.has(type) && typeof window.va === 'function') {
    const flatData = { tab: S.tab, step: S.step };
    for (const [k, v] of Object.entries(extra)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        flatData[k] = v;
      }
    }
    window.va('event', { name: type, data: flatData });
  }
}

function setStatus(id, msg, kind = '') {
  const el = $(id);
  if (!el) return;
  el.textContent = msg;
  el.className = `status-bar ${kind}`.trim();
}

function toSquareCanvas(src, w, h, size = 800, bg = '#f6f2e8') {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  const scale = Math.min(size / w, size / h);
  ctx.drawImage(src, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale);
  return c;
}

/* ==================== 1. 顶部标签切换 ==================== */
function switchTab(tab) {
  S.tab = tab;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.workspace').forEach((w) => w.classList.toggle('active', w.id === `ws-${tab}`));
  logEvent('switch_tab', { to: tab });

  if (tab === 'watercolor') {
    if (!S.wcSource) S.wcSource = S.photo || createDemoWatercolorSource();
    renderWatercolor();
  } else if (tab === 'critique') {
    if (!S.paperSource) runDemoSkewedPaper();
    else {
      drawCornerEditor();
      runWarpAndOverlay();
    }
  } else if (tab === 'master') {
    if (!S.masterSource) {
      loadMasterpieceArtwork(CURATED_MASTERPIECES[0]);
    } else {
      renderMasterStudio();
    }
  }
}

/* ==================== 2. 模块一：3D Loomis 结构 ==================== */
function renderLoomis() {
  const board = $('loomisBoard');
  const report = renderLoomisBoard(board, {
    step: S.step,
    geo: S.geo,
    lm: S.lm,
    photo: S.photo,
    demo: S.demo,
    showPhoto: $('chkPhoto').checked,
    showCompare: $('chkCompare').checked,
  });

  $('posLabel').textContent = `第 ${S.step} / ${S.maxStep} 步`;
  $('btnPrev').disabled = S.step <= 1;
  $('btnNext').disabled = S.step >= S.maxStep;
  $('poseBadge').textContent = `姿态源：${S.geo.poseSource} ｜ Yaw ${(S.geo.yaw * 57.3).toFixed(0)}° · Pitch ${(S.geo.pitch * 57.3).toFixed(0)}° · Roll ${(S.geo.roll * 57.3).toFixed(0)}°`;

  document.querySelectorAll('#stepList .step').forEach((el, i) => {
    el.classList.toggle('active', i + 1 === S.step);
    el.classList.toggle('done', i + 1 < S.step);
  });

  const deltaBox = $('deltaBox');
  if (report) {
    deltaBox.style.display = 'block';
    deltaBox.innerHTML =
      `<b>你的结构比例特征（4×4 3D 姿态校正）：</b>` +
      `鼻底比理想标准${report.noseDeltaPx > 0 ? '低' : '高'} ${Math.abs(report.noseDeltaPx)}px（约 ${report.noseDeltaPct}% 颅球半径），` +
      `中庭占比 <b>${report.midThirdPct}%</b>（标准 50%）` +
      (report.eyeRatioPct ? `，双眼中距占颅宽 <b>${report.eyeRatioPct}%</b>` : '') +
      `。`;
  } else {
    deltaBox.style.display = 'none';
  }
}

function gotoStep(n) {
  logEvent('step_leave');
  S.step = Math.max(1, Math.min(S.maxStep, n));
  S.stepEnter = performance.now();
  logEvent('step_enter');
  renderLoomis();
}

async function analyzeFaceCanvas(imgCanvas) {
  try {
    const landmarker = await ensureFaceLandmarker((m) => setStatus('loomisStatus', m));
    const res = landmarker.detect(imgCanvas);
    if (!res.faceLandmarks || !res.faceLandmarks.length) {
      setStatus('loomisStatus', '未检测到人脸，请换一张正脸或 3/4 侧脸且光线均匀的照片。', 'err');
      return;
    }
    S.lm = res.faceLandmarks[0].map((p) => ({ x: p.x * 800, y: p.y * 800 }));
    const matrixData = res.facialTransformationMatrixes?.[0]?.data || null;
    S.photo = imgCanvas;
    S.wcSource = imgCanvas; // 同步给水彩引擎
    S.demo = false;
    S.geo = fitLoomisFromLandmarks(S.lm, matrixData);
    $('demoSliders').style.display = 'none';

    logEvent('analyze_ok', {
      poseSource: S.geo.poseSource,
      yaw: +S.geo.yaw.toFixed(3),
      pitch: +S.geo.pitch.toFixed(3),
      roll: +S.geo.roll.toFixed(3),
    });
    setStatus(
      'loomisStatus',
      `拟合完成（${S.geo.poseSource === '4x4-matrix' ? '已启用 4×4 精确 3D 姿态矩阵' : '关键点兜底'}）。可切换到「水彩明度/混色」或「纸稿纠错」继续练习。`,
      'ok'
    );
    gotoStep(1);
  } catch (e) {
    setStatus('loomisStatus', `模型加载或分析失败：${e.message}（若无法直连 Google 存储，可使用演示模式体验完整 3D 旋转）`, 'err');
  }
}

/** 导出干净参考线稿供「纸稿透视纠错」使用 */
function getReferenceLineartCanvas() {
  if (S.customRefCanvas) return S.customRefCanvas;
  const c = document.createElement('canvas');
  c.width = 600;
  c.height = 600;
  // 按比例缩放当前几何到 600×600
  const scale = 600 / 800;
  const scaledGeo = {
    ...S.geo,
    cx: S.geo.cx * scale,
    cy: S.geo.cy * scale,
    R: S.geo.R * scale,
    brow: S.geo.brow ? { x: S.geo.brow.x * scale, y: S.geo.brow.y * scale } : null,
    noseBase: S.geo.noseBase ? { x: S.geo.noseBase.x * scale, y: S.geo.noseBase.y * scale } : null,
    chin: S.geo.chin ? { x: S.geo.chin.x * scale, y: S.geo.chin.y * scale } : null,
  };
  const scaledLm = S.lm ? S.lm.map((p) => ({ x: p.x * scale, y: p.y * scale })) : null;
  renderLoomisBoard(c, {
    step: 4,
    geo: scaledGeo,
    lm: scaledLm,
    photo: null,
    demo: S.demo,
    showPhoto: false,
    showCompare: true,
    cleanLineart: true,
  });
  return c;
}

/* ==================== 3. 模块二：端侧水彩明度 & 物理混色 ==================== */
function renderWatercolor() {
  if (!S.wcSource) S.wcSource = createDemoWatercolorSource();
  const board = $('wcBoard');
  const stats = renderWatercolorView(board, S.wcSource, S.wcMode);

  // 如果已有取色点，重绘取色十字准星
  if (S.wcPickedPoint) {
    const ctx = board.getContext('2d');
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(S.wcPickedPoint.x, S.wcPickedPoint.y, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#c0563b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(S.wcPickedPoint.x, S.wcPickedPoint.y, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  document.querySelectorAll('.wc-mode-btn').forEach((b) => b.classList.toggle('primary', b.dataset.mode === S.wcMode));

  const barsEl = $('wcValueBars');
  if (stats) {
    barsEl.innerHTML = stats
      .map(
        (s) => `
      <div class="value-bar-row">
        <span style="min-width:110px">${s.label}</span>
        <div class="value-bar-track">
          <div class="value-bar-fill" style="width:${s.pct}%;background:rgb(${s.gray},${s.gray},${s.gray})"></div>
        </div>
        <span style="min-width:34px;text-align:right">${s.pct}%</span>
      </div>`
      )
      .join('');
  } else {
    barsEl.innerHTML = `<p class="note">切换至「3 阶 / 5 阶明度图」查看黑白灰面积占比。点击画布任意位置即可取原图色彩并计算水彩配方。</p>`;
  }
}

function pickWatercolorAt(x, y) {
  if (!S.wcSource) return;
  S.wcPickedPoint = { x, y };
  const sCtx = S.wcSource.getContext('2d');
  // 采样 5×5 平均色，避免单像素噪点
  const sx = Math.max(2, Math.min(S.wcSource.width - 3, Math.round((x / 800) * S.wcSource.width)));
  const sy = Math.max(2, Math.min(S.wcSource.height - 3, Math.round((y / 800) * S.wcSource.height)));
  const data = sCtx.getImageData(sx - 2, sy - 2, 5, 5).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i]; g += data[i + 1]; b += data[i + 2];
  }
  const n = data.length / 4;
  const rgb = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  const recipe = solveWatercolorRecipe(rgb);

  renderWatercolor();
  const box = $('wcRecipeBox');
  const rgbCss = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

  if (recipe.isWhitePaper) {
    box.innerHTML = `
      <div class="swatch-pair">
        <div class="swatch-box"><div class="swatch-color" style="background:${rgbCss(rgb)}"></div><div class="swatch-label">取样目标色</div></div>
        <div class="swatch-box"><div class="swatch-color" style="background:${rgbCss(recipe.predicted)}"></div><div class="swatch-label">建议：留白</div></div>
      </div>
      <div class="callout">${recipe.tip}</div>`;
  } else {
    const items = recipe.ingredients
      .map(
        (ing) => `
      <div class="recipe-item">
        <span class="recipe-dot" style="background:${rgbCss(ing.rgb)}"></span>
        <span><b>${ing.name}</b> (${ing.en})</span>
        <span style="margin-left:auto;font-weight:700">${ing.pct}%</span>
      </div>`
      )
      .join('');
    box.innerHTML = `
      <div class="swatch-pair">
        <div class="swatch-box"><div class="swatch-color" style="background:${rgbCss(rgb)}"></div><div class="swatch-label">目标色 RGB(${rgb.join(',')})</div></div>
        <div class="swatch-box"><div class="swatch-color" style="background:${rgbCss(recipe.predicted)}"></div><div class="swatch-label">预测混色 (匹配度 ${recipe.matchAccuracy}%)</div></div>
      </div>
      <div class="recipe-list">
        ${items}
        <div class="recipe-item">
          <span class="recipe-dot" style="background:#eef5fc"></span>
          <span><b>清水稀释（纸白透出）</b></span>
          <span style="margin-left:auto;font-weight:700">${recipe.waterPct}%</span>
        </div>
      </div>
      <div class="callout info" style="margin-top:8px">${recipe.tip}</div>`;
  }
  logEvent('wc_pick_color', { rgb, waterPct: recipe.waterPct });
}

/* ==================== 4. 模块三：OpenCV.js 纸稿透视叠图纠错 ==================== */
function drawCornerEditor() {
  const c = $('paperEditBoard');
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!S.paperSource) return;

  ctx.drawImage(S.paperSource, 0, 0, c.width, c.height);

  // 绘制四边形框线
  ctx.save();
  ctx.strokeStyle = '#c0563b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  S.paperCorners.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.stroke();

  // 绘制 4 个可拖拽角点
  const labels = ['左上', '右上', '右下', '左下'];
  S.paperCorners.forEach((p, idx) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c0563b';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#262523';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(labels[idx], p.x - 11, p.y - 16);
  });
  ctx.restore();
}

function runWarpAndOverlay() {
  if (!S.paperSource) return;
  const refCanvas = getReferenceLineartCanvas();
  const { canvas: warped, engine } = warpPaperToSquare(S.paperSource, S.paperCorners, 600);
  S.warpedUser = warped;

  const alpha = Number($('rngAlpha').value) / 100;
  const report = renderOverlayAndCritique($('critiqueBoard'), refCanvas, warped, alpha, S.flickerState);
  S.lastCritiqueReport = report;

  $('scoreAlign').textContent = `${report.alignScore}`;
  $('scoreProp').textContent = `${report.proportionScore}`;
  $('scoreContrast').textContent = `${report.contrastScore}`;
  $('critiqueAdvice').innerHTML = report.advice.map((a) => `<li>${a}</li>`).join('');
  setStatus('critiqueStatus', `透视拉正完成（引擎：${engine}）。蓝色=标准结构，红色=你的作品，绿色=准确重合区。`, 'ok');
  logEvent('critique_run', { engine, alignScore: report.alignScore });
}

function runDemoSkewedPaper() {
  const refCanvas = getReferenceLineartCanvas();
  const { canvas, trueCorners } = createDemoSkewedPaper(refCanvas);
  S.paperSource = canvas;
  S.paperCorners = trueCorners.map((p) => ({ ...p }));
  drawCornerEditor();
  runWarpAndOverlay();
  setStatus('critiqueStatus', '已生成「模拟斜拍纸稿」演示（故意略偏右且偏宽 10%），拖动左侧 4 个红点可实时重新拉正！', 'ok');
}

/* ==================== 4.5 模块四：世界名画大师工坊 ==================== */
function fitToCanvas(img, w = 800, h = 600) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f2e8';
  ctx.fillRect(0, 0, w, h);
  const s = Math.min(w / img.width, h / img.height);
  ctx.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
  return c;
}

function renderMasterPaletteRecipe(rgb) {
  const recipe = solveWatercolorRecipe(rgb);
  const box = $('masterRecipeBox');
  const rgbCss = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  if (recipe.isWhitePaper) {
    box.innerHTML = `<div class="callout">${recipe.tip}</div>`;
    return;
  }
  const items = recipe.ingredients
    .map(
      (ing) => `
    <div class="recipe-item">
      <span class="recipe-dot" style="background:${rgbCss(ing.rgb)}"></span>
      <span><b>${ing.name}</b></span>
      <span style="margin-left:auto;font-weight:700">${ing.pct}%</span>
    </div>`
    )
    .join('');
  box.innerHTML = `
    <div class="recipe-list">
      ${items}
      <div class="recipe-item">
        <span class="recipe-dot" style="background:#eef5fc"></span>
        <span><b>清水/调色油稀释</b></span>
        <span style="margin-left:auto;font-weight:700">${recipe.waterPct}%</span>
      </div>
    </div>
    <p class="note" style="margin-top:6px">匹配度 ${recipe.matchAccuracy}% · ${recipe.tip}</p>`;
}

function renderMasterStudio() {
  if (!S.masterSource) return;
  renderMasterLayer($('masterBoard'), S.masterSource, S.masterLayer, S.masterGuide);
  $('masterTitle').textContent = `${S.masterMeta.zhTitle || S.masterMeta.title} — ${S.masterMeta.artist}`;
  $('masterMeta').textContent = `${S.masterMeta.date || 'CC0'} · 第 ${S.masterLayer}/5 层`;
  $('masterNote').innerHTML = `<b>大师技法拆解：</b>${S.masterMeta.note}`;
  $('masterPosLabel').textContent = `第 ${S.masterLayer} / 5 层`;
  $('btnMasterPrev').disabled = S.masterLayer <= 1;
  $('btnMasterNext').disabled = S.masterLayer >= 5;

  document.querySelectorAll('#masterLayerList .step').forEach((el, i) => {
    el.classList.toggle('active', i + 1 === S.masterLayer);
    el.classList.toggle('done', i + 1 < S.masterLayer);
  });
  document.querySelectorAll('.easel-layer-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.layer) === S.masterLayer);
  });
  document.querySelectorAll('.guide-btn').forEach((b) => {
    b.classList.toggle('primary', b.dataset.guide === S.masterGuide);
  });

  // 渲染 6 色大师色盘
  const palEl = $('masterPalette');
  palEl.innerHTML = '';
  S.masterPalette.forEach((rgb) => {
    const chip = document.createElement('button');
    chip.className = 'palette-chip';
    chip.style.background = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    chip.title = `RGB(${rgb.join(',')}) 点击查看调色配方`;
    chip.onclick = () => renderMasterPaletteRecipe(rgb);
    palEl.appendChild(chip);
  });
}

function gotoMasterLayer(n) {
  S.masterLayer = Math.max(1, Math.min(5, n));
  logEvent('master_layer', { layer: S.masterLayer, artworkId: S.masterMeta?.id || 0 });
  renderMasterStudio();
}

function loadMasterpieceArtwork(meta) {
  S.masterMeta = meta;
  S.masterGuide = meta.guide || 'thirds';
  setStatus('masterStatus', `正在从芝加哥艺术博物馆 IIIF 拉取高清真迹《${meta.zhTitle || meta.title}》…`);

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    S.masterSource = fitToCanvas(img, 800, 600);
    S.masterPalette = extractMasterPalette(S.masterSource, 6);
    S.masterLayer = 1;
    renderMasterStudio();
    if (S.masterPalette.length) renderMasterPaletteRecipe(S.masterPalette[0]);
    setStatus('masterStatus', `已载入 AIC CC0 真迹《${meta.zhTitle || meta.title}》，点击右侧「下一层」体验构图→明度→色块→笔触流场→高光！`, 'ok');
    logEvent('master_load', { artworkId: meta.id, source: 'aic-iiif' });
  };
  img.onerror = () => {
    S.masterSource = createOfflineMasterpieceDemo();
    S.masterMeta = {
      id: 0,
      zhTitle: '星月夜风格漩涡示范（离线兜底）',
      title: 'Starry Swirl Demo',
      artist: 'Offline Procedural Master',
      date: 'Demo',
      guide: 'golden',
      note: '当前网络无法直连芝加哥博物馆 IIIF，已自动切换为离线星月夜示范画，可完整体验 5 层拆解与漩涡笔触方向流场。',
    };
    S.masterPalette = extractMasterPalette(S.masterSource, 6);
    S.masterLayer = 4;
    renderMasterStudio();
    if (S.masterPalette.length) renderMasterPaletteRecipe(S.masterPalette[0]);
    setStatus('masterStatus', '博物馆图源加载超时，已无缝切换为离线星月夜演示（默认展示第 4 层笔触流场）。', 'err');
  };
  img.src = getAicImageUrl(meta.image_id, 843);
}

/* ==================== 5. 事件绑定与启动 ==================== */
function init() {
  // PWA Service Worker 注册
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // 标签切换
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  // Loomis 步骤列表
  const stepList = $('stepList');
  LOOMIS_STEPS.forEach((s, i) => {
    const el = document.createElement('div');
    el.className = 'step';
    el.innerHTML = `<div class="t">${s.t}</div><div class="d">${s.d}</div>`;
    el.onclick = () => gotoStep(i + 1);
    stepList.appendChild(el);
  });

  $('btnPrev').onclick = () => gotoStep(S.step - 1);
  $('btnNext').onclick = () => gotoStep(S.step + 1);
  document.addEventListener('keydown', (e) => {
    if (S.tab === 'loomis') {
      if (e.key === 'ArrowRight') gotoStep(S.step + 1);
      if (e.key === 'ArrowLeft') gotoStep(S.step - 1);
    } else if (S.tab === 'master') {
      if (e.key === 'ArrowRight') gotoMasterLayer(S.masterLayer + 1);
      if (e.key === 'ArrowLeft') gotoMasterLayer(S.masterLayer - 1);
    }
  });

  $('btnDemo').onclick = () => {
    S.demo = true;
    S.lm = null;
    S.photo = null;
    $('demoSliders').style.display = 'block';
    S.geo = createDemoGeo(Number($('rngYaw').value), Number($('rngPitch').value), Number($('rngRoll').value));
    setStatus('loomisStatus', '演示模式：拖动下方 3D 姿态滑块，可实时验证 Loomis 球体与块面随 yaw/pitch/roll 旋转。');
    logEvent('demo_loomis');
    gotoStep(1);
  };

  ['rngYaw', 'rngPitch', 'rngRoll'].forEach((id) => {
    $(id).oninput = () => {
      $('valYaw').textContent = `${$('rngYaw').value}°`;
      $('valPitch').textContent = `${$('rngPitch').value}°`;
      $('valRoll').textContent = `${$('rngRoll').value}°`;
      if (S.demo) {
        S.geo = createDemoGeo(Number($('rngYaw').value), Number($('rngPitch').value), Number($('rngRoll').value));
        renderLoomis();
      }
    };
  });

  $('btnUpload').onclick = () => $('fileFace').click();
  $('fileFace').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const img = new Image();
    img.onload = () => {
      analyzeFaceCanvas(toSquareCanvas(img, img.width, img.height, 800));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(f);
  };

  $('btnCam').onclick = async () => {
    try {
      await ensureFaceLandmarker((m) => setStatus('loomisStatus', m));
      S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 800 } });
      const v = $('video');
      v.srcObject = S.stream;
      await v.play();
      $('btnShot').disabled = false;
      setStatus('loomisStatus', '摄像头已开启，摆好角度后点「拍照分析」。');
    } catch (e) {
      setStatus('loomisStatus', `摄像头不可用：${e.message}`, 'err');
    }
  };

  $('btnShot').onclick = () => {
    const v = $('video');
    analyzeFaceCanvas(toSquareCanvas(v, v.videoWidth, v.videoHeight, 800));
    if (S.stream) {
      S.stream.getTracks().forEach((t) => t.stop());
      S.stream = null;
      $('btnShot').disabled = true;
    }
  };

  $('chkPhoto').onchange = renderLoomis;
  $('chkCompare').onchange = () => {
    logEvent('toggle_compare', { on: $('chkCompare').checked });
    renderLoomis();
  };

  $('btnPng').onclick = () => {
    const a = document.createElement('a');
    a.download = `loomislab-step${S.step}.png`;
    a.href = $('loomisBoard').toDataURL('image/png');
    a.click();
    logEvent('export_png');
  };

  $('btnData').onclick = () => {
    const blob = new Blob([JSON.stringify(S.events, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.download = 'loomislab-events-v2.json';
    a.href = URL.createObjectURL(blob);
    a.click();
  };

  // 水彩模块绑定
  document.querySelectorAll('.wc-mode-btn').forEach((btn) => {
    btn.onclick = () => {
      S.wcMode = btn.dataset.mode;
      renderWatercolor();
    };
  });
  $('btnWcDemo').onclick = () => {
    S.wcSource = createDemoWatercolorSource();
    S.wcPickedPoint = null;
    renderWatercolor();
    pickWatercolorAt(340, 440);
  };
  $('btnWcUpload').onclick = () => $('fileWc').click();
  $('fileWc').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const img = new Image();
    img.onload = () => {
      S.wcSource = toSquareCanvas(img, img.width, img.height, 800);
      S.wcPickedPoint = null;
      renderWatercolor();
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(f);
  };
  $('wcBoard').onclick = (e) => {
    const rect = e.target.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 800;
    const y = ((e.clientY - rect.top) / rect.height) * 800;
    pickWatercolorAt(x, y);
  };

  // 纸稿纠错模块绑定（支持后置相机直拍 + 相册上传）
  const handlePaperFile = (file) => {
    if (!file) return;
    document.body.classList.remove('easel-mode');
    const img = new Image();
    img.onload = () => {
      S.paperSource = toSquareCanvas(img, img.width, img.height, 640, '#3a332c');
      const auto = detectPaperCornersCV(S.paperSource);
      S.paperCorners = auto || [
        { x: 60, y: 60 },
        { x: 580, y: 60 },
        { x: 580, y: 580 },
        { x: 60, y: 580 },
      ];
      if (S.tab !== 'critique') switchTab('critique');
      else {
        drawCornerEditor();
        runWarpAndOverlay();
      }
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };

  $('btnPaperDemo').onclick = runDemoSkewedPaper;
  $('btnPaperCamera').onclick = () => $('filePaperCam').click();
  $('btnPaperUpload').onclick = () => $('filePaper').click();
  $('filePaperCam').onchange = (e) => {
    handlePaperFile(e.target.files[0]);
    e.target.value = '';
  };
  $('filePaper').onchange = (e) => {
    handlePaperFile(e.target.files[0]);
    e.target.value = '';
  };

  $('btnShareReport').onclick = () => {
    if (!S.warpedUser || !S.lastCritiqueReport) {
      setStatus('critiqueStatus', '请先拍照或点击「模拟斜拍演示」生成批改结果，再导出战报！', 'err');
      return;
    }
    const refVisual = S.customRefCanvas && S.masterSource ? S.masterSource : getReferenceLineartCanvas();
    const title = S.customRefCanvas && S.masterMeta ? (S.masterMeta.zhTitle || S.masterMeta.title) : 'Loomis 人像结构';
    const reportCanvas = buildShareReportCanvas({
      refVisualCanvas: refVisual,
      warpedUserCanvas: S.warpedUser,
      overlayCanvas: $('critiqueBoard'),
      title,
      scores: S.lastCritiqueReport,
    });
    const a = document.createElement('a');
    a.download = `loomislab-report-${Date.now()}.png`;
    a.href = reportCanvas.toDataURL('image/png');
    a.click();
    logEvent('export_png', { kind: 'share_report', alignScore: S.lastCritiqueReport.alignScore });
    setStatus('critiqueStatus', '已生成 1080×1350（4:5 黄金比例）对比战报 PNG，可直接发小红书 / TikTok！', 'ok');
  };

  $('btnAutoCV').onclick = async () => {
    const ok = await loadOpenCV((m) => setStatus('critiqueStatus', m));
    if (ok && S.paperSource) {
      const quad = detectPaperCornersCV(S.paperSource);
      if (quad) {
        S.paperCorners = quad;
        drawCornerEditor();
        runWarpAndOverlay();
        setStatus('critiqueStatus', 'OpenCV.js 自动识别纸张四角成功并已完成透视拉正！', 'ok');
      } else {
        setStatus('critiqueStatus', 'OpenCV.js 未检测到清晰四边形纸边（请把白纸放在深色桌面上拍，或手动拖拽 4 个红点）。');
      }
    }
  };

  $('btnWarpNow').onclick = runWarpAndOverlay;
  $('rngAlpha').oninput = () => {
    $('valAlpha').textContent = `${$('rngAlpha').value}%`;
    if (S.warpedUser) {
      const refCanvas = getReferenceLineartCanvas();
      renderOverlayAndCritique($('critiqueBoard'), refCanvas, S.warpedUser, Number($('rngAlpha').value) / 100, S.flickerState);
    }
  };

  $('btnFlicker').onclick = () => {
    if (S.flickerTimer) {
      clearInterval(S.flickerTimer);
      S.flickerTimer = null;
      S.flickerState = 'both';
      $('btnFlicker').textContent = '闪烁对比：关';
      runWarpAndOverlay();
    } else {
      $('btnFlicker').textContent = '闪烁对比：开';
      let toggle = false;
      S.flickerTimer = setInterval(() => {
        toggle = !toggle;
        S.flickerState = toggle ? 'ref' : 'user';
        if (S.warpedUser) {
          const refCanvas = getReferenceLineartCanvas();
          renderOverlayAndCritique($('critiqueBoard'), refCanvas, S.warpedUser, Number($('rngAlpha').value) / 100, S.flickerState);
        }
      }, 650);
    }
  };

  // 四角拖拽交互（支持鼠标与触控）
  const editCanvas = $('paperEditBoard');
  const getCanvasPos = (ev) => {
    const rect = editCanvas.getBoundingClientRect();
    const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
    const clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
    return {
      x: Math.max(0, Math.min(640, ((clientX - rect.left) / rect.width) * 640)),
      y: Math.max(0, Math.min(640, ((clientY - rect.top) / rect.height) * 640)),
    };
  };
  const onDown = (ev) => {
    const pos = getCanvasPos(ev);
    let best = -1, minD = 32;
    S.paperCorners.forEach((p, i) => {
      const d = Math.hypot(p.x - pos.x, p.y - pos.y);
      if (d < minD) { minD = d; best = i; }
    });
    if (best !== -1) {
      S.draggingCorner = best;
      ev.preventDefault();
    }
  };
  const onMove = (ev) => {
    if (S.draggingCorner === -1) return;
    ev.preventDefault();
    S.paperCorners[S.draggingCorner] = getCanvasPos(ev);
    drawCornerEditor();
  };
  const onUp = () => {
    if (S.draggingCorner !== -1) {
      S.draggingCorner = -1;
      runWarpAndOverlay();
    }
  };

  editCanvas.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  editCanvas.addEventListener('touchstart', onDown, { passive: false });
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('touchend', onUp);

  // 世界名画大师工坊绑定
  const presetBox = $('masterPresets');
  CURATED_MASTERPIECES.forEach((m) => {
    const b = document.createElement('button');
    b.textContent = m.zhTitle;
    b.onclick = () => loadMasterpieceArtwork(m);
    presetBox.appendChild(b);
  });

  const layerList = $('masterLayerList');
  MASTER_LAYERS.forEach((l, i) => {
    const el = document.createElement('div');
    el.className = 'step';
    el.innerHTML = `<div class="t">${l.t}</div><div class="d">${l.d}</div>`;
    el.onclick = () => gotoMasterLayer(i + 1);
    layerList.appendChild(el);
  });

  document.querySelectorAll('.guide-btn').forEach((b) => {
    b.onclick = () => {
      S.masterGuide = b.dataset.guide;
      S.masterLayer = 1;
      renderMasterStudio();
    };
  });

  $('btnMasterPrev').onclick = () => gotoMasterLayer(S.masterLayer - 1);
  $('btnMasterNext').onclick = () => gotoMasterLayer(S.masterLayer + 1);

  $('btnMasterOffline').onclick = () => {
    S.masterSource = createOfflineMasterpieceDemo();
    S.masterMeta = {
      id: 0,
      zhTitle: '星月夜风格漩涡示范',
      title: 'Starry Swirl Demo',
      artist: 'Offline Procedural Master',
      date: 'Demo',
      guide: 'golden',
      note: '离线程序化示范画：重点观察第 4 层 2×2 结构张量如何精准捕捉漩涡云带的弧形运笔流场与左侧柏树的垂直笔触！',
    };
    S.masterGuide = 'golden';
    S.masterPalette = extractMasterPalette(S.masterSource, 6);
    S.masterLayer = 4;
    renderMasterStudio();
    if (S.masterPalette.length) renderMasterPaletteRecipe(S.masterPalette[0]);
    setStatus('masterStatus', '已载入离线星月夜示范（当前第 4 层：笔触走向流场）。', 'ok');
  };

  $('btnMasterSearch').onclick = async () => {
    const q = $('masterQuery').value.trim();
    if (!q) return;
    setStatus('masterStatus', `正在芝加哥艺术博物馆 CC0 馆藏中搜索「${q}」…`);
    try {
      const results = await searchAicPublicDomain(q, 6);
      const box = $('masterSearchResults');
      if (!results.length) {
        box.innerHTML = `<p class="note">未找到「${q}」对应的公版画作，试试英文大师名如 Monet / Rembrandt / Cezanne / Renoir。</p>`;
        setStatus('masterStatus', '无匹配结果。');
        return;
      }
      box.innerHTML = '';
      results.forEach((item) => {
        const btn = document.createElement('button');
        btn.className = 'search-item';
        btn.textContent = `${item.title} — ${item.artist} (${item.date})`;
        btn.onclick = () => loadMasterpieceArtwork(item);
        box.appendChild(btn);
      });
      setStatus('masterStatus', `找到 ${results.length} 幅 CC0 公版画作，点击任意一幅即可开始 5 层教学！`, 'ok');
    } catch (e) {
      setStatus('masterStatus', `搜索失败：${e.message}（可先点击「离线星月夜演示」体验全部 5 层算法）`, 'err');
    }
  };

  const prepMasterRefForCritique = () => {
    if (!S.masterSource) return;
    const refC = document.createElement('canvas');
    refC.width = 600; refC.height = 600;
    renderMasterLayer(refC, S.masterSource, 1, S.masterGuide);
    S.customRefCanvas = refC;
  };

  $('btnMasterToCritique').onclick = () => {
    prepMasterRefForCritique();
    S.paperSource = null;
    switchTab('critique');
    setStatus('critiqueStatus', `已将《${S.masterMeta.zhTitle || S.masterMeta.title}》第 1 层线稿设为纠错参考标准，点「📷 拍我的纸稿」立刻打分！`, 'ok');
  };

  // 名画工坊直接一键拍照批改 & 画架全屏专注模式
  const triggerMasterCameraCritique = () => {
    prepMasterRefForCritique();
    $('filePaperCam').click();
  };
  $('btnMasterQuickCam').onclick = triggerMasterCameraCritique;
  $('btnEaselCam').onclick = triggerMasterCameraCritique;
  $('btnMasterEasel').onclick = () => {
    document.body.classList.add('easel-mode');
    logEvent('switch_tab', { to: 'easel_mode' });
  };
  $('btnEaselExit').onclick = () => document.body.classList.remove('easel-mode');
  document.querySelectorAll('.easel-layer-btn').forEach((b) => {
    b.onclick = () => gotoMasterLayer(Number(b.dataset.layer));
  });

  // 初始化默认画面：直接进入「世界名画大师工坊」首屏
  renderLoomis();
  loadMasterpieceArtwork(CURATED_MASTERPIECES[0]);
  logEvent('page_open', { cvReady: isOpenCVReady(), landing: 'master' });
}

init();
