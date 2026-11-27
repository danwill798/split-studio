# Split Studio（分屏工坊）v1.0.0 桌面版

批量制作 **9:16 竖屏上下分屏 / 多格分屏 / 画中画 / 文字卡片 / 动态贴纸** 短视频的免费开源桌面工具，支持 Windows 与 macOS。

---

## 📥 懒人直接下载（无需安装开发环境）

前往 GitHub Releases 页面下载对应电脑的安装包：  
👉 **[点击前往 Releases 下载页面](https://github.com/danwill798/split-studio/releases)**

| 系统平台 | 推荐下载文件 | 说明 |
| :--- | :--- | :--- |
| **Windows 10 / 11 (64位)** | `Split-Studio-1.0.0-win-x64-Setup.exe` | 标准安装版，自动创建桌面快捷方式（推荐） |
| **Windows 便携免安装** | `Split-Studio-1.0.0-win-x64.zip` | 解压后直接双击 `Split Studio.exe` 运行 |
| **macOS (Apple Silicon M1/M2/M3/M4)** | `Split-Studio-1.0.0-mac-arm64.dmg` | 打开后拖入 `Applications（应用程序）` |
| **macOS (Intel 芯片)** | `Split-Studio-1.0.0-mac-x64.dmg` | 打开后拖入 `Applications（应用程序）` |

---

## 🚀 三步快速上手（小白开箱即用）

1. **下载并打开软件**：安装后双击打开 **Split Studio**。
2. **首次一键配置视频引擎**：
   - 第一次打开如果电脑里没有安装 FFmpeg，软件会自动弹出提示框，点击 **「一键自动下载并安装（推荐）」**，等待下载完成即可，全程自动配置无需手动折腾。
   - 如果你电脑里原本已经装过 FFmpeg，软件会自动识别跳过。
3. **导入素材开始批量剪辑**：支持拖入视频/图片文件夹、Excel/CSV 批量导入文案、实时预览并一键批量导出成片（Windows 自动调用 NVIDIA NVENC 硬解加速，macOS 自动调用 Apple VideoToolbox 硬件加速）。

---

## 🛡️ 首次打开遇到系统安全提示怎么办？

本软件为免费开源工具，暂未购买昂贵的商业代码签名证书，首次打开可能触发系统默认拦截提示，按下面操作放行一次即可：

- **Windows 提示「Windows 已保护你的电脑」**：
  点击弹窗里的 **「更多信息」** → 点击 **「仍要运行」**。
- **macOS 提示「已损坏，无法打开」或「无法验证开发者」**：
  把 `Split Studio.app` 拖入「应用程序」后，打开系统 **终端 (Terminal)**，复制粘贴下面这行命令并回车（输入密码时不显示字符，输完直接回车）：
  ```bash
  xattr -cr "/Applications/Split Studio.app"
  ```

---

## 🔒 隐私与开源协议

- **完全本地运行**：所有工程配置、视频素材、渲染合成均在你的本机完成，不会上传任何业务数据或视频文件。
- **开源协议**：本项目自身代码基于 [MIT License](LICENSE) 开源；桌面轻量版已移除 Remotion 运行时依赖，也不在安装包内捆绑 FFmpeg 二进制文件（由用户本机已有或通过首次向导自行下载外部开源构建版本）。更多第三方组件声明见安装目录下的 `THIRD-PARTY-LICENSES.txt`。
