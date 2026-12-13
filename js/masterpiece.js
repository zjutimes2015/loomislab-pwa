/**
 * LoomisLab · 世界名画大师工坊引擎（把名师请回家）
 * 数据源：芝加哥艺术博物馆（Art Institute of Chicago）CC0 公版开放 API（免 Key、支持 IIIF CORS）
 * 核心 5 层古典教学法（100% 端侧计算，$0 API 成本）：
 * 1. 构图与线稿（Sobel 轮廓 + 三分法/黄金比例/巴洛克对角线 + 视觉焦点）
 * 2. 单色底稿与黑白灰（Raw Umber Imprimatura 熟褐单色明度层）
 * 3. 大色块铺底（简化色块 + 自动提取 6 色大师色盘）
 * 4. 笔触走向流场（2×2 Structure Tensor 结构张量切线方向场）
 * 5. 罩染与高光点睛（全彩原画 + 极值高光/暗部锚点）
 */

export const CURATED_MASTERPIECES = [
  {
    id: 16568,
    zhTitle: '睡莲',
    title: 'Water Lilies',
    artist: 'Claude Monet · 莫奈',
    date: '1906',
    medium: 'Oil on canvas',
    image_id: '3c27b499-af56-f0d5-93b5-a7f2f1ad5813',
    guide: 'thirds',
    note: '莫奈用水平短笔触表现水面反光，用垂直轻扫暗示倒影；学习重点在于「大色块冷暖过渡」与水平笔触节奏。',
  },
  {
    id: 28560,
    zhTitle: '阿尔勒的卧室',
    title: 'The Bedroom',
    artist: 'Vincent van Gogh · 梵高',
    date: '1889',
    medium: 'Oil on canvas',
    image_id: '6644829f-f292-c5c4-a73c-0356a6fdbf0d',
    guide: 'diagonals',
    note: '梵高刻意压平阴影、强化互补色（黄床 vs 蓝墙）与粗犷平涂轮廓；观察第 4 层沿透视线奔跑的地板与床框笔触。',
  },
  {
    id: 24645,
    zhTitle: '神奈川冲浪里',
    title: 'Under the Wave off Kanagawa',
    artist: 'Katsushika Hokusai · 葛饰北斋',
    date: '1830/33',
    medium: 'Color woodblock print',
    image_id: 'b3974542-b9b4-7568-fc4b-966738f61d78',
    guide: 'golden',
    note: '教科书级黄金螺旋构图！巨浪弧线把视线强力卷向远处的富士山；观察第 4 层极强一致性的弧形流场。',
  },
  {
    id: 27992,
    zhTitle: '大碗岛的星期天下午',
    title: 'A Sunday on La Grande Jatte',
    artist: 'Georges Seurat · 修拉',
    date: '1884–86',
    medium: 'Oil on canvas',
    image_id: '2d484387-2509-5e8e-2c43-22f9981972eb',
    guide: 'thirds',
    note: '点彩派光影教科书：先看第 2 层草地斜向大投影形成的清晰黑白灰切割，再看第 3 层冷暖互补色块。',
  },
];

export const MASTER_LAYERS = [
  { t: '第 1 层 · 构图与线稿', d: '提取轮廓线稿 + 叠加古典构图辅助线（三分/黄金/对角线）与视觉焦点，先定大骨架。' },
  { t: '第 2 层 · 熟褐单色明度 (Imprimatura)', d: '模仿古典大师用熟褐单色铺出 3 阶黑白灰，剥离色彩干扰，锁死光影结构。' },
  { t: '第 3 层 · 大色块铺色 (Block-in)', d: '抹平琐碎细节，看清大块色温冷暖关系；点击下方大师色盘即可获取真实调色配方。' },
  { t: '第 4 层 · 笔触走向流场 (Brushwork)', d: '用 2×2 结构张量算出画面真实运笔切线方向，箭头越亮代表笔触方向性越强。' },
  { t: '第 5 层 · 罩染与高光点睛 (Glazing)', d: '对照原画标出最亮高光（红圈）与最暗压暗点（蓝圈），完成最后提亮与细节。' },
];

export function getAicImageUrl(imageId, width = 843) {
  return `https://www.artic.edu/iiif/2/${imageId}/full/${width},/0/default.jpg`;
}

/**
 * 在线搜索芝加哥艺术博物馆 CC0 公版画作（免 Key）
 */
export async function searchAicPublicDomain(query, limit = 6) {
  const url =
    `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(query)}` +
    `&query[term][is_public_domain]=true&fields=id,title,artist_title,date_display,medium_display,image_id&limit=${limit}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`AIC API HTTP ${resp.status}`);
  const json = await resp.json();
  return (json.data || [])
    .filter((item) => !!item.image_id)
    .map((item) => ({
      id: item.id,
      zhTitle: item.title,
      title: item.title,
      artist: item.artist_title || 'Unknown Master',
      date: item.date_display || '',
      medium: item.medium_display || 'Painting',
      image_id: item.image_id,
      guide: 'thirds',
      note: '来自芝加哥艺术博物馆 CC0 开放馆藏。建议按 1→5 层顺序先练构图与明度，再跟画笔触流向。',
    }));
}

/**
 * 提取画面代表性的 6 色大师色盘（端侧网格采样 + 饱和度/频率加权聚类）
 */
export function extractMasterPalette(sourceCanvas, count = 6) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const data = sourceCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const buckets = new Map();

  for (let y = 0; y < h; y += 6) {
    for (let x = 0; x < w; x += 6) {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      // 32 级粗量化聚合
      const qr = Math.round(r / 32) * 32;
      const qg = Math.round(g / 32) * 32;
      const qb = Math.round(b / 32) * 32;
      const key = `${qr},${qg},${qb}`;
      const cur = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
      cur.r += r; cur.g += g; cur.b += b; cur.n++;
      buckets.set(key, cur);
    }
  }

  const sorted = [...buckets.values()]
    .map((b) => ({ rgb: [Math.round(b.r / b.n), Math.round(b.g / b.n), Math.round(b.b / b.n)], n: b.n }))
    .sort((a, b) => b.n - a.n);

  const picked = [];
  for (const cand of sorted) {
    const tooClose = picked.some(
      (p) => Math.hypot(p[0] - cand.rgb[0], p[1] - cand.rgb[1], p[2] - cand.rgb[2]) < 52
    );
    if (!tooClose) {
      picked.push(cand.rgb);
      if (picked.length >= count) break;
    }
  }
  return picked;
}

/**
 * 2×2 结构张量（Structure Tensor）计算笔触方向流场
 * 返回网格单元 [{ cx, cy, angle, coherence }]
 */
export function computeBrushworkFlow(sourceCanvas, cellSize = 26) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const data = sourceCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  const cells = [];
  for (let cy = Math.floor(cellSize / 2); cy < h - cellSize / 2; cy += cellSize) {
    for (let cx = Math.floor(cellSize / 2); cx < w - cellSize / 2; cx += cellSize) {
      let jxx = 0, jyy = 0, jxy = 0;
      const r = Math.floor(cellSize / 2);
      for (let dy = -r + 1; dy < r - 1; dy += 2) {
        const y = cy + dy;
        for (let dx = -r + 1; dx < r - 1; dx += 2) {
          const x = cx + dx;
          // Sobel 梯度近似
          const gx =
            -gray[(y - 1) * w + (x - 1)] + gray[(y - 1) * w + (x + 1)] -
            2 * gray[y * w + (x - 1)] + 2 * gray[y * w + (x + 1)] -
            gray[(y + 1) * w + (x - 1)] + gray[(y + 1) * w + (x + 1)];
          const gy =
            -gray[(y - 1) * w + (x - 1)] - 2 * gray[(y - 1) * w + x] - gray[(y - 1) * w + (x + 1)] +
            gray[(y + 1) * w + (x - 1)] + 2 * gray[(y + 1) * w + x] + gray[(y + 1) * w + (x + 1)];
          jxx += gx * gx;
          jyy += gy * gy;
          jxy += gx * gy;
        }
      }
      const trace = jxx + jyy;
      if (trace < 1e-3) continue;
      const diff = jxx - jyy;
      const disc = Math.hypot(diff, 2 * jxy);
      const lambda1 = (trace + disc) / 2;
      const lambda2 = (trace - disc) / 2;
      const coherence = (lambda1 - lambda2) / (lambda1 + lambda2 + 1e-5);
      // 笔触走向 = 梯度主方向的正交切线方向
      const gradAngle = 0.5 * Math.atan2(2 * jxy, diff);
      const tangentAngle = gradAngle + Math.PI / 2;
      cells.push({ cx, cy, angle: tangentAngle, coherence, energy: Math.sqrt(trace) });
    }
  }
  return cells;
}

function drawCompositionGuide(ctx, w, h, guide) {
  ctx.save();
  ctx.strokeStyle = 'rgba(192, 86, 59, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([7, 5]);

  if (guide === 'thirds') {
    for (const f of [1 / 3, 2 / 3]) {
      ctx.beginPath(); ctx.moveTo(w * f, 0); ctx.lineTo(w * f, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, h * f); ctx.lineTo(w, h * f); ctx.stroke();
    }
    // 四个三分视觉兴趣点
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(192, 86, 59, 0.85)';
    for (const fx of [1 / 3, 2 / 3]) {
      for (const fy of [1 / 3, 2 / 3]) {
        ctx.beginPath(); ctx.arc(w * fx, h * fy, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (guide === 'diagonals') {
    // 巴洛克对角线与对称三角
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w, 0); ctx.lineTo(0, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(0, h); ctx.lineTo(w, h); ctx.closePath(); ctx.stroke();
  } else if (guide === 'golden') {
    const phi = 0.618;
    for (const f of [1 - phi, phi]) {
      ctx.beginPath(); ctx.moveTo(w * f, 0); ctx.lineTo(w * f, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, h * f); ctx.lineTo(w, h * f); ctx.stroke();
    }
    // 近似黄金螺旋引导弧
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(192, 86, 59, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(w * 0.618, h * 0.618, w * 0.382, Math.PI, Math.PI * 1.5);
    ctx.arc(w * 0.618, h * 0.382, w * 0.236, Math.PI * 1.5, Math.PI * 2);
    ctx.arc(w * 0.528, h * 0.382, w * 0.146, 0, Math.PI * 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 渲染指定古典层级（1~5）到目标 Canvas
 */
export function renderMasterLayer(targetCanvas, sourceCanvas, layerIndex = 1, guide = 'thirds') {
  const w = targetCanvas.width;
  const h = targetCanvas.height;
  const ctx = targetCanvas.getContext('2d');

  // 将原图等比绘制到工作缓冲
  const buf = document.createElement('canvas');
  buf.width = w; buf.height = h;
  const bctx = buf.getContext('2d');
  bctx.fillStyle = '#f6f2e8';
  bctx.fillRect(0, 0, w, h);
  bctx.drawImage(sourceCanvas, 0, 0, w, h);

  if (layerIndex === 1) {
    // Layer 1: Sobel 结构轮廓线稿 + 构图辅助线 + 视觉焦点
    const src = bctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      gray[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
    }
    const out = ctx.createImageData(w, h);
    const od = out.data;
    let focusX = 0, focusY = 0, focusW = 0;

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const gx =
          -gray[(y - 1) * w + (x - 1)] + gray[(y - 1) * w + (x + 1)] -
          2 * gray[y * w + (x - 1)] + 2 * gray[y * w + (x + 1)] -
          gray[(y + 1) * w + (x - 1)] + gray[(y + 1) * w + (x + 1)];
        const gy =
          -gray[(y - 1) * w + (x - 1)] - 2 * gray[(y - 1) * w + x] - gray[(y - 1) * w + (x + 1)] +
          gray[(y + 1) * w + (x - 1)] + 2 * gray[(y + 1) * w + x] + gray[(y + 1) * w + (x + 1)];
        const mag = Math.min(255, Math.hypot(gx, gy) * 0.72);
        const ink = mag > 36 ? Math.max(35, 246 - mag) : 246;
        const idx = (y * w + x) * 4;
        od[idx] = ink;
        od[idx + 1] = Math.max(30, ink - 3);
        od[idx + 2] = Math.max(26, ink - 9);
        od[idx + 3] = 255;

        if (mag > 95) {
          focusX += x * mag;
          focusY += y * mag;
          focusW += mag;
        }
      }
    }
    ctx.putImageData(out, 0, 0);
    drawCompositionGuide(ctx, w, h, guide);

    if (focusW > 0) {
      const fx = focusX / focusW, fy = focusY / focusW;
      ctx.save();
      ctx.strokeStyle = '#1f4e8c';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(fx, fy, 16, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#1f4e8c';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('视觉重心', fx + 20, fy + 4);
      ctx.restore();
    }
    return;
  }

  if (layerIndex === 2) {
    // Layer 2: 古典熟褐单色明度底稿 (Raw Umber Imprimatura + 3 阶明度)
    bctx.save();
    bctx.filter = 'blur(2.2px)';
    bctx.drawImage(sourceCanvas, 0, 0, w, h);
    bctx.restore();
    const img = bctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // 映射到古典熟褐三阶色温
      if (lum < 92) {
        d[i] = 68; d[i + 1] = 48; d[i + 2] = 36;
      } else if (lum < 175) {
        d[i] = 152; d[i + 1] = 122; d[i + 2] = 96;
      } else {
        d[i] = 236; d[i + 1] = 224; d[i + 2] = 204;
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  if (layerIndex === 3) {
    // Layer 3: 大色块铺底 (Block-in)
    bctx.save();
    bctx.filter = 'blur(4.5px)';
    bctx.drawImage(sourceCanvas, 0, 0, w, h);
    bctx.restore();
    const img = bctx.getImageData(0, 0, w, h);
    const d = img.data;
    const step = 44;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(252, Math.round(d[i] / step) * step + 8);
      d[i + 1] = Math.min(250, Math.round(d[i + 1] / step) * step + 8);
      d[i + 2] = Math.min(246, Math.round(d[i + 2] / step) * step + 8);
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  if (layerIndex === 4) {
    // Layer 4: 笔触走向流场（Structure Tensor）
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.drawImage(buf, 0, 0);
    ctx.restore();

    const cells = computeBrushworkFlow(buf, 26);
    ctx.save();
    for (const c of cells) {
      if (c.coherence < 0.22 || c.energy < 220) continue;
      const len = 8 + c.coherence * 13;
      const dx = Math.cos(c.angle) * (len / 2);
      const dy = Math.sin(c.angle) * (len / 2);
      const x1 = c.cx - dx, y1 = c.cy - dy;
      const x2 = c.cx + dx, y2 = c.cy + dy;

      const alpha = Math.min(0.95, 0.35 + c.coherence * 0.65);
      ctx.strokeStyle = c.coherence > 0.65 ? `rgba(192, 66, 42, ${alpha})` : `rgba(34, 78, 146, ${alpha})`;
      ctx.lineWidth = c.coherence > 0.65 ? 2.2 : 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // 小箭头指示运笔方向
      const ah = 4.5;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ah * Math.cos(c.angle - 0.5), y2 - ah * Math.sin(c.angle - 0.5));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ah * Math.cos(c.angle + 0.5), y2 - ah * Math.sin(c.angle + 0.5));
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Layer 5: 完整原画 + 高光/暗部极值锚点
  ctx.drawImage(buf, 0, 0);
  const d = bctx.getImageData(0, 0, w, h).data;
  let maxLum = -1, minLum = 256;
  let hiPt = { x: w / 2, y: h / 2 }, loPt = { x: w / 2, y: h / 2 };

  for (let y = 24; y < h - 24; y += 8) {
    for (let x = 24; x < w - 24; x += 8) {
      const i = (y * w + x) * 4;
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (lum > maxLum) { maxLum = lum; hiPt = { x, y }; }
      if (lum < minLum) { minLum = lum; loPt = { x, y }; }
    }
  }
  ctx.save();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#e04832';
  ctx.beginPath(); ctx.arc(hiPt.x, hiPt.y, 16, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#e04832';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('最亮高光(最后厚涂)', Math.min(w - 130, hiPt.x + 20), hiPt.y + 4);

  ctx.strokeStyle = '#1f5cc4';
  ctx.beginPath(); ctx.arc(loPt.x, loPt.y, 16, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#1f5cc4';
  ctx.fillText('最暗重色(压暗锚点)', Math.min(w - 130, loPt.x + 20), loPt.y + 4);
  ctx.restore();
}

/**
 * 离线兜底：生成一幅「梵高星月夜风格」程序化示范画（断网也能体验 5 层与漩涡笔触流场）
 */
export function createOfflineMasterpieceDemo() {
  const c = document.createElement('canvas');
  c.width = 800; c.height = 600;
  const ctx = c.getContext('2d');

  // 深蓝夜空渐变
  const sky = ctx.createLinearGradient(0, 0, 0, 440);
  sky.addColorStop(0, '#162854');
  sky.addColorStop(0.65, '#294c8a');
  sky.addColorStop(1, '#5882b8');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 800, 600);

  // 漩涡笔触云带
  ctx.lineCap = 'round';
  for (let k = 0; k < 28; k++) {
    ctx.strokeStyle = k % 2 === 0 ? 'rgba(130, 178, 224, 0.72)' : 'rgba(244, 212, 112, 0.55)';
    ctx.lineWidth = 6 + (k % 4) * 2;
    ctx.beginPath();
    const y0 = 155 + (k - 14) * 6;
    ctx.moveTo(40, y0 + 20);
    ctx.bezierCurveTo(220, y0 - 75, 430, y0 + 95, 680, y0 - 30);
    ctx.stroke();
  }

  // 右上弯月光晕
  const moon = ctx.createRadialGradient(665, 118, 12, 665, 118, 95);
  moon.addColorStop(0, '#fff4b8');
  moon.addColorStop(0.35, '#f2bd41');
  moon.addColorStop(1, 'rgba(242,189,65,0)');
  ctx.fillStyle = moon;
  ctx.beginPath(); ctx.arc(665, 118, 95, 0, Math.PI * 2); ctx.fill();

  // 远山与村庄剪影
  ctx.fillStyle = '#1b2c4c';
  ctx.beginPath();
  ctx.moveTo(0, 430);
  ctx.quadraticCurveTo(240, 355, 520, 415);
  ctx.quadraticCurveTo(680, 360, 800, 400);
  ctx.lineTo(800, 600); ctx.lineTo(0, 600); ctx.closePath();
  ctx.fill();

  // 左侧经典深色柏树（强垂直/火焰笔触）
  ctx.fillStyle = '#18241d';
  ctx.beginPath();
  ctx.moveTo(130, 600);
  ctx.quadraticCurveTo(105, 340, 175, 120);
  ctx.quadraticCurveTo(225, 310, 210, 600);
  ctx.closePath();
  ctx.fill();

  return c;
}
