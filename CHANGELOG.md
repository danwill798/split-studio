# 更新日志 (Changelog)

All notable changes to **Split Studio（分屏工坊）** are documented in this file.

---

## v1.1.1 (2026-12-12)

### 🚀 性能与渲染修复
- **透明静帧自动紧致裁剪与队列预热 (`png-trim`)**：自动裁剪卡片与水印全画幅透明 PNG 的空白边缘并缓存紧致包围盒坐标，搭配渲染队列提前预热后续待导出任务的静帧与水印，大幅减少 FFmpeg 逐帧像素混合耗时。
- **FFmpeg 实时进度解析与参数调优**：同步切换标准 `-progress pipe:1` (`out_time_us=`) 与 `stderr` 双路解析，修复部分编码下导出进度显示滞后问题；同步更新默认 3 路并发与多处画质/编码稳定性细节。
- **修复水印与卡片渲染细节**：同步更新 `WatermarkOverlay` 画布尺寸透传、主视频轮播分配策略与预览/检查器联动交互修复。

### ✨ 新增功能
- **AI 本地离线人物性别识别**：新增 `@mediapipe/tasks-vision` + `onnxruntime-web` (`genderage.onnx`) 离线人物性别判定及 `/api/media-gender` 持久化缓存与人工纠错优先机制。
- **新增圣诞及点赞主题贴纸素材**：扩充圣诞花环、金星、礼盒横条与动态点赞角标贴纸；保持轻量化无内置字体包，安装包体积更加紧凑。

---

## v1.1.0 (2026-12-02)

### 🐛 问题修复
- **修复 GPU 硬解导出毛玻璃背景左灰右绿花屏问题**：修复在启用 `h264_nvenc` + `-hwaccel cuda` 硬件解码导出时，半平面 `nv12` 像素格式直接进入 `boxblur=6:2` 导致色度平面损坏（左半屏幕发灰、右半屏幕荧光绿）的 Bug；在 `duet` 与 `gridWindow` 毛玻璃背景下采样裁剪后先行转为平面 `yuv420p` 再执行模糊，确保预览与成片效果 100% 一致且零额外性能损耗。
- **修复多处画布与排版细节**：
  - 文本自适应高度卡片的拖拽与选区精准跟随可见文本框；
  - 导出名称自动剥离日期与频道前缀（如 `261125_YTB041_`）及制作后缀，优化批量命名整洁度。

### ✨ 新增与增强功能
- **AI 离线智能人脸构图（Face Framing）**：内置离线 `@mediapipe/tasks-vision` BlazeFace 模型与 WASM 运行时，支持单任务/全页批量自动识别人物面部并计算最优裁剪焦点与缩放倍率，自动避让标题卡遮挡。
- **自由切割多格视窗模式（Grid Window）与纯色背景**：
  - `duet` 对播新增全画幅**纯色背景**模式（支持取色器与快捷色板），预览与 FFmpeg 导出无缝一致；
  - `grid` 多格矩阵支持自定义视窗高度/Y 偏移，四周背景支持主视频毛玻璃或纯色填充。
- **个人本地素材库与覆层组合模板（Layer Groups）**：
  - 贴纸抽屉新增「我的素材」，支持挂载本地常用文件夹与单个透明贴纸/角标，全工程持久化共享；
  - 支持将常用多层覆层保存为组合模板，跨任务一键插入复用；
  - 右侧属性检查器重构为「排版 / 素材 / 覆层 / 水印」模块化面板，支持任务审核网格视图与画布视口缩放条。
- **导出画质档位与编码速度均衡**：优化 NVENC 与 libx264 的 2 秒 GOP、Lookahead、Multipass QRes 与 Bicubic 缩放参数。
- **本地 MCP 外部 AI 控制接口（默认关闭，按需开启）**：支持在设置中一键启停本机 `127.0.0.1` HTTP `/mcp` 与 `stdio` 协议（含任务增删改、离线 Fluent Emoji 插入、去重拼图预览审图、SSE 实时热刷新等 16 项结构化工具）。

### 🛡️ 安全加固与依赖升级
- 修复构建/打包依赖安全公告：`terser` 源码泄露风险（moderate）与 `tar` 符号链接/PAX 解析漏洞（high）；运行时依赖（`app/`）保持 **0 已知漏洞**。
- Electron 窗口安全加固：开启渲染进程 `sandbox: true`，并拦截意外弹窗（`setWindowOpenHandler -> deny`）。
- 后端与 MCP 安全校验：
  - `/media` 与 `/api/fs/exclude-file` 强制校验安全媒体文件后缀与正则文件类型，阻断非媒体任意文件读写/移动；
  - 新增本地 MCP 批量请求上限（单批 ≤ 50）、批量贴纸上限（≤ 500）、拼图格数上限（≤ 60）、原型污染字段清洗（`__proto__`/`constructor`/`prototype`）、贴纸/输出目录 UNC 路径拦截、FFmpeg 二进制路径白名单校验，以及 `stdio` 转发仅限 loopback 本机地址；
  - 第三方 Iconify SVG 与本地 SVG 均执行严格标签/事件清洗与 `Content-Security-Policy` 沙箱隔离。

---

## v1.0.0 (2026-11-28)

- 首次发布 **Split Studio（分屏工坊）** 跨平台轻量级桌面正式版（支持 Windows NSIS 安装包 / 绿色免安装 ZIP 与 macOS Apple Silicon / Intel DMG）。
- 支持 6 种竖屏分屏版式（`single` / `split2` / `split3` / `duet` / `pip` / `grid`）、批量表格导入导出、副视频物理排除与候补轮换、文字/WA 卡片富文本样式与全局水印、NVIDIA NVENC / Apple VideoToolbox 硬件加速，以及首次启动一键安装配置 FFmpeg 向导。
