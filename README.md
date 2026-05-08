# AI Doro 桌宠

基于 Electron 的 Windows 桌面宠物，形象参考 Doro 桃乐丝风格；支持透明窗口、托盘、定时提醒、本地 **Ollama** 对话等。

## 注意：系统功能有待完善

## 功能概览

- 透明无边框窗口，穿透 / 交互切换（托盘或快捷键）
- 系统托盘：层级、缩放、透明度、夜间略暗、窗口位置记忆
- 模式：日常 / 工作（安静）/ 游戏（隐藏）/ 摸鱼（多互动）
- 定时提醒（喝水、休息、番茄钟），托盘图标显示倒计时摘要
- **AI 对话**：仅对接本地 [Ollama](https://ollama.com)，无需云端 API Key
- 配置与用户数据写在 `%APPDATA%\AI_Doro`，避免占用安装目录

## 环境要求

- **Node.js** 18+（推荐 LTS）
- **Windows 10 / 11**
- 对话功能需要本机安装并运行 **Ollama**，并拉取模型，例如：

  ```bash
  ollama pull llama3.2
  ```

## 安装与运行

```bash
git clone <你的仓库地址>
cd ai-doro-pet
npm install
npm start
```

首次启动会通过 `npx` 下载 Electron（写入 npm 缓存）；若遇显卡/兼容问题可尝试：

```bash
npm run start:safe
```

### Electron 本地安装失败时（可选）

关闭所有 Electron 进程后执行：

```bash
npm run electron:reinstall
```

或在纯英文路径下重新克隆项目后再 `npm install`。

## 使用说明

1. 启动后桌宠出现；默认 **鼠标穿透**，通过 **托盘菜单** 切换为可拖拽、可点击。
2. **快捷键**（可在配置文件中修改 `interactionHotkey`，默认 `Ctrl+Shift+D`）：切换穿透 / 交互。
3. **托盘 → AI 对话（Ollama）**：打开对话窗口；默认连接 `http://127.0.0.1:11434`，模型名可在窗口内修改。
4. 立绘：将 `doro.png` 放在 `resources/` 下，或在交互模式下对宠物 **右键** 选择图片。

## 项目结构

```
ai-doro-pet/
├── package.json
├── package-lock.json
├── .gitignore
├── README.md
├── resources/           # 可选：doro.png、tray.png、PLACE_DORO_HERE.txt
└── src/
    ├── main.js          # Electron 主进程、托盘、IPC
    ├── preload.js       # 宠物窗口预加载
    ├── chat-preload.js  # 对话窗口预加载
    ├── paths.js         # 用户数据目录
    ├── reminders.js     # 定时提醒逻辑
    ├── ai/
    │   ├── persona.js   # Doro 人设（系统提示）
    │   └── providers.js # Ollama 调用
    ├── chat/            # 对话窗口页面（HTML/CSS/JS）
    └── renderer/        # 宠物渲染页面
```

## 配置

配置文件路径：

`%APPDATA%\AI_Doro\config.json`

常用字段示例：`scale`、`opacity`、`clickThrough`、`ollamaBaseUrl`、`ollamaModel`、`aiMirrorBubbleMaxChars`（对话摘要同步到宠物气泡的字数，0 为关闭）等。

可通过托盘 **导出 / 导入配置** 备份与恢复。

## 提交到 Git 的建议

**建议纳入版本库：** `package.json`、`package-lock.json`、`.gitignore`、`src/`、`resources/` 下说明与占位文件（若不含个人隐私或大体积素材）。

**勿提交：** `node_modules/`、`dist/`、`release/`、`*.log`、`.env`、`api.txt` 及任何含密钥的文件。

## 开源协议

MIT（见 `package.json` 中 `license` 字段；如需正式许可证文本可自行补充 `LICENSE` 文件）。

## 致谢

- 角色灵感来自社区熟知的 Doro / Nikke 桃乐丝梗形象；本项目为同人向桌面工具，与官方无关。
- [Electron](https://www.electronjs.org/) · [Ollama](https://ollama.com/)
