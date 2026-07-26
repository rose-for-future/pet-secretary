# 喵秘书 · 桌面宠物秘书 (Pet Secretary)

一只浮在桌面右下角的灰白英短猫，**单击它就能用语音聊天、建/查/删提醒**。听懂中文口语、到点主动提醒你，安静时就在桌面卖萌。

> macOS / Windows 桌面应用，基于 Electron。

## 功能

- **桌宠**：透明置顶小窗，播放猫的帧动画，可拖动。单击 = 开/关一次语音对话。
- **端到端语音**：接通义千问 Qwen-Omni-Realtime，自带语音活动检测，听、想、说一条连接搞定。
- **本地提醒引擎**：全本地、离线、免费。中文自然语言时间解析（「明天8点半提前20分钟」），到点用系统 TTS 主动播报，断网也响。
- **待办清单**：纯列表 + 详情（完成/推迟/删除），也支持一个轻量「＋」手动加一条。
- **同名区分**：待办带序号，语音可以说「删第2条」精准操作。
- **Agent 长期记忆**：完整的一问一答会自动写入本机 Agent 的耐久队列；Agent 只从用户原话提取候选画像，经确认后会在后续语音和文字对话中按需使用。

## 技术栈

Electron + electron-vite + TypeScript；提醒引擎 chrono-node（中文时间解析）+ Luxon（时区换算）；语音走 DashScope Qwen-Omni-Realtime WebSocket。

## 本地运行

```bash
npm install
npm run dev          # 启动（开发模式）
npm run typecheck    # 类型检查
npm test             # 单元测试
npm run build        # 打包产物
```

### 配置 API Key

语音功能需要 DashScope（通义千问）API Key。在应用数据目录下放一个 `secrets.json`（**不进仓库**）：

- macOS：`~/Library/Application Support/pet-secretary/secrets.json`

```json
{ "dashscopeApiKey": "你的 DashScope Key" }
```

提醒引擎本身全本地、不需要任何 Key。

### 连接本机 Agent

桌面助手默认连接
`http://127.0.0.1:8765/api/v1/bridge`，可用 `AGENT_BRIDGE_URL`
覆盖。Agent 离线不会阻塞语音聊天：完整对话会先进入本机 outbox，
等待后续重试。

每个已完成的语音轮次只保存用户与助手的文字转写，不保存原始音频；
被打断或内容为空的轮次不会提交。Agent 只把用户原话作为画像证据，
新提取内容仍是候选，需确认后才能成为长期记忆。桌面助手预取最多
4 KiB 已确认记忆并保留最后一次成功结果，因此每轮对话不增加一次
Agent 网络等待。

详细验收步骤见
[`docs/agent-bridge-manual-test.md`](docs/agent-bridge-manual-test.md)。

## 目录结构

- `src/main/` — 主进程：窗口/托盘/IPC、语音会话（`omni.ts`）、本地提醒引擎（`store` / `task-service` / `reminder-engine`）、Agent 桥接与记忆缓存
- `src/renderer/` — 桌宠窗（`pet.*`）与待办清单窗（`note.ts` / `index.html`）
- `src/shared/` — 类型、preload 契约、时间换算、中文时间解析、标题匹配

## 许可证

私人项目，暂未声明开源许可证。
