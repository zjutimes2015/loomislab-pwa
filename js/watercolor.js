/**
 * LoomisLab · 端侧水彩明度与物理混色引擎
 * 参考 ArtistAssistApp 核心思路：
 * 1. 3阶 / 5阶明度分层（Tonal Value Study）+ 面积占比统计
 * 2. 简化色块湿画底图（边缘平滑 + 色彩量化）
 * 3. 基于 Kubelka-Munk 理论的 12 色经典水彩颜料物理/光学混色求解器
 */

export const WATERCOLOR_PALETTE = [
  { name: '群青', en: 'Ultramarine Blue', rgb: [38, 63, 148] },
  { name: '酞菁蓝', en: 'Phthalo Blue', rgb: [16, 86, 152] },
  { name: '柠檬黄', en: 'Lemon Yellow', rgb: [244, 224, 58] },
  { name: '镉黄', en: 'Cadmium Yellow', rgb: [242, 184, 26] },
  { name: '永固玫瑰红', en: 'Permanent Rose', rgb: [204, 46, 102] },
  { name: '镉红', en: 'Cadmium Red', rgb: [206, 48, 38] },
  { name: '黄赭', en: 'Yellow Ochre', rgb: [198, 145, 56] },
  { name: '熟赭', en: 'Burnt Sienna', rgb: [148, 68, 36] },
  { name: '熟褐', en: 'Burnt Umber', rgb: [82, 54, 38] },
  { name: '树绿', en: 'Sap Green', rgb: [78, 120, 52] },
  { name: '佩恩灰', en: "Payne's Grey", rgb: [54, 66, 82] },
  { name: '象牙黑', en: 'Ivory Black', rgb: [34, 34, 36] },
];

const PAPER_RGB = [248, 245, 238];

/** Kubelka-Munk 反射率转 K/S */
function rgbToKS(rgb) {
  return rgb.map((c) => {
    const r = Math.max(0.015, Math.min(0.985, c / 255));
    return ((1 - r) * (1 - r)) / (2 * r);
  });
}

/** K/S 还原为反射率 RGB */
function ksToRgb(ks) {
  return ks.map((v) => {
    const r = 1 + v - Math.sqrt(v * v + 2 * v);
    return Math.round(Math.max(0, Math.min(255, r * 255)));
  });
}

const PALETTE_KS = WATERCOLOR_PALETTE.map((p) => ({
  ...p,
  ks: rgbToKS(p.rgb),
}));

/**
 * 模拟水彩混合：颜料 A (ratio) + 颜料 B (1-ratio) + 兑水稀释度 water (0~0.92，透出白纸)
 */
function mixWatercolor(p1, p2, ratio, water) {
  const ks = [0, 1, 2].map((i) => p1.ks[i] * ratio + p2.ks[i] * (1 - ratio));
  const pure = ksToRgb(ks);
  // 透明水彩稀释：光学叠加白纸反射
  return [0, 1, 2].map((i) => Math.round(pure[i] * (1 - water) + PAPER_RGB[i] * water));
}

/** 感知加权色差（Redmean 公式，比纯欧氏 RGB 更贴近人眼） */
function colorDistance(c1, c2) {
  const rMean = (c1[0] + c2[0]) / 2;
  const dr = c1[0] - c2[0];
  const dg = c1[1] - c2[1];
  const db = c1[2] - c2[2];
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db
  );
}

/**
 * 为任意目标 RGB 求解最佳 1–2 色水彩调色配方 + 兑水比例
 */
export function solveWatercolorRecipe(targetRgb) {
  let best = {
    dist: Infinity,
    p1: PALETTE_KS[0],
    p2: null,
    ratio: 1,
    water: 0,
    predicted: [255, 255, 255],
  };

  // 若非常接近纸白，直接建议留白
  if (colorDistance(targetRgb, PAPER_RGB) < 28) {
    return {
      isWhitePaper: true,
      targetRgb,
      predicted: PAPER_RGB,
      waterPct: 100,
      ingredients: [],
      tip: '该区域接近高光留白，水彩建议直接留出纸白或用留白液保护，不要上色。',
    };
  }

  // 1. 单色 + 兑水搜索
  for (let i = 0; i < PALETTE_KS.length; i++) {
    const p1 = PALETTE_KS[i];
    for (let w = 0; w <= 0.9; w += 0.06) {
      const pred = mixWatercolor(p1, p1, 1, w);
      const d = colorDistance(targetRgb, pred);
      if (d < best.dist) {
        best = { dist: d, p1, p2: null, ratio: 1, water: w, predicted: pred };
      }
    }
  }

  // 2. 双色配比 + 兑水搜索
  for (let i = 0; i < PALETTE_KS.length; i++) {
    for (let j = i + 1; j < PALETTE_KS.length; j++) {
      const p1 = PALETTE_KS[i];
      const p2 = PALETTE_KS[j];
      for (let r = 0.2; r <= 0.8; r += 0.15) {
        for (let w = 0; w <= 0.88; w += 0.08) {
          const pred = mixWatercolor(p1, p2, r, w);
          // 轻微惩罚双色复杂度，确保单色足够准时优先推单色
          const d = colorDistance(targetRgb, pred) + 4;
          if (d < best.dist) {
            best = { dist: d, p1, p2, ratio: r, water: w, predicted: pred };
          }
        }
      }
    }
  }

  const ingredients = best.p2
    ? [
        { name: best.p1.name, en: best.p1.en, rgb: best.p1.rgb, pct: Math.round(best.ratio * 100) },
        { name: best.p2.name, en: best.p2.en, rgb: best.p2.rgb, pct: Math.round((1 - best.ratio) * 100) },
      ].sort((a, b) => b.pct - a.pct)
    : [{ name: best.p1.name, en: best.p1.en, rgb: best.p1.rgb, pct: 100 }];

  const waterPct = Math.round(best.water * 100);
  let tip = '';
  if (waterPct >= 60) {
    tip = '极浅透明色：适合第 1 遍湿画铺底（大量清水稀释，趁湿自然晕染）。';
  } else if (waterPct >= 28) {
    tip = '中间明度色：等底色半干或全干后，用中等含水量进行第 2 遍罩染塑造体积。';
  } else {
    tip = '高浓度重色：少水多颜料（奶油状质感），留到最后一步点画暗部与细节。';
  }

  return {
    isWhitePaper: false,
    targetRgb,
    predicted: best.predicted,
    waterPct,
    ingredients,
    matchAccuracy: Math.max(60, Math.min(99, Math.round(100 - best.dist / 4.5))),
    tip,
  };
}

/**
 * 渲染水彩分析画布：支持 original / value3 / value5 / wash
 * 返回明度面积分布统计
 */
export function renderWatercolorView(targetCanvas, sourceCanvas, mode = 'value3') {
  const w = targetCanvas.width;
  const h = targetCanvas.height;
  const ctx = targetCanvas.getContext('2d');

  // 先轻微柔化，合并杂碎纹理以形成绘画大块面
  ctx.save();
  ctx.filter = mode === 'original' ? 'none' : mode === 'wash' ? 'blur(3.5px)' : 'blur(2px)';
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  ctx.restore();

  if (mode === 'original') {
    return null;
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const total = w * h;

  if (mode === 'value3' || mode === 'value5') {
    const bins =
      mode === 'value3'
        ? [
            { label: '暗部 (Shadow)', max: 95, out: 48, count: 0 },
            { label: '灰面 (Mid-tone)', max: 185, out: 150, count: 0 },
            { label: '亮面/留白 (Light)', max: 256, out: 242, count: 0 },
          ]
        : [
            { label: '重暗部 (V1)', max: 60, out: 36, count: 0 },
            { label: '暗面 (V2)', max: 112, out: 92, count: 0 },
            { label: '中灰 (V3)', max: 162, out: 148, count: 0 },
            { label: '亮灰 (V4)', max: 212, out: 202, count: 0 },
            { label: '高光留白 (V5)', max: 256, out: 245, count: 0 },
          ];

    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let chosen = bins[bins.length - 1];
      for (const b of bins) {
        if (lum < b.max) {
          chosen = b;
          break;
        }
      }
      chosen.count++;
      // 温润暖灰调，更接近素描/水彩纸视觉
      d[i] = chosen.out;
      d[i + 1] = Math.max(0, chosen.out - 2);
      d[i + 2] = Math.max(0, chosen.out - 6);
    }
    ctx.putImageData(imgData, 0, 0);
    return bins.map((b) => ({
      label: b.label,
      gray: b.out,
      pct: Math.round((b.count / total) * 100),
    }));
  }

  if (mode === 'wash') {
    // 湿画简化色块：6 级色彩量化 + 轻度水彩提亮
    const step = 42;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(250, Math.round(d[i] / step) * step + 10);
      d[i + 1] = Math.min(248, Math.round(d[i + 1] / step) * step + 10);
      d[i + 2] = Math.min(244, Math.round(d[i + 2] / step) * step + 10);
    }
    ctx.putImageData(imgData, 0, 0);
    return null;
  }

  return null;
}

/** 生成内置演示静物/水果水彩图（让用户不传图也能立刻体验明度与调色） */
export function createDemoWatercolorSource() {
  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 800;
  const ctx = c.getContext('2d');

  // 暖色纸底与柔和背景渐变
  const bg = ctx.createLinearGradient(0, 0, 800, 800);
  bg.addColorStop(0, '#eef3f7');
  bg.addColorStop(0.65, '#f4ecdc');
  bg.addColorStop(1, '#dfd2be');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 800, 800);

  // 桌面阴影
  ctx.fillStyle = 'rgba(72, 62, 56, 0.25)';
  ctx.beginPath();
  ctx.ellipse(445, 585, 225, 52, 0.04, 0, Math.PI * 2);
  ctx.fill();

  // 左侧红梨/苹果
  const apple = ctx.createRadialGradient(310, 380, 28, 355, 445, 165);
  apple.addColorStop(0, '#fce4a6');
  apple.addColorStop(0.35, '#de5d3c');
  apple.addColorStop(0.78, '#9d2b2e');
  apple.addColorStop(1, '#4b1c24');
  ctx.fillStyle = apple;
  ctx.beginPath();
  ctx.arc(355, 445, 150, 0, Math.PI * 2);
  ctx.fill();

  // 右侧青蓝陶瓶
  const vase = ctx.createLinearGradient(440, 220, 620, 560);
  vase.addColorStop(0, '#c6deec');
  vase.addColorStop(0.42, '#4d7da6');
  vase.addColorStop(0.85, '#26436b');
  vase.addColorStop(1, '#192942');
  ctx.fillStyle = vase;
  ctx.beginPath();
  ctx.moveTo(495, 225);
  ctx.quadraticCurveTo(595, 225, 590, 290);
  ctx.quadraticCurveTo(645, 420, 585, 565);
  ctx.lineTo(465, 565);
  ctx.quadraticCurveTo(420, 420, 475, 290);
  ctx.closePath();
  ctx.fill();

  // 绿叶
  ctx.fillStyle = '#5c8a48';
  ctx.beginPath();
  ctx.ellipse(395, 270, 58, 22, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // 高光点
  ctx.fillStyle = 'rgba(255,253,246,0.85)';
  ctx.beginPath();
  ctx.ellipse(300, 380, 24, 14, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(505, 345, 14, 48, -0.1, 0, Math.PI * 2);
  ctx.fill();

  return c;
}
