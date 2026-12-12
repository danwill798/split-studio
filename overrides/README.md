<div align="center">

<img src="build/icon.png" width="96" alt="Split Studio Logo" />

# Split Studio（分屏工坊）

**免费开源的 9:16 竖屏批量分屏短视频合成与硬件加速渲染桌面工具**

[![Release](https://img.shields.io/github/v/release/danwill798/split-studio?label=Latest%20Release&color=38bdf8)](https://github.com/danwill798/split-studio/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-6366f1)](https://github.com/danwill798/split-studio/releases)
[![License](https://img.shields.io/badge/License-MIT-10b981)](LICENSE)

[📥 立即下载安装包](https://github.com/danwill798/split-studio/releases) · [📝 更新日志 (v1.1.2)](CHANGELOG.md) · [📖 详细使用说明书](docs/USER_GUIDE.md) · [🛡️ 首次运行放行指南](#-首次打开遇到系统安全提示怎么办)

</div>

---

## ✨ 软件简介

**Split Studio（分屏工坊）** 是一款专为竖屏短视频批量生产打造的本地桌面工具，支持 **Windows** 与 **macOS（Apple Silicon / Intel）**。无需部署 Node.js 或命令行环境，安装即可使用；一次可同时编排几十到上百个分屏视频任务，实时所见即所得预览，并调用显卡硬件加速极速批量导出。

### 🌟 核心亮点

- 🎬 **6 种竖屏分屏版式**
  - **单屏 (`single`)**、**上下双屏 (`split2`)**、**左右对播 (`duet`)**、**三屏 (`split3`)**、**多格矩阵 (`grid`)**、**画中画小窗 (`pip`)**。
  - 每个素材槽位均同时支持 **视频（MP4 / MOV / MKV 等）与图片（JPG / PNG / WebP 等）**，分界线位置与画面取景可直接在预览画布拖拽微调。
- ⚡ **批量表格式生产力**
  - 支持将素材文件夹直接拖入软件快速建任务，或拖放到指定画面窗口精准替换素材。
  - 内置**随机素材池**与轮播填充，支持 **Excel / CSV / TSV** 批量导入导出、多列粘贴与全局查找替换。
  - **🚫 副视频一键排除**：预览时遇到不合适素材，一键将原文件物理移至当前目录下的 `已排除/` 文件夹（防同名覆盖），素材池永久清洗防重入并自动候补换新，绝不误删原片。
- 🎨 **丰富的覆层、贴纸、AI 智能构图与可复用预设**
  - **文字卡片 & WA 邀约卡**：支持富文本颜色高亮、描边、阴影、背景胶囊与自动缩字适配，支持中缝锚定或绝对坐标定位。
  - **AI 离线智能人脸构图**：内置离线 BlazeFace 人脸检测模型，支持一键批量将主/副视频人物对齐到最佳构图并自动避让标题卡。
  - **背景模式与多格视窗**：对播与多格矩阵均支持主/副视频毛玻璃或自定义**纯色背景**。
  - **个人素材库与组合模板**：支持挂载常用本地贴纸/角标文件夹、保存多层覆层组合模板、内置离线 Fluent Emoji、微软 Fluent 官方透明动图（MIT）与 Iconify 免署名开源图标，以及图片/文字全局水印。
  - **可选本地 MCP AI 控制接口**：设置中默认关闭，按需开启后可供外部 AI 协同读写任务、拼图审图与实时热刷新。
- 🚀 **硬件加速与后台静默导出**
  - Windows 支持 **NVIDIA NVENC (`h264_nvenc`)**，macOS 支持 **Apple VideoToolbox (`h264_videotoolbox`)**，硬件不可用时自动平滑回退至 CPU `libx264`。
  - 提供 **后台静默模式**（低进程优先级 + 限核，前台办公看网页不卡顿）与 **全力极速模式**，支持 1~4 路并发渲染、按日期自动建文件夹归档与自动编号命名。
- 🔒 **100% 本地优先，隐私无忧**
  - 所有工程配置、素材探测与视频合成均在本地电脑完成，绝不向外部服务器上传您的视频素材或业务文案。

---

## 📥 下载安装（无需编程环境）

前往 GitHub Releases 页面下载对应系统的安装包：  
👉 **[https://github.com/danwill798/split-studio/releases](https://github.com/danwill798/split-studio/releases)**

| 适用系统 | 推荐下载文件 | 说明 |
| :--- | :--- | :--- |
| **Windows 10 / 11 (64位)** | `Split-Studio-*-win-x64-Setup.exe` | 标准安装版，自动创建桌面快捷方式（**推荐小白使用**） |
| **Windows 绿色免安装** | `Split-Studio-*-win-x64.zip` | 解压后直接双击 `Split Studio.exe` 运行 |
| **macOS (M1 / M2 / M3 / M4)** | `Split-Studio-*-mac-arm64.dmg` | 打开后拖入 `Applications（应用程序）` |
| **macOS (Intel 芯片)** | `Split-Studio-*-mac-x64.dmg` | 打开后拖入 `Applications（应用程序）` |

---

## 🚀 三步快速上手

1. **安装并启动**：下载对应安装包完成安装，双击打开 **Split Studio**。
2. **首次一键配置 FFmpeg 引擎**：
   - 为保持安装包轻巧，安装包内未捆绑 FFmpeg 二进制文件。
   - 首次打开若本机未检测到 FFmpeg，软件会自动弹出配置向导：点击 **「一键自动下载并安装 FFmpeg（推荐）」**，等待下载校验完成即可直接使用（若电脑原本已安装过 FFmpeg，软件会自动识别并跳过此步）。
3. **编排并批量导出**：
   - 拖入主视频与副视频素材文件夹，或在左侧任务栏 / 批量表格管理任务；
   - 在中间画布调整分屏比例与文字卡片内容，确认预览效果；
   - 点击导出，选择画质档位（原画超清 / 高清标准 / 轻量极速）与性能模式即可批量生成成片。

> 📖 想了解全部功能细节、快捷键、批量表格导入、副视频排除与常见故障排查？请阅读完整手册：**[《Split Studio 详细使用说明书》](docs/USER_GUIDE.md)**。

---

## 🛡️ 首次打开遇到系统安全提示怎么办？

本项目为免费开源桌面工具，暂未购买商业代码签名证书，首次运行时系统可能会弹出默认安全提示，按以下方式放行一次即可：

- **Windows 提示「Windows 已保护你的电脑」(SmartScreen)**：
  点击弹窗中的 **「更多信息」** → 点击 **「仍要运行」**。
- **macOS 提示「已损坏，无法打开」或「无法验证开发者」**：
  将 `Split Studio.app` 拖入「应用程序」文件夹后，打开系统 **终端 (Terminal)** 执行一次以下命令（按提示输入开机密码后回车，输入时屏幕不显示字符）：
  ```bash
  xattr -cr "/Applications/Split Studio.app"
  ```

---

## 🛠️ 开发者构建说明（可选）

如果您希望从源码自行打包桌面端：

```bash
npm install
npm run build:app
# Windows 打包
npx electron-builder --win --config electron-builder.yml --publish never
# macOS 打包（需在 macOS 下执行）
npx electron-builder --mac --config electron-builder.yml --publish never
```

---

## 📄 开源协议与许可声明

- 本项目自身源代码基于 [MIT License](LICENSE) 开源。
- 桌面轻量版已移除 Remotion 运行时依赖，也不在安装包内捆绑 FFmpeg 二进制文件（由用户本机已有或通过首次启动向导自行拉取外部开源构建版本）。
- 内置字体及第三方开源组件许可详情请参阅安装目录下的 `THIRD-PARTY-LICENSES.txt` 与 `public/fonts/LICENSES`。
