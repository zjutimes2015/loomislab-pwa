/**
 * LoomisLab · 端侧 3D Loomis 结构引擎
 * 升级点：
 * 1. 启用 MediaPipe FaceLandmarker outputFacialTransformationMatrixes: true，
 *    从 4×4 列主序变换矩阵精确解算 yaw / pitch / roll（彻底替代原型的 2D 近似估算）。
 * 2. 扩展至 6 步完整 Loomis 教学（含颧骨体块平面与明暗交界线引导）。
 * 3. 支持实时导出干净参考线稿 Canvas，直接对接「纸稿透视叠图纠错」模块。
 */

export const LOOMIS_STEPS = [
  { t: '第 1 步 · 颅球与十字线', d: '把头颅抽象为球体。竖线=面部中轴，横线=眉弓高度，严格跟随 4×4 3D 姿态矩阵旋转。' },
  { t: '第 2 步 · 侧面削平与下颌', d: '削去颅球两侧约 1/3 形成颞部平面，从侧面下缘切出下颌角并收至下巴。' },
  { t: '第 3 步 · 三庭理想 vs 真实', d: '发际线/眉线/鼻底/下巴三庭切分。虚线=标准 Loomis 比例，实线=照片真实特征。' },
  { t: '第 4 步 · 五官落位', d: '眼线约在全头高的中点，嘴裂在鼻底至下巴上 1/3 处；叠回真实五官轮廓。' },
  { t: '第 5 步 · 颧骨与面部体块', d: '建立眉弓→颧骨→下颌的转折平面（Asaro 简化块面），为立体明暗打基础。' },
  { t: '第 6 步 · 明暗交界线引导', d: '假设左上 45° 主光源，标出额角、鼻底、颧骨下缘与下颌底的暗部交界线。' },
];

const IDX = {
  faceOval: [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109],
  eyeL: [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],
  eyeR: [362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398],
  browL: [70,63,105,66,107],
  browR: [336,296,334,293,300],
  lips: [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185],
  noseBridge: [168,6,197,195,5],
  noseBase: [98,97,2,326,327],
};

const V = (x, y, z) => ({ x, y, z });
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * 从 MediaPipe 4×4 列主序 facialTransformationMatrix 提取精确欧拉角 (yaw, pitch, roll)
 * MediaPipe 坐标系: +X 右, +Y 上, +Z 指向相机；Canvas 坐标系: +X 右, +Y 下
 * 矩阵 m[col*4 + row]:
 *   R00=m[0], R10=m[1], R20=m[2]
 *   R01=m[4], R11=m[5], R21=m[6]
 *   R02=m[8], R12=m[9], R22=m[10]
 */
export function extractPoseFromMatrix4x4(m) {
  if (!m || m.length < 16) return null;
  const r00 = m[0], r10 = m[1], r20 = m[2];
  const r01 = m[4], r11 = m[5], r21 = m[6];
  const r02 = m[8], r12 = m[9], r22 = m[10];

  // 正交化校验，防止退化矩阵
  const sy = Math.hypot(r00, r10);
  let pitchGL, yawGL, rollGL;
  if (sy > 1e-6) {
    pitchGL = Math.atan2(r21, r22);
    yawGL = Math.atan2(-r20, sy);
    rollGL = Math.atan2(r10, r00);
  } else {
    pitchGL = Math.atan2(-r12, r11);
    yawGL = Math.atan2(-r20, sy);
    rollGL = 0;
  }

  // 映射到 Canvas (+Y 向下) 坐标系
  return {
    yaw: clamp(yawGL, -1.35, 1.35),
    pitch: clamp(-pitchGL, -1.0, 1.0),
    roll: clamp(-rollGL, -1.0, 1.0),
    source: '4x4-matrix',
  };
}

function rotateHead(p, yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const y1 = p.y;

  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const x2 = x1;

  const cr = Math.cos(roll), sr = Math.sin(roll);
  return V(x2 * cr - y2 * sr, x2 * sr + y2 * cr, z2);
}

function meridian(lon, latStart = -1.45, latEnd = 1.45, n = 32) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const lat = latStart + (latEnd - latStart) * (i / n);
    pts.push(V(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)));
  }
  return pts;
}

function parallel(lat, n = 64) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const lon = -Math.PI + (2 * Math.PI * i) / n;
    pts.push(V(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)));
  }
  return pts;
}

function proj(p, g) {
  const r = rotateHead(p, g.yaw, g.pitch, g.roll);
  return { x: g.cx + r.x * g.R, y: g.cy + r.y * g.R, front: r.z >= -0.05 };
}

function projPath(pts3, g) {
  const front = [], back = [];
  let cur = null;
  for (const p of pts3) {
    const q = proj(p, g);
    const target = q.front ? front : back;
    if (target !== cur) {
      target.push(null);
      cur = target;
    }
    target.push([q.x, q.y]);
  }
  return {
    front: front.some(Boolean) ? front : [],
    back: back.some(Boolean) ? back : [],
  };
}

export function fitLoomisFromLandmarks(lm, matrixData = null) {
  const P = (i) => lm[i];
  const earL = P(234), earR = P(454);
  const c = mid(earL, earR);
  const eL = P(33), eR = P(263);
  const nose = P(1);
  const chin = P(152);
  const forehead = P(10);

  // 结合耳宽与额-下巴高度，避免大角度侧脸时耳距缩短导致球体过小
  const earR_est = (dist(earL, earR) / 2) * 1.04;
  const verticalR_est = dist(forehead, chin) * 0.43;
  const R = Math.max(earR_est, verticalR_est * 0.88);
  const cx = c.x;
  const cy = c.y - R * 0.1;

  // 优先采用 4×4 变换矩阵精确姿态
  const pose = extractPoseFromMatrix4x4(matrixData) || {
    yaw: Math.asin(clamp(((nose.x - cx) / R) * 1.15, -0.9, 0.9)),
    pitch: clamp(((nose.y - cy) / R - 0.42) * 0.7, -0.5, 0.5),
    roll: Math.atan2(eR.y - eL.y, eR.x - eL.x),
    source: 'landmark-fallback',
  };

  return {
    cx,
    cy,
    R,
    yaw: pose.yaw,
    pitch: pose.pitch,
    roll: pose.roll,
    poseSource: pose.source,
    brow: P(9),
    noseBase: P(2),
    chin,
    mouth: mid(P(13), P(14)),
    eyeLine: mid(mid(eL, P(133)), mid(eR, P(362))),
    eyeDist: dist(mid(eL, P(133)), mid(eR, P(362))),
  };
}

export function createDemoGeo(yawDeg = 22, pitchDeg = 6, rollDeg = -2) {
  return {
    cx: 400,
    cy: 340,
    R: 170,
    yaw: (yawDeg * Math.PI) / 180,
    pitch: (pitchDeg * Math.PI) / 180,
    roll: (rollDeg * Math.PI) / 180,
    poseSource: 'demo-3d',
    brow: null,
    noseBase: null,
    chin: null,
    mouth: null,
    eyeLine: null,
    eyeDist: null,
  };
}

const IDEAL = { stroke: '#667fa8', strokeWidth: 1.6, roughness: 1.0, bowing: 1.2, strokeLineDash: [7, 6] };
const CONSTR = { stroke: '#7f8ea6', strokeWidth: 1.5, roughness: 1.1, bowing: 1.4 };
const REAL = { stroke: '#2c2b29', strokeWidth: 2.1, roughness: 1.2, bowing: 1.5 };
const PLANE = { stroke: '#c0563b', strokeWidth: 1.5, roughness: 0.9, bowing: 1.0 };
const SHADOW = { stroke: '#4a433d', strokeWidth: 2.0, roughness: 1.6, bowing: 1.3, fill: 'rgba(65,58,52,0.14)', fillStyle: 'hachure', hachureGap: 7 };

export function renderLoomisBoard(canvas, { step, geo, lm, photo, demo, showPhoto, showCompare, cleanLineart = false }) {
  const ctx = canvas.getContext('2d');
  const rc = window.rough ? window.rough.canvas(canvas) : null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!cleanLineart && photo && showPhoto && !demo) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }
  if (!geo) return null;

  const P = (i) => lm[i];
  const drawCurve = (pts, opt) => {
    const segs = [];
    let cur = [];
    for (const p of pts) {
      if (p === null) {
        if (cur.length > 1) segs.push(cur);
        cur = [];
      } else cur.push(p);
    }
    if (cur.length > 1) segs.push(cur);
    for (const s of segs) {
      if (rc && !cleanLineart) {
        rc.curve(s, opt);
      } else {
        ctx.save();
        ctx.strokeStyle = cleanLineart ? '#1f4e8c' : opt.stroke;
        ctx.lineWidth = cleanLineart ? 2.2 : (opt.strokeWidth || 1.6);
        if (opt.strokeLineDash && !cleanLineart) ctx.setLineDash(opt.strokeLineDash);
        ctx.beginPath();
        s.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
        ctx.restore();
      }
    }
  };
  const drawLine = (a, b, opt) => {
    if (rc && !cleanLineart) {
      rc.line(a.x, a.y, b.x, b.y, opt);
    } else {
      ctx.save();
      ctx.strokeStyle = cleanLineart ? '#1f4e8c' : opt.stroke;
      ctx.lineWidth = cleanLineart ? 2.0 : (opt.strokeWidth || 1.5);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  };
  const drawLabel = (x, y, txt, color = '#667fa8') => {
    if (cleanLineart) return;
    ctx.save();
    ctx.font = '12px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(txt, x, y);
    ctx.restore();
  };
  const drawLmCurve = (indices, opt, close = false) => {
    const pts = indices.map((i) => [P(i).x, P(i).y]);
    if (close) pts.push(pts[0]);
    drawCurve(pts, opt);
  };

  const idealChinY = geo.cy + geo.R * 1.62;
  const compare = showCompare && !demo && !!lm;
  let deviationReport = null;

  // Step 1: 颅球与十字线
  if (step >= 1) {
    if (rc && !cleanLineart) {
      rc.circle(geo.cx, geo.cy, geo.R * 2, CONSTR);
    } else {
      ctx.save();
      ctx.strokeStyle = '#1f4e8c';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(geo.cx, geo.cy, geo.R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const m = projPath(meridian(0), geo);
    drawCurve(m.front, CONSTR);
    drawCurve(m.back, IDEAL);
    const p = projPath(parallel(0), geo);
    drawCurve(p.front, CONSTR);
    drawCurve(p.back, IDEAL);
    drawLabel(geo.cx + geo.R + 12, geo.cy - 4, '眉弓线（球赤道）');
    drawLabel(geo.cx - 18, geo.cy - geo.R - 12, '颅球');
  }

  // Step 2: 侧面削平与下颌
  if (step >= 2) {
    for (const lon of [0.78, -0.78]) {
      const m = projPath(meridian(lon, -1.15, 1.15), geo);
      drawCurve(m.front, CONSTR);
      drawCurve(m.back, IDEAL);
    }
    const chinIdeal = proj(V(0, 1.62, 0.30), geo);
    for (const s of [1, -1]) {
      const sideLow = proj(V(s * 0.72, 0.62, 0.28), geo);
      const jawMid = proj(V(s * 0.44, 1.30, 0.34), geo);
      drawCurve([[sideLow.x, sideLow.y], [jawMid.x, jawMid.y], [chinIdeal.x, chinIdeal.y]], cleanLineart ? REAL : IDEAL);
    }
    drawLabel(chinIdeal.x + 12, chinIdeal.y + 4, '理想下巴位');
  }

  // Step 3: 三庭定位
  if (step >= 3 && !cleanLineart) {
    const browY = geo.cy;
    const chinY = compare ? geo.chin.y : idealChinY;
    const noseIdealY = (browY + chinY) / 2;
    const half = geo.R * 1.24;
    drawLine({ x: geo.cx - half, y: browY }, { x: geo.cx + half, y: browY }, IDEAL);
    drawLine({ x: geo.cx - half, y: noseIdealY }, { x: geo.cx + half, y: noseIdealY }, IDEAL);
    drawLine({ x: geo.cx - half, y: chinY }, { x: geo.cx + half, y: chinY }, IDEAL);
    drawLabel(geo.cx + half + 8, browY + 4, '眉线');
    drawLabel(geo.cx + half + 8, noseIdealY + 4, '鼻底(理想)');
    drawLabel(geo.cx + half + 8, chinY + 4, '下巴线');

    if (compare) {
      drawLine({ x: geo.cx - half, y: geo.noseBase.y }, { x: geo.cx + half, y: geo.noseBase.y }, REAL);
      const d = Math.round(geo.noseBase.y - noseIdealY);
      const midRatio = ((geo.noseBase.y - browY) / (chinY - browY)) * 100;
      const eyeWidthRatio = geo.eyeDist ? (geo.eyeDist / (geo.R * 2)) * 100 : null;
      deviationReport = {
        noseDeltaPx: d,
        noseDeltaPct: Number(((Math.abs(d) / geo.R) * 100).toFixed(1)),
        midThirdPct: Number(midRatio.toFixed(1)),
        eyeRatioPct: eyeWidthRatio ? Number(eyeWidthRatio.toFixed(1)) : null,
      };
    }
  }

  // Step 4: 五官落位
  if (step >= 4) {
    const topY = geo.cy - geo.R;
    const chinY = compare ? geo.chin.y : idealChinY;
    const eyeIdealY = (topY + chinY) / 2;
    const noseY = compare ? geo.noseBase.y : (geo.cy + chinY) / 2;
    const mouthIdealY = noseY + (chinY - noseY) * 0.36;
    const half = geo.R * 1.24;
    if (!cleanLineart) {
      drawLine({ x: geo.cx - half, y: eyeIdealY }, { x: geo.cx + half, y: eyeIdealY }, IDEAL);
      drawLine({ x: geo.cx - half, y: mouthIdealY }, { x: geo.cx + half, y: mouthIdealY }, IDEAL);
      drawLabel(geo.cx + half + 8, eyeIdealY + 4, '眼线(全头中点)');
      drawLabel(geo.cx + half + 8, mouthIdealY + 4, '嘴线');
    }
    if (compare) {
      drawLmCurve(IDX.faceOval, REAL, true);
      drawLmCurve(IDX.eyeL, REAL, true);
      drawLmCurve(IDX.eyeR, REAL, true);
      drawLmCurve(IDX.browL, REAL);
      drawLmCurve(IDX.browR, REAL);
      drawLmCurve(IDX.noseBridge, REAL);
      drawLmCurve(IDX.noseBase, REAL);
      drawLmCurve(IDX.lips, REAL, true);
    } else if (demo || cleanLineart) {
      // 演示模式下画对称理想五官锚点，供纠错叠图使用
      const eyeL = proj(V(-0.34, 0.22, 0.88), geo);
      const eyeR = proj(V(0.34, 0.22, 0.88), geo);
      const noseTip = proj(V(0, 0.68, 1.02), geo);
      const mouthL = proj(V(-0.24, 1.08, 0.72), geo);
      const mouthR = proj(V(0.24, 1.08, 0.72), geo);
      drawLine({ x: eyeL.x - 20, y: eyeL.y }, { x: eyeL.x + 20, y: eyeL.y }, REAL);
      drawLine({ x: eyeR.x - 20, y: eyeR.y }, { x: eyeR.x + 20, y: eyeR.y }, REAL);
      drawLine({ x: noseTip.x - 16, y: noseTip.y }, { x: noseTip.x + 16, y: noseTip.y }, REAL);
      drawLine(mouthL, mouthR, REAL);
    }
  }

  // Step 5: 颧骨与面部体块平面（Asaro 简化）
  if (step >= 5 && !cleanLineart) {
    const browC = proj(V(0, 0.0, 0.98), geo);
    const noseB = proj(V(0, 0.74, 0.94), geo);
    const chinP = proj(V(0, 1.60, 0.34), geo);
    for (const s of [-1, 1]) {
      const temple = proj(V(s * 0.66, -0.05, 0.66), geo);
      const cheek = proj(V(s * 0.62, 0.56, 0.68), geo);
      const jaw = proj(V(s * 0.48, 1.18, 0.42), geo);
      drawLine(browC, temple, PLANE);
      drawLine(temple, cheek, PLANE);
      drawLine(cheek, noseB, PLANE);
      drawLine(cheek, jaw, PLANE);
      drawLine(jaw, chinP, PLANE);
    }
    drawLabel(geo.cx - geo.R - 10, geo.cy + geo.R * 0.55, '颧骨转折面', '#c0563b');
  }

  // Step 6: 明暗交界线（假设左上 45° 主光）
  if (step >= 6 && !cleanLineart) {
    const terminator = [
      proj(V(0.28, -0.82, 0.50), geo),
      proj(V(0.55, -0.10, 0.76), geo),
      proj(V(0.56, 0.55, 0.66), geo),
      proj(V(0.42, 1.18, 0.44), geo),
      proj(V(0.08, 1.56, 0.36), geo),
    ];
    drawCurve(terminator.map((p) => [p.x, p.y]), { stroke: '#3a342f', strokeWidth: 2.6, roughness: 1.8 });
    if (rc) {
      // 右侧背光暗部排线提示
      const shadePoly = [
        ...terminator.map((p) => [p.x, p.y]),
        [proj(V(0.84, 0.60, 0.0), geo).x, proj(V(0.84, 0.60, 0.0), geo).y],
        [proj(V(0.88, -0.15, 0.0), geo).x, proj(V(0.88, -0.15, 0.0), geo).y],
      ];
      rc.polygon(shadePoly, SHADOW);
    }
    drawLabel(geo.cx + geo.R * 0.55, geo.cy + geo.R * 0.85, '暗部交界线（左上主光）', '#3a342f');
  }

  return deviationReport;
}

let cachedLandmarker = null;
let loadingPromise = null;

export async function ensureFaceLandmarker(onStatus) {
  if (cachedLandmarker) return cachedLandmarker;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    onStatus?.('正在加载本地托管的 MediaPipe 478点 + 4×4 3D 姿态模型（约 3.6MB，仅首次）…');
    const { FaceLandmarker, FilesetResolver } = await import(
      'https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs'
    );
    const fileset = await FilesetResolver.forVisionTasks(
      'https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
    );
    const localModelUrl = new URL('../models/face_landmarker.task', import.meta.url).href;
    const remoteModelUrl =
      'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

    const createWithPath = (modelAssetPath) =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate: 'GPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
      });

    try {
      cachedLandmarker = await createWithPath(localModelUrl);
      onStatus?.('MediaPipe 3D 模型就绪（同源本地托管 · 已开启 4×4 姿态矩阵）。');
    } catch {
      cachedLandmarker = await createWithPath(remoteModelUrl);
      onStatus?.('MediaPipe 3D 模型就绪（CDN 回退 · 已开启 4×4 姿态矩阵）。');
    }
    return cachedLandmarker;
  })().finally(() => {
    loadingPromise = null;
  });

  return loadingPromise;
}
