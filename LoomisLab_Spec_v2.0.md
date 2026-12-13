# LoomisLab（暂名）· AI 美术教练 商业化调研与落地 Spec v2.0

日期：2026-12-13 ｜ 基于 v1.0 Spec 深度批判性复盘、竞品与流量拆解、GitHub 开源技术验证重构

---

## 0. 核心结论（先说判断）

### 商业化可行吗？
**结论：赛道完全成立、付费意愿已被千万美元级头部验证，但 v1.0 的「定价模型」和「水彩技术路线」存在硬伤，按原方案落地会踩大坑；修正后非常适合小团队/独立开发者做「端侧工具 + AI 教练订阅」的高毛利出海产品。**

| 维度 | 判定 | 核心理由与对 v1.0 的修正 |
|---|---|---|
| **市场需求** | ✅ 强成立 | Simply Draw（$612K–$2M+/月）、ArtWorkout（$500K–$1M+/月）、Sketch Steps（$45K/月）证明「零基础学画画」是高频刚需，且 76% 为女性、18–34 岁为主力，情绪价值+技能成就感付费极强。 |
| **v1.0 技术路线** | ⚠️ 需重构 | **致命误区**：Nano Banana 3 与 Qwen-Image-Layered 做的是**空间物体 RGBA 拆层**（人/背景/文字），**不是水彩作画顺序**（线稿→湿画→罩染→细节）；且 NB3 按每张输出图层单独计费。应改用「端侧几何 + 端侧明度/物理混色 + 过程逆推/渐进引导」组合。 |
| **v1.0 定价模型** | ❌ 不可行 | **$19.99 买断 + 无限云端 AI = 商业自杀**。扣除商店 15–30% 抽成到手仅 $14–$17，既会被重度用户的云端 API 吃穿毛利，也完全无法支撑 Meta/TikTok 买量（欧美教育类 CAC 约 $15–$40）。必须改为**免费端侧获客 + 年订主力（$39.99–$59.99/年）+ 积分包**。 |
| **v1.0 平台顺序** | ⚠️ 需调整 | 原文先做 Android，但绘画赛道 **iOS/iPad（Apple Pencil 生态）才是印钞机**（ARPU 为 Android 的 3–5 倍）。建议 **Web PWA（零安装传播+验证）→ iOS/iPad 优先 → Android**。 |
| **v1.0 护城河** | ⚠️ 去泡沫 | 早期（<10 万用户）谈「微调专有大模型」是伪命题。0→1 真正的壁垒是：**端侧透视矫正+红蓝叠图纠错体验（解决纯 VLM 幻觉点评）+ 短视频内容飞轮 + Web-to-App 漏斗**。 |

---

## 1. 竞品全景：产品形态 × 变现 × 流量来源

v1.0 漏掉了 **ArtWorkout（月流水百万美元级）** 和 **ArtistAssistApp（开源独立开发者标杆）**，也低估了 **Pinakas** 的教练能力。以下为完整拆解：

| 竞品 | 体量/流水估算 | 核心产品形态 | 变现模式 | 核心流量来源与打法 | 强项 vs 死穴 |
|---|---|---|---|---|---|
| **Simply Draw**（Simply Ltd） | **$612K–$2M+/月**，150 万下载/月 | **纸笔外画 + 真人录制视频课**，固定结构化路径（iOS/Android） | 强引导问卷（Onboarding Quiz）→ 7 天试用 → **$60–$90/年** | **高预算付费买量**：Meta Ads（转化事件优化 StartTrial/Subscribe）+ TikTok Ads（UGC 7 天蜕变素材） | 强：内容与买量机器成熟<br>弱：无个性化（不能画自家猫/脸）、免费门槛太低（"画完一条鱼就要钱"差评多） |
| **ArtWorkout** | **$500K–$1M+/月**，40–63 万下载/月（年增 76%） | **屏幕内画板（重度适配 iPad + Apple Pencil）+ 实时笔触精度打分** + 游戏化微课（1500+ 课） | 多档年订测试（$29.99–$69.99/年）+ 周/月订 | **Meta Ads Web-to-App 测验漏斗**（先跳网页落地页培育意愿再导流商店）+ 几百组本地化素材 + **TikTok 自然裂变**（比拼打分精度）+ ASA | 强：实时反馈爽感极强、76% 女性用户粘性高<br>弱：偏"临摹描线"，脱离描线后独立起型能力弱 |
| **Sketch Steps**（独立开发者） | **$40K/月（安）+ $5K/月（iOS）** | **个人照片 → AI 分步教程（含 Loomis）+ AR 摄像头投影描图 + 屏幕描图** | 强前置付费墙（$7.99/周 等）+ 积分/订阅 | **TikTok/Reels 零买量自然流**（展示"照片秒变手绘分步"的解压过程）+ **ASO 吃长尾词**（Loomis/Sketch/Draw） | 强：个性化切中成人画宠物/自拍刚需、获客成本极低<br>弱：3.5 分差评（吃相难看）、纯云端生成步骤偶尔漂移、无画作批改 |
| **Sketchar / AR Drawing 系** | 单品 **$30K–$500K/月** 不等 | **手机支架 + 摄像头 AR 虚影投影到真纸上描图** | 免费带广告 / 周订 $4.99–$7.99 解锁去水印与模板 | **TikTok 病毒短视频 + KOC/美术生种草**（手机架在杯子上往纸上描动漫人物的强视觉钩子）+ **极度内卷的 ASO 关键词堆砌** | 强：第一眼魔术感极强、传播效率最高<br>弱：留存差（本质是复写纸，学不会真画画）、同质化严重 |
| **Pinakas (Chroma)** | 早期未放量 | **物理绘画 AI 教练**：模板/照片 → 步骤语音朗读 + 颜料调色配方 + 干燥提醒 + **拍照批改（Progress Check）** | 订阅制 | 垂类绘画社区、应用商店自然搜索 | 强：水彩/丙烯/油画"真实画室感"最到位<br>弱：缺乏素描底层结构教学、获客漏斗弱 |
| **Canvas Caddy** | 早期未放量 | 文本/选风格 → AI 生成成品 → 5 步拆解（7 媒介含水彩）+ 社区图库 | 订阅/额度 | 商店搜索、社群 | 强：多媒介覆盖全<br>弱：纯云端成本高、无端侧几何、无批改反馈 |
| **ArtistAssistApp**（开源 PWA） | Patreon 绘画类 Top 40，独立开发者稳定变现 | **纯浏览器 PWA**：Kubelka-Munk 真实颜料混色（500+ 品牌）+ 明度分层 + 网格 + 线稿 | 免费带广告 / **Patreon $5/月** | **纯自然流量**：GitHub、Reddit（r/watercolor, r/learnart）、Hacker News、YouTube 教学口碑 | 强：技术扎实、零边际成本、极受真画画人群尊敬<br>弱：纯工具属性无教学引导、无移动端 App 生态和短视频爆发力 |

### 流量来源规律总结（冷启动必读）
1. **0 → $10K MRR（冷启动期）**：绝对不要一上来烧 Meta 广告！必须走 **Sketch Steps + Sketchar + ArtistAssistApp 的混合自然流**：
   - **TikTok / Instagram Reels / YouTube Shorts / 小红书**：核心素材公式 = **「3 秒视觉钩子（上传一张照片 → 瞬间生成 3D Loomis 骨架 / 红蓝纠错批改用户翻车画作）」+ 纸上跟画延时**。
   - **Reddit / Pinterest / 垂直社区**：在 `r/learnart`、`r/watercolor`、`r/ArtFundamentals` 发布免费无登录的 Web 工具（Loomis 比例分析器 / 纸稿透视叠图纠错器），用「完全免费且不上传照片」建立极高口碑。
   - **ASO**：标题/副标题精准埋入 `Loomis`, `Learn to Draw`, `Portrait Sketch`, `Watercolor Coach`, `Art Critique`。
2. **$10K → $100K+ MRR（放量期）**：一旦验证 **年订转化率 ≥ 3% 且单客 LTV > $35**，立刻复制 **ArtWorkout 的 Web-to-App 漏斗**：
   - Meta Ads 投放「测试你的画画水平 / 3 分钟测出你画人像总画歪的原因」网页测验 → 展示专属结构报告 → 引导付费订阅/下载 App（绕过苹果 30% 抽成，直接用 Stripe 收款，毛利瞬间提升 25%+）。

---

## 2. 技术方案深度调研与 GitHub 成熟开源方案

### 2.1 纠正 v1.0 的两大技术陷阱

1. **陷阱一：把「图像 RGBA 拆层」当成「水彩作画步骤」**
   - **实证**：Google Nano Banana 3（`gemini-nano-banana-3`）和阿里开源的 `QwenLM/Qwen-Image-Layered` 都是把画面按**物体/图层空间关系**拆成 3–6 张透明 PNG（例如：背景层 + 人物层 + 眼镜层 + 文字层）。它适合 Procreate/PS 设计师抠图编辑，但**不能直接拆出"铅笔底稿 → 第一遍湿画浅色 → 第二遍阴影罩染 → 干笔细节"**！
   - **计费陷阱**：NB3 拆层时**每一个输出的图层都按独立图片计费**（1K $0.0336/张，2K $0.0504/张；1 张成品 + 4 层 = 5 张 ≈ $0.168–$0.252）。
   - **正确的水彩/多媒介技术方案**：
     - **Step 1（线稿层）**：端侧 ONNX 线稿提取（`Informative Drawings` / `Anime2Sketch`）或端侧 Loomis 骨架，成本 **$0**。
     - **Step 2（明度与色块湿画层）**：借鉴 `ArtistAssistApp` 的端侧图像算法——双边滤波（Bilateral Filter）+ K-Means/量化色块 + **Tonal Values（3–5 阶明度分层）** + **Kubelka-Munk 物理混色配方**，直接告诉用户"这一步用群青+熟褐按 3:1 调出大面积浅灰蓝底色"，成本 **$0**，且 100% 符合水彩教学法！
     - **Step 3（进阶/全流程过程逆推，付费点）**：需要 AI 生成"像真人一样一步步画出来的过程图"时，采用 **Paints-UNDO**（云端 GPU 推理）或 **多阶段条件图生图（Seedream / NB3 1K Batch $0.0168/张）** 配合固定原图结构控制（Lineart 锁定轮廓），严格保证每一步人物五官不漂移。

2. **陷阱二：纯 VLM 拍照点评 = 客套话与幻觉**
   - **痛点**：用户拿手机斜着拍一张纸上素描，光照不均、纸张梯形畸变。直接丢给 Gemini 视觉模型对比原图，VLM 只能凭感觉说"眼睛略大、阴影可以加深"，**根本无法精确定位像素级形准误差**。
   - **正确解法（CV 硬核对齐 + VLM 教学表达）**：
     1. 端侧 **OpenCV.js** 自动识别纸张四角（或让用户框选 2 个定位点：左眼角+右眼角 / 纸张四角），做 **Homography 透视矫正**；
     2. 自动将用户作品与目标线稿做 **特征对齐 + 红蓝叠图（Overlay）+ 局部轮廓偏移距离计算**；
     3. 把「用户原图 + 目标线稿 + 红蓝叠图 + 量化误差 JSON（如：左眼偏高 6%、下巴偏宽 11%、暗部对比度不足 30%）」一起发给 Gemini Flash（单次成本 < $0.01）；
     4. 输出：**① 可拖动透明度的红蓝叠图对比（用户一眼看懂哪画歪了，零幻觉！）② 3 条具体可执行的修改指令**。

### 2.2 GitHub 成熟开源方案清单（可直接复用/移植）

| 模块 | GitHub 推荐项目 | 核心能力与复用价值 | 许可/部署方式 |
|---|---|---|---|
| **1. 端侧人像 3D 姿态与结构** | [`google-ai-edge/mediapipe`](https://github.com/google-ai-edge/mediapipe)（Face Landmarker） | 478 个 3D 关键点 + **`facialTransformationMatrixes`**（直接输出精确 4×4 3D 变换矩阵，替代 v1.0 原型的 2D 近似 yaw/pitch，解决侧脸退化！） | Apache 2.0 / 端侧 WebAssembly & 移动端原生 |
| **2. Loomis / 头部平面 3D 参考** | [`Plonq/draw-tools`](https://github.com/Plonq/draw-tools) / [`mmclainsmith/loomis-head`](https://github.com/mmclainsmith/loomis-head) / [`noshrane/arthaven`](https://github.com/noshrane/arthaven) | 现成的可旋转 Loomis 球、头部体块平面（Asaro Head）、颅骨 3D 模型与球面经纬投影数学（`sphere_math`） | 开源 / Three.js 或 Canvas 2D 端侧渲染 |
| **3. 端侧水彩混色 & 明度分层** | [`eugene-khyst/artistassistapp`](https://github.com/eugene-khyst/artistassistapp) | **宝藏项目**：Kubelka-Munk 真实颜料物理/光学混色、水彩留白模拟、3–5 阶明度图（Value Study）、简化色块、网格辅助 | 开源 PWA / 纯前端 JS 零后端成本 |
| **4. 照片转结构化线稿** | [`carolineec/informative-drawings`](https://github.com/carolineec/informative-drawings) / [`Mukosame/Anime2Sketch`](https://github.com/Mukosame/Anime2Sketch) | 基于语义与几何损失提取干净结构线（远超 Canny 边缘检测），可导出 ONNX 在端侧或轻量 Serverless 运行 | 开源 / ONNX（端侧或轻量 GPU） |
| **5. 绘画过程逆推（成品→步骤）** | [`lllyasviel/Paints-UNDO`](https://github.com/lllyasviel/Paints-UNDO) / [`nicolaus-huang/ProcessPainter`](https://github.com/nicolaus-huang/ProcessPainter) | ControlNet 作者出品，从一张成品图逆向生成人类作画的打稿→勾线→铺色→细化关键帧序列（真正符合绘画顺序！） | 开源 / 云端按需 GPU（Modal / RunPod / fal.ai） |
| **6. 图像空间拆层（Procreate 导出）** | [`QwenLM/Qwen-Image-Layered`](https://github.com/QwenLM/Qwen-Image-Layered) / [`lllyasviel/LayerDiffuse`](https://github.com/lllyasviel/LayerDiffuse) | 将画面拆解为独立透明 RGBA 图层并导出 PSD/PNG，精准服务 iPad/Procreate 数绘玩家（P5 人群），可作为 NB3 的开源平替 | Apache 2.0 / 云端 GPU 或 API |
| **7. 纸稿透视矫正与叠图纠错** | [`dskill` Painting Reference Tool (OpenCV.js)](https://drewskillman.com/) / [`GSNCodes/Image_Overlaying_Using_Perspective_Transform`](https://github.com/GSNCodes/Image_Overlaying_Using_Perspective_Transform) | 自动检测纸张边缘 + Homography 透视变换 + 闪烁/滑动叠图对比，**教练层防幻觉的核心基石** | 开源 / OpenCV.js 端侧零成本 |
| **8. 手绘线条与画板渲染** | [`rough-stuff/rough`](https://github.com/rough-stuff/rough) / [`steveruizok/perfect-freehand`](https://github.com/steveruizok/perfect-freehand) | `rough.js` 生成自然铅笔辅助线；`perfect-freehand` 实现媲美原生 App 的压感手绘笔迹（用于屏幕内跟画与笔触打分） | MIT / 前端直接引入 |

---

## 3. 重新梳理的可落地产品 Spec v2.0

### 3.1 产品定位（聚焦、锋利、可验证）
- **一句话定位**：**把任何照片变成「端侧结构课 + 真实调色课」，并用「透视叠图 + AI 教练」精确指出你哪里画歪了。**
- **差异化公式**：
  - 对比 **Simply Draw**：我们支持**画你自己的照片**（猫/伴侣/偶像），且端侧基础功能永久免费，不设"画完一条鱼就弹窗"的恶评坑；
  - 对比 **Sketch Steps**：我们用**端侧零成本引擎**打破高价周订，且提供**透视叠图 + AI 批改**，不只是发几张步骤图；
  - 对比 **ArtWorkout**：我们同时打通**真纸笔外画（拍照透视纠错）**和**屏幕/iPad 描线练习**，不仅教"描得像"，还教 Loomis 结构与水彩明度混色。

### 3.2 产品形态与平台策略
1. **阶段一（W1–W4）：Web PWA 优先（桌面 + 手机/iPad 浏览器即开即用）**
   - 原因：零审核周期、TikTok/Reddit 链接点开即用（极大提升转化率）、支持 Stripe 网页收款（无 30% 苹果税）、可直接复用为后续 Meta Ads 的 Web-to-App 落地页。
2. **阶段二（W5–W8）：iOS / iPadOS 原生壳（Capacitor / SwiftUI 混编）优先上架**
   - 原因：欧美绘画付费意愿最高人群集中在 iPhone/iPad（特别是 Apple Pencil 用户），补齐 AR 摄像头投影描图（低成本高传播功能）与 Apple Pencil 压感练习。
3. **阶段三（W9+）：Android 上架**，吃全球长尾下载与 ASO。

### 3.3 核心功能闭环（三层架构重构）

```
【L1 免费获客层 · 100% 端侧运行 · 边际成本 $0 · 照片不出设备】
1. 素描结构引擎（人脸）：
   MediaPipe FaceLandmarker (478点 + 4×4 3D 变换矩阵)
   → 精确 3D Loomis 球体 + 侧面平面 + 三庭五眼虚实对比（8 步完整教程）
   → 量化报告："你的中庭偏长 4.2%、眼距略宽 3%"（极佳的社交分享卡片）
2. 通用写生/水彩前置引擎（支持人像/宠物/静物/风景）：
   端侧明度分层（3阶/5阶黑白灰 Value Map）
   + 简化色块湿画底图（Bilateral + 色块聚类）
   + 真实水彩调色配方（Kubelka-Munk 算法，点哪告诉你怎么调色）
   + 网格辅助 / 简易线稿预览

【L2 教练纠错层 · 留存与付费核心 · 单次成本 < $0.01】
3. "拍我的画" 透视叠图纠错（核心杀手锏）：
   用户拍下纸上作品 → 端侧 OpenCV.js 纸张/关键点 Homography 透视矫正
   → 生成「红蓝偏移叠图」（可滑动对比，100% 确定性指出哪画歪了）
   → 端侧算出比例/明度误差 → 调用 Gemini Flash 输出 3 条具体修改指令
   → 支持"改完再拍一次"，展示前后对比进度条（制造极强成就感）

【L3 高阶 AI 生成层 · 增值付费/积分消耗 · 单次成本 $0.05–$0.25】
4. 通用题材 AI 深度拆步（解决宠物/全身/动漫等非人脸结构）：
   基于 Paints-UNDO / 多阶段线稿锁定生成 6 步渐进手绘示范（铅笔/水彩/彩铅）
5. Procreate / 数绘分层导出（切 P5 iPad 玩家）：
   调用 NB3 或 Qwen-Image-Layered 拆出透明 RGBA 图层 + PSD/PNG 打包下载
```

### 3.4 重构后的定价体系与单位经济

**核心原则：绝不为带持续云端成本的功能提供低价买断！**

| 档位 | 定价 | 包含权益 | 商业角色 | 预估毛利率 |
|---|---|---|---|---|
| **Free（免费版）** | **$0** | 端侧人像 Loomis 8 步结构、基础明度图、每月 3 次「红蓝叠图+AI 教练批改」、每月 1 次 AI 深度拆步 | **评分武器 + 口碑裂变**（彻底杜绝 1 星差评） | 边际成本 < $0.15/月活跃免费用户 |
| **Pro Annual（主力年订）** | **$49.99/年**（早鸟/测验漏斗 **$39.99/年**，含 7 天免费试用） | 无限次端侧结构/明度/全品牌水彩调色配方、无限次透视叠图、**每月 60 次 AI 教练批改 + 20 次 AI 深度拆步/分层导出**、成长档案 | **核心现金流 & 支撑未来买量**（年 LTV 可覆盖 $15–$30 CAC） | **> 85%**（即使用满额度，单月 API 成本约 $1.5–$2.5，年成本 < $10） |
| **Pro Monthly（价格锚）** | **$9.99/月** | 同 Pro Annual 权益 | 衬托年订性价比（年订仅相当于 $3.33–$4.16/月） | > 80% |
| **云端积分包（按需）** | **$4.99 / 30 积分** | 1 积分 = 1 次 AI 批改；3 积分 = 1 次 AI 深度拆步/Procreate 分层导出（永不过期） | 承接反感订阅的轻度兴趣用户 | > 85% |
| **端侧工具买断（可选）** | **$19.99 一次性** | 仅解锁**纯端侧离线功能**（全部颜料品牌库、无限高清 PNG/SVG 导出、无限制透视叠图对比），**不含云端 AI 额度** | 满足反订阅人群，且**零长期服务器风险** | **~100%**（除渠道抽成外零成本） |

---

## 4. 可落地的 6 周 MVP 执行路线图（单人 + AI 编程栈）

> **策略**：不追求大而全，前 2 周就把能发 TikTok/Reddit 的「最小可分享闭环」推上线，用真实用户反馈决定第 3–6 周的投入。

| 阶段 | 核心交付 | 关键技术栈 | 验收标准（Go / No-Go） |
|---|---|---|---|
| **W1：端侧引擎升级** | 升级现有单文件 HTML 原型为 Next.js/Vite PWA：<br>1. 接入 MediaPipe `facialTransformationMatrixes` 精确 3D 姿态；<br>2. 扩展到完整 8 步 Loomis + 量化长相特征分享卡；<br>3. 增加移动端响应式与国内 CDN/模型镜像回退 | Vite/React 或 Next.js + MediaPipe Tasks Vision + rough.js | 上传正脸/3/4 侧脸照 2 秒出 8 步教程；侧脸 45° 内姿态不飘；能一键生成带数据标签的分享图 |
| **W2：水彩工具 + 透视叠图纠错 v0** | 1. 移植端侧明度分层（3/5 阶）+ 简化色块 + 基础水彩混色提示；<br>2. 上线「拍我的画」OpenCV.js 四角/双点透视矫正 + 红蓝叠图滑动对比；<br>3. 接通 Gemini Flash 输出 3 条具体修改建议 | OpenCV.js + Canvas 算法 + Gemini 2.5 Flash API（经边缘函数转发） | 拿纸画一张歪的脸 → 手机拍下 → 自动拉正叠图一眼看出哪歪了 + 给出 3 条非客套修改建议，单次成本 ≤ $0.01 |
| **W3：账号、支付与 AI 深度拆步** | 1. 接入 Supabase（Auth + 匿名事件埋点）+ Stripe（网页订阅+积分包）；<br>2. 接入宠物/通用题材的 AI 深度拆步（测试 Paints-UNDO / fal.ai 管线，单套成本压到 ≤ $0.25）；<br>3. 上线免费额度控制 | Supabase + Stripe + fal.ai / Modal | 完整跑通：免费体验 → 额度用尽 → 付费订阅/买积分 → 解锁高级拆步与批改 |
| **W4：冷启动引流与验证（关键周）** | 1. 在 Reddit（r/learnart, r/watercolor）、Product Hunt、小红书发布免费工具贴；<br>2. TikTok / Reels / 小红书日更 1–2 条短视频（"AI 红蓝叠图批改我画翻车的自拍"、"照片 3 秒生成 Loomis 结构"）；<br>3. 收集前 500 个真实用户行为与卡点数据 | 短视频剪辑 + PostHog 匿名埋点 | **核心验证指标**：首周获取 ≥ 1,000 UV；上传分析完成率 ≥ 40%；「拍我的画」使用率 ≥ 15%；出现首批自然付费用户 |
| **W5–W6：iOS/iPad 打包与增长闭环** | 若 W4 验证通过：<br>1. Capacitor 打包 iOS/iPad 版 + 接入 RevenueCat + 上架 App Store；<br>2. 加入 AR 摄像头投影描图模式（放大 TikTok 视觉传播）；<br>3. 上线「7 天零基础人像打卡」课程路径与对比进步墙 | Capacitor / SwiftUI + RevenueCat + ARKit/WebRTC | 达成 **1,000+ MAU、D7 留存 ≥ 20%、免费→付费转化 ≥ 2.5%**，则进入规模化投放（Meta Web-to-App 测验漏斗） |

---

## 5. 合规与核心风险防线

1. **隐私与未成年人合规（COPPA / GDPR）**：
   - 端侧默认不上传用户人脸原图，界面显著标注「照片仅在本地设备处理」——这既是合规护盾，也是核心信任卖点。
   - 上传至云端批改/拆步的图片采用 **处理完即焚（1 小时自动清理）** 策略，除非用户主动开启「保存我的成长对比记录」。
   - 初期聚焦 **成人兴趣者（18+）与严肃初学者**，暂不主动面向 13 岁以下儿童推广，规避 COPPA 严苛审查。
2. **肖像权与深伪风险**：
   - 不内置任何明星/IP 版权照片库，所有示例均使用开源 CC0 肖像或 3D 渲染头像。
   - 社区/分享功能仅允许分享「结构线稿、比例偏差图、用户自己的手绘作品」，默认不公开原照片。
3. **单人产能红线**：
   - 前 6 周死磕 **「铅笔人像结构 + 水彩明度混色 + 拍照透视叠图纠错」** 三个高感知核心点；
   - 暂缓：油画/丙烯、完整社区广场、模型微调、B2B 画室版（等 MRR 破 $10K 后再评估）。
