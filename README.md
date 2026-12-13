# LoomisLab · AI 美术教练 PWA MVP

> **把任何照片变成「端侧结构课 + 真实水彩调色课」，并用「透视叠图 + 量化诊断」精确指出你哪里画歪了。**
> 100% 端侧运行 · 照片不出本设备 · 零后端成本 · 支持 PWA 离线安装。

## 核心功能模块（v2.0 MVP）

1. **MediaPipe 4×4 精确 3D 姿态 + 6 步 Loomis 结构引擎 (`js/loomis.js`)**
   - 启用 MediaPipe FaceLandmarker `outputFacialTransformationMatrixes: true`，从 4×4 列主序变换矩阵精确解算 `yaw / pitch / roll`（并保留关键点兜底）。
   - 覆盖 6 步完整人像结构：颅球十字线 → 侧面削平与下颌 → 三庭理想 vs 真实量化对比 → 五官落位 → 颧骨体块平面 → 左上 45° 明暗交界线。
   - 内置 3D 演示模式滑块，无需联网加载模型即可实时旋转验证。

2. **端侧水彩明度分层 + Kubelka-Munk 物理混色引擎 (`js/watercolor.js`)**
   - **3 阶 / 5 阶黑白灰明度图（Value Study）** 与面积占比统计，辅以湿画简化色块底图。
   - 内置 12 色经典水彩颜料库，采用 **Kubelka-Munk 反射率模型** + 清水稀释（透纸白），点击画面任意处实时求解最接近的 1–2 色颜料配比与湿画/罩染提示。

3. **OpenCV.js 纸稿透视矫正 + 红蓝叠图纠错引擎 (`js/critique.js`)**
   - 支持按需加载 **OpenCV.js WASM**（Canny + `findContours` + `approxPolyDP`）自动识别素描纸四角，并用 `warpPerspective` 拉正。
   - 内置 **纯 JS 8-DOF DLT Homography 透视变换矩阵**作为零延迟离线兜底，确保任何网络环境 100% 可用。
   - 生成「蓝色参考线 vs 砖红色用户作品 vs 墨绿色重合区」叠图、透明度调节与闪烁对比，并输出确定性的轮廓形准/体量比例/明暗对比评分与 3 条具体纠错建议（解决纯 VLM 客套话幻觉）。

4. **世界名画大师工坊 · 把名师请回家 (`js/masterpiece.js`)**
   - 直连 **芝加哥艺术博物馆（AIC）CC0 公版开放 API + IIIF 超清图源**（免 API Key、0 版权风险、支持在线搜索任意公版名画，内置莫奈《睡莲》、梵高《卧室》、葛饰北斋《神奈川冲浪里》、修拉《大碗岛的星期天下午》）。
   - **古典 5 层拆解教学**：① 构图线稿（三分法/黄金螺旋/巴洛克对角线+视觉重心）→ ② 熟褐单色明度底稿（Imprimatura）→ ③ 大色块铺底 + 自动提取 6 色大师色盘（点色算 Kubelka-Munk 配方）→ ④ **2×2 结构张量（Structure Tensor）笔触走向流场** → ⑤ 罩染与极值高光/压暗锚点。
   - 支持一键将名画线稿送入「纸稿透视纠错」，对照大师真迹检查临摹比例。

5. **完整 PWA 能力 (`manifest.json` + `sw.js` + `vercel.json`)**
   - 支持桌面/手机/iPad「添加到主屏幕」独立窗口运行、MediaPipe 模型同源本地托管（`models/face_landmarker.task`）及 Vercel Web Analytics 无 Cookie 漏斗统计。

## 项目结构

```text
├── index.html                 # 三工作台主界面
├── manifest.json              # PWA 应用清单
├── sw.js                      # Service Worker 离线缓存
├── icons/icon.svg             # 矢量应用图标
├── css/style.css              # 响应式画纸质感样式
├── js/
│   ├── app.js                 # 主状态管理与交互编排
│   ├── loomis.js              # MediaPipe 4×4 3D 姿态 + 6 步 Loomis 引擎
│   ├── watercolor.js          # 明度分层 + Kubelka-Munk 水彩混色引擎
│   └── critique.js            # OpenCV.js + 纯 JS DLT Homography 纸稿纠错引擎
└── LoomisLab_Spec_v2.0.md     # 商业化调研、竞品流量与 v2.0 落地 Spec
```

## 本地运行

由于使用原生 ES Modules 与 Service Worker，请通过任意本地静态服务器打开（无需构建步骤）：

```bash
# Node.js
npx serve .

# 或 Python
python -m http.server 8080
```

然后浏览器访问 `http://localhost:3000`（或 `8080`）。

## 产品与商业化文档

完整商业化可行性评估、竞品形态与流量来源拆解、GitHub 技术方案选型及 6 周落地计划见：[LoomisLab_Spec_v2.0.md](./LoomisLab_Spec_v2.0.md)。
