/**
 * LoomisLab · OpenCV.js 纸稿透视矫正 + 红蓝叠图纠错引擎
 * 核心防幻觉架构：
 * 1. 支持按需加载 OpenCV.js 自动识别纸张四角（Canny + findContours + approxPolyDP）；
 * 2. 同时内置纯 JS 8-DOF DLT Homography 透视变换矩阵作为零延迟/离线兜底，确保永远可用；
 * 3. 输出「参考结构(蓝) vs 矫正后用户作品(红)」叠图对比 + 确定性比例/偏移/明度评分与 3 条具体建议。
 */

let cvLoading = null;

export function isOpenCVReady() {
  return typeof window !== 'undefined' && !!window.cv && typeof window.cv.Mat === 'function';
}

export function loadOpenCV(onStatus) {
  if (isOpenCVReady()) return Promise.resolve(true);
  if (cvLoading) return cvLoading;

  cvLoading = new Promise((resolve) => {
    onStatus?.('正在加载 OpenCV.js（约 8MB，用于自动识别纸张边缘；不加载也可用纯 JS 透视矫正）…');
    const script = document.createElement('script');
    script.src = 'https://docs.opencv.org/4.10.0/opencv.js';
    script.async = true;

    const timeout = setTimeout(() => {
      onStatus?.('OpenCV.js 加载超时，已自动切换为端侧纯 JS Homography 引擎（功能不受影响）。');
      resolve(false);
    }, 15000);

    script.onload = () => {
      const checkReady = () => {
        if (isOpenCVReady()) {
          clearTimeout(timeout);
          onStatus?.('OpenCV.js 加载成功！可一键自动识别纸张四角。');
          resolve(true);
        } else {
          setTimeout(checkReady, 120);
        }
      };
      if (window.cv && 'onRuntimeInitialized' in window.cv) {
        window.cv.onRuntimeInitialized = () => {
          clearTimeout(timeout);
          onStatus?.('OpenCV.js WASM 就绪！可一键自动识别纸张四角。');
          resolve(true);
        };
      } else {
        checkReady();
      }
    };

    script.onerror = () => {
      clearTimeout(timeout);
      onStatus?.('无法访问 OpenCV CDN，已自动启用纯 JS DLT Homography 透视引擎。');
      resolve(false);
    };

    document.head.appendChild(script);
  });

  return cvLoading;
}

/**
 * 将四个无序顶点按 [左上, 右上, 右下, 左下] 顺时针排序
 */
export function orderCorners(pts) {
  const sortedBySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = sortedBySum[0];
  const br = sortedBySum[3];
  const rest = [sortedBySum[1], sortedBySum[2]].sort((a, b) => a.y - a.x - (b.y - b.x));
  const tr = rest[0];
  const bl = rest[1];
  return [tl, tr, br, bl];
}

/**
 * 使用 OpenCV.js 自动检测画面中最大四边形（素描纸张边缘）
 */
export function detectPaperCornersCV(sourceCanvas) {
  if (!isOpenCVReady()) return null;
  const cv = window.cv;
  const src = cv.imread(sourceCanvas);
  const gray = new cv.Mat();
  const blurred = new cv.Mat();
  const edged = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();

  let bestQuad = null;
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    cv.Canny(blurred, edged, 45, 140);
    cv.findContours(edged, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    const minArea = sourceCanvas.width * sourceCanvas.height * 0.15;
    let maxArea = 0;

    for (let i = 0; i < contours.size(); i++) {
      const cnt = contours.get(i);
      const area = cv.contourArea(cnt);
      if (area < minArea) {
        cnt.delete();
        continue;
      }
      const peri = cv.arcLength(cnt, true);
      const approx = new cv.Mat();
      cv.approxPolyDP(cnt, approx, 0.02 * peri, true);
      if (approx.rows === 4 && area > maxArea) {
        maxArea = area;
        const pts = [];
        for (let r = 0; r < 4; r++) {
          pts.push({ x: approx.intPtr(r, 0)[0], y: approx.intPtr(r, 0)[1] });
        }
        bestQuad = orderCorners(pts);
      }
      approx.delete();
      cnt.delete();
    }
  } finally {
    src.delete();
    gray.delete();
    blurred.delete();
    edged.delete();
    contours.delete();
    hierarchy.delete();
  }
  return bestQuad;
}

/**
 * 纯 JS 高斯消元求解 8×8 线性方程组，计算目标→源图的逆 Homography 矩阵 H
 */
export function computeHomography(dstPts, srcPts) {
  const A = [];
  const B = [];
  for (let i = 0; i < 4; i++) {
    const x = dstPts[i].x, y = dstPts[i].y;
    const u = srcPts[i].x, v = srcPts[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }

  // 带部分主元的高斯消元
  const n = 8;
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(A[r][i]) > Math.abs(A[maxRow][i])) maxRow = r;
    }
    [A[i], A[maxRow]] = [A[maxRow], A[i]];
    [B[i], B[maxRow]] = [B[maxRow], B[i]];

    const pivot = A[i][i] || 1e-10;
    for (let c = i; c < n; c++) A[i][c] /= pivot;
    B[i] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = A[r][i];
      for (let c = i; c < n; c++) A[r][c] -= factor * A[i][c];
      B[r] -= factor * B[i];
    }
  }

  return [B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[7], 1];
}

/**
 * 将纸稿按 4 个角点透视拉正到 outSize × outSize 画布
 * 优先使用 OpenCV.js warpPerspective，否则无缝走纯 JS DLT Homography 双线性采样
 */
export function warpPaperToSquare(sourceCanvas, corners, outSize = 600) {
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const ordered = orderCorners(corners);

  if (isOpenCVReady()) {
    const cv = window.cv;
    const src = cv.imread(sourceCanvas);
    const dst = new cv.Mat();
    const srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      ordered[0].x, ordered[0].y,
      ordered[1].x, ordered[1].y,
      ordered[2].x, ordered[2].y,
      ordered[3].x, ordered[3].y,
    ]);
    const dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      outSize, 0,
      outSize, outSize,
      0, outSize,
    ]);
    const M = cv.getPerspectiveTransform(srcTri, dstTri);
    cv.warpPerspective(src, dst, M, new cv.Size(outSize, outSize), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(248, 244, 236, 255));
    cv.imshow(out, dst);
    src.delete();
    dst.delete();
    srcTri.delete();
    dstTri.delete();
    M.delete();
    return { canvas: out, engine: 'OpenCV.js WASM' };
  }

  // 纯 JS DLT Homography 兜底
  const sCtx = sourceCanvas.getContext('2d');
  const sData = sCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const sd = sData.data;
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;

  const dCtx = out.getContext('2d');
  const dImg = dCtx.createImageData(outSize, outSize);
  const dd = dImg.data;

  const dstCorners = [
    { x: 0, y: 0 },
    { x: outSize, y: 0 },
    { x: outSize, y: outSize },
    { x: 0, y: outSize },
  ];
  const H = computeHomography(dstCorners, ordered);

  for (let y = 0; y < outSize; y++) {
    for (let x = 0; x < outSize; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const u = (H[0] * x + H[1] * y + H[2]) / denom;
      const v = (H[3] * x + H[4] * y + H[5]) / denom;
      const idx = (y * outSize + x) * 4;

      if (u >= 0 && u < sw - 1 && v >= 0 && v < sh - 1) {
        const x0 = Math.floor(u), y0 = Math.floor(v);
        const fx = u - x0, fy = v - y0;
        const i00 = (y0 * sw + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sw * 4;
        const i11 = i01 + 4;
        for (let c = 0; c < 3; c++) {
          const top = sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx;
          const bot = sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx;
          dd[idx + c] = Math.round(top * (1 - fy) + bot * fy);
        }
        dd[idx + 3] = 255;
      } else {
        dd[idx] = 248;
        dd[idx + 1] = 244;
        dd[idx + 2] = 236;
        dd[idx + 3] = 255;
      }
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  return { canvas: out, engine: 'Pure-JS DLT Homography' };
}

/**
 * 提取二值化铅笔线条掩码（自适应局部对比度阈值）并计算质心/边界
 */
function extractInkMask(canvas, isReference = false) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  const d = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);

  let count = 0, sumX = 0, sumY = 0;
  let minX = w, maxX = 0, minY = h, maxY = 0;
  let lumMin = 255, lumMax = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = d[i + 3];
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (a > 40) {
        if (lum < lumMin) lumMin = lum;
        if (lum > lumMax) lumMax = lum;
      }
      const isInk = isReference ? a > 80 && lum < 210 : a > 80 && lum < 178;
      if (isInk) {
        mask[y * w + x] = 1;
        count++;
        sumX += x;
        sumY += y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  return {
    mask,
    count,
    cx: count ? sumX / count : w / 2,
    cy: count ? sumY / count : h / 2,
    width: count ? maxX - minX : 0,
    height: count ? maxY - minY : 0,
    contrast: Math.max(0, lumMax - lumMin),
  };
}

/**
 * 生成红蓝叠图对比（蓝=标准参考结构，红=拉正后的用户作品）+ 确定性纠错评分
 */
export function renderOverlayAndCritique(outCanvas, refCanvas, warpedUserCanvas, userAlpha = 0.65, flickerMode = 'both') {
  const w = outCanvas.width;
  const h = outCanvas.height;
  const ctx = outCanvas.getContext('2d');

  // 将参考与用户图统一缩放到 outCanvas 尺寸
  const refScaled = document.createElement('canvas');
  refScaled.width = w; refScaled.height = h;
  refScaled.getContext('2d').drawImage(refCanvas, 0, 0, w, h);

  const userScaled = document.createElement('canvas');
  userScaled.width = w; userScaled.height = h;
  userScaled.getContext('2d').drawImage(warpedUserCanvas, 0, 0, w, h);

  const refInfo = extractInkMask(refScaled, true);
  const userInfo = extractInkMask(userScaled, false);

  // 渲染叠图画布
  ctx.fillStyle = '#faf7f0';
  ctx.fillRect(0, 0, w, h);

  if (flickerMode === 'user') {
    ctx.drawImage(userScaled, 0, 0);
  } else if (flickerMode === 'ref') {
    ctx.drawImage(refScaled, 0, 0);
  } else {
    const outImg = ctx.getImageData(0, 0, w, h);
    const od = outImg.data;
    const ud = userScaled.getContext('2d').getImageData(0, 0, w, h).data;

    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      const rInk = refInfo.mask[i];
      const uInk = userInfo.mask[i];
      // 底色先轻混用户原纸面
      let r = Math.round(250 * (1 - userAlpha * 0.35) + ud[idx] * (userAlpha * 0.35));
      let g = Math.round(247 * (1 - userAlpha * 0.35) + ud[idx + 1] * (userAlpha * 0.35));
      let b = Math.round(240 * (1 - userAlpha * 0.35) + ud[idx + 2] * (userAlpha * 0.35));

      if (rInk && uInk) {
        // 重合准确区：深紫色/墨绿提示命中
        r = 62; g = 122; b = 78;
      } else if (rInk) {
        // 参考标准线：蓝色
        r = 56; g = 108; b = 186;
      } else if (uInk) {
        // 用户偏移线：砖红色
        r = Math.round(r * (1 - userAlpha) + 208 * userAlpha);
        g = Math.round(g * (1 - userAlpha) + 66 * userAlpha);
        b = Math.round(b * (1 - userAlpha) + 52 * userAlpha);
      }
      od[idx] = r; od[idx + 1] = g; od[idx + 2] = b; od[idx + 3] = 255;
    }
    ctx.putImageData(outImg, 0, 0);
  }

  // 计算带容差（±6px 膨胀命中）的形准度，避免单像素严苛导致 0 分
  let hitCount = 0;
  const tol = 7;
  for (let y = tol; y < h - tol; y += 2) {
    for (let x = tol; x < w - tol; x += 2) {
      if (!userInfo.mask[y * w + x]) continue;
      let hit = false;
      for (let dy = -tol; dy <= tol && !hit; dy += 3) {
        for (let dx = -tol; dx <= tol; dx += 3) {
          if (refInfo.mask[(y + dy) * w + (x + dx)]) {
            hit = true;
            break;
          }
        }
      }
      if (hit) hitCount++;
    }
  }
  const sampledUser = Math.max(1, Math.round(userInfo.count / 4));
  const alignScore = Math.min(98, Math.max(25, Math.round((hitCount / sampledUser) * 105)));

  const dxPct = Math.round(((userInfo.cx - refInfo.cx) / w) * 100);
  const dyPct = Math.round(((userInfo.cy - refInfo.cy) / h) * 100);
  const widthRatio = refInfo.width ? userInfo.width / refInfo.width : 1;
  const contrastScore = Math.min(100, Math.round((userInfo.contrast / 210) * 100));

  const advice = [];
  if (Math.abs(dxPct) >= 3 || Math.abs(dyPct) >= 3) {
    const dirX = dxPct > 2 ? `偏右 ${dxPct}%` : dxPct < -2 ? `偏左 ${Math.abs(dxPct)}%` : '';
    const dirY = dyPct > 2 ? `偏下 ${dyPct}%` : dyPct < -2 ? `偏上 ${Math.abs(dyPct)}%` : '';
    advice.push(`整体重心${[dirX, dirY].filter(Boolean).join('、')}：起稿时先轻点颅球圆心与眉弓十字线，再向四周扩展。`);
  } else {
    advice.push('整体构图位置居中稳定，重心偏移控制在 3% 以内，起型落点很好。');
  }

  if (widthRatio > 1.09) {
    advice.push(`轮廓偏宽约 ${Math.round((widthRatio - 1) * 100)}%：检查颅球两侧颞部削平线，把下颌收窄贴合蓝色参考线。`);
  } else if (widthRatio < 0.91) {
    advice.push(`轮廓偏窄约 ${Math.round((1 - widthRatio) * 100)}%：适当向外推宽颧骨与下颌外缘，让头骨体量更饱满。`);
  } else {
    advice.push('头宽与整体体量比例控制准确（误差 < 9%），结构框定扎实。');
  }

  if (contrastScore < 72) {
    advice.push(`明暗对比偏弱（对比度 ${contrastScore}/100）：用 2B/4B 铅笔加重眉弓下缘、鼻底与暗部交界线，拉开黑白灰层次。`);
  } else {
    advice.push(`线条清晰度与明暗对比良好（${contrastScore}/100），可进入细节与过渡灰面刻画。`);
  }

  return {
    alignScore,
    proportionScore: Math.max(40, Math.min(98, Math.round(100 - Math.abs(widthRatio - 1) * 160 - Math.abs(dxPct) * 2))),
    contrastScore,
    dxPct,
    dyPct,
    advice,
  };
}

/**
 * 生成内置「斜拍纸稿演示图」（带真实桌面背景 + 歪斜纸张 + 故意画宽/偏移一点的铅笔稿）
 */
export function createDemoSkewedPaper(refCanvas) {
  const w = 640, h = 640;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  // 深色木桌背景，便于 OpenCV 识别白色纸张边缘
  ctx.fillStyle = '#4a3d33';
  ctx.fillRect(0, 0, w, h);

  // 定义歪斜纸张四角
  const corners = [
    { x: 105, y: 72 },
    { x: 545, y: 98 },
    { x: 582, y: 562 },
    { x: 64, y: 536 },
  ];

  // 先在正纸上画一份略带初学者常见误差（略偏右、下颌略宽）的铅笔稿
  const paper = document.createElement('canvas');
  paper.width = 500; paper.height = 500;
  const pctx = paper.getContext('2d');
  pctx.fillStyle = '#f6f1e6';
  pctx.fillRect(0, 0, 500, 500);
  pctx.save();
  // 模拟初学者常犯的：整体略偏右 + 横向略拉宽 10%
  pctx.translate(16, 8);
  pctx.scale(1.09, 0.98);
  pctx.filter = 'grayscale(100%) contrast(140%)';
  pctx.drawImage(refCanvas, 0, 0, 500, 500);
  pctx.restore();

  // 用逆 Homography 把正纸投影到斜拍桌面上
  const sData = pctx.getImageData(0, 0, 500, 500).data;
  const outImg = ctx.getImageData(0, 0, w, h);
  const od = outImg.data;
  const H = computeHomography(corners, [
    { x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }, { x: 0, y: 500 },
  ]);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const u = (H[0] * x + H[1] * y + H[2]) / denom;
      const v = (H[3] * x + H[4] * y + H[5]) / denom;
      if (u >= 0 && u < 499 && v >= 0 && v < 499) {
        const si = (Math.floor(v) * 500 + Math.floor(u)) * 4;
        const di = (y * w + x) * 4;
        // 轻微桌面光影渐变
        const shade = 0.94 + 0.08 * (1 - x / w);
        od[di] = Math.min(255, Math.round(sData[si] * shade));
        od[di + 1] = Math.min(255, Math.round(sData[si + 1] * shade));
        od[di + 2] = Math.min(255, Math.round(sData[si + 2] * shade));
        od[di + 3] = 255;
      }
    }
  }
  ctx.putImageData(outImg, 0, 0);
  return { canvas: c, trueCorners: corners };
}

/**
 * 生成 1080×1350（小红书/Instagram 4:5 黄金比例）对比战报 PNG
 */
export function buildShareReportCanvas({ refVisualCanvas, warpedUserCanvas, overlayCanvas, title, scores }) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');

  // 温润艺术纸底色 + 细边框
  ctx.fillStyle = '#f7f3ea';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#d9d2c4';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // 顶部标题区
  ctx.fillStyle = '#c0563b';
  ctx.font = 'bold 28px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('LoomisLab · 把名师请回家', 64, 96);

  ctx.fillStyle = '#262523';
  ctx.font = 'bold 42px "PingFang SC","Microsoft YaHei",sans-serif';
  const safeTitle = (title || '名画临摹打卡').slice(0, 22);
  ctx.fillText(`《${safeTitle}》临摹批改战报`, 64, 156);

  // 中部左右对比框（左：原画/参考，右：用户拉正作品）
  const boxW = 456, boxH = 456, topY = 196;
  const drawFramed = (src, x, y, w, h, label) => {
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(x, y, w, h + 46);
    ctx.strokeStyle = '#d9d2c4';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h + 46);
    if (src) {
      const s = Math.min((w - 16) / src.width, (h - 16) / src.height);
      const dw = src.width * s, dh = src.height * s;
      ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    }
    ctx.fillStyle = '#6d6960';
    ctx.font = 'bold 22px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(label, x + 16, y + h + 32);
  };

  drawFramed(refVisualCanvas, 64, topY, boxW, boxH, '大师标准 / 参考');
  drawFramed(warpedUserCanvas, 560, topY, boxW, boxH, '我的纸上临摹（透视拉正）');

  // 下半区：左侧红蓝叠图缩略 + 右侧三维评分与点评
  const botY = 736;
  drawFramed(overlayCanvas, 64, botY, 360, 360, '红蓝叠图 · 绿=精准重合');

  // 三维评分卡片
  const items = [
    { lbl: '轮廓形准', val: scores?.alignScore ?? '--' },
    { lbl: '体量比例', val: scores?.proportionScore ?? '--' },
    { lbl: '明暗对比', val: scores?.contrastScore ?? '--' },
  ];
  items.forEach((it, idx) => {
    const px = 456 + idx * 190;
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(px, botY, 174, 132);
    ctx.strokeStyle = '#d9d2c4';
    ctx.strokeRect(px, botY, 174, 132);
    ctx.fillStyle = '#c0563b';
    ctx.font = 'bold 54px system-ui,sans-serif';
    ctx.fillText(`${it.val}`, px + 26, botY + 72);
    ctx.fillStyle = '#6d6960';
    ctx.font = '22px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(it.lbl, px + 26, botY + 112);
  });

  // 教练核心评语框
  ctx.fillStyle = '#fdf3ef';
  ctx.fillRect(456, botY + 156, 554, 250);
  ctx.strokeStyle = '#e8c4b8';
  ctx.strokeRect(456, botY + 156, 554, 250);
  ctx.fillStyle = '#c0563b';
  ctx.font = 'bold 24px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('AI 教练核心点评：', 480, botY + 200);

  ctx.fillStyle = '#262523';
  ctx.font = '22px "PingFang SC","Microsoft YaHei",sans-serif';
  const lines = (scores?.advice || ['已完成首轮纸稿透视对齐，继续打磨暗部层次！']).slice(0, 2);
  let ty = botY + 244;
  for (const line of lines) {
    // 简易按 21 字换行
    const chunks = line.match(/.{1,21}/g) || [line];
    for (const ch of chunks.slice(0, 2)) {
      ctx.fillText(ch, 480, ty);
      ty += 34;
    }
    ty += 8;
  }

  // 底部品牌水印
  ctx.fillStyle = '#847f75';
  ctx.font = '20px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('端侧零成本 AI 绘画教练 · 5 层古典名画拆解 + 透视叠图批改', 64, H - 72);
  ctx.fillStyle = '#c0563b';
  ctx.font = 'bold 20px system-ui,sans-serif';
  ctx.fillText('zjutimes2015.github.io/loomislab-pwa', 660, H - 72);

  return c;
}
