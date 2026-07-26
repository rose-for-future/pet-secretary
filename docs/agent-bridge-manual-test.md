# 桌面助手 × Agent 桥接验收

## 契约指纹

两仓库中的同名 fixture 必须字节一致：

```text
bridge-capture-v1.json
43fe6dab205be77f6a270a8cefbf6c2c2fa7ae97a7e1df14620164880464866d

bridge-snapshot-v1.json
159801446f6b33eb3b87754ae81ee9b304e272c99973d4948e4f121bcfd7313b
```

复核命令：

```bash
shasum -a 256 \
  /Users/lixudong/work/自制agent/tests/fixtures/bridge-*-v1.json \
  /Users/lixudong/work/桌面助手/src/shared/fixtures/bridge-*-v1.json
```

## 启动

终端一：

```bash
cd /Users/lixudong/work/自制agent
.venv/bin/python -m agent.cli --web
```

终端二：

```bash
cd /Users/lixudong/work/桌面助手
npm run dev
```

桌面助手默认连接
`http://127.0.0.1:8765/api/v1/bridge`。需要换端口时设置
`AGENT_BRIDGE_URL`，该地址只由主进程读取，不暴露给渲染层。

## 在线流程

1. 打开待办窗右上角的 `Agent`。
2. 粘贴：
   `我最近想系统了解桌面助手和自制 Agent 的协作，并准备一份连接方案。`
3. 保持隐私级别为“仅自己”，点击“安全提交”。
4. 确认提示先区分“已安全保存在本机”与“Agent 已接收”，正文仅在落入
   本机 outbox 后清空。
5. 确认“最近提交”从“等待处理/处理中”变为“已处理”或显示明确失败码。
6. 若出现候选记忆，点击“确认”或“拒绝”；候选不能自动进入长期记忆。
7. 若出现准备项，点击“已完成”或“忽略”；桥接层不得自动执行准备项。
8. 打开一个待办详情，点击“交给 Agent”，确认 capture 带
   `task-detail` 来源且仅包含当前明确选择的待办。

## 语音记忆闭环

1. 保持 Agent 在线，开始一次新语音会话。
2. 对桌面助手说：`我喜欢简洁直接的回答。`
3. 等桌面助手完整回答后停止语音，打开 Agent 面板并刷新。
4. 确认最近提交中出现一个 `conversation.turn`，其来源为
   `voice-turn`，正文严格包含 `userText` 和 `assistantText`。
5. 确认出现的画像仍是候选状态；点击“确认”后再开始下一次语音会话。
6. 询问一个与回答风格有关的问题，确认语音或文字大脑会自然采用简洁风格，
   但不会主动逐条复述画像。
7. 说话后在桌面助手回答完之前打断，确认没有生成这一个未完成轮次的
   `conversation.turn`。
8. 检查 outbox 与 Agent 数据，确认只保存文字转写，不保存 PCM、WAV
   或其他原始音频。

## 离线与幂等流程

1. 停止 Agent。
2. 再提交一条内容，确认界面显示“已安全保存在本机”，并且
   `agent-bridge-outbox.json` 中恰有该 capture。
3. 重启 Agent，打开 Agent 面板并点击“刷新 / 重试”。
4. 确认该 capture 只被接收一次，outbox 中对应项被移除。
5. 使用同一 capture id、不同正文请求 `POST /captures`，确认返回
   `409 CAPTURE_ID_CONFLICT` 且不会自动重试。
6. Agent 离线时继续进行一次完整语音问答，确认聊天仍正常，且
   `conversation.turn` 留在 outbox；重启 Agent 后确认它只被接收一次。
7. Agent 已有成功加载的画像后令 Agent 离线，再开始新对话，确认桌面助手
   继续使用最后一次成功缓存，不把离线错误播报给用户。

## 隐私与边界

- 手工粘贴和待办详情只有点击“安全提交”或“交给 Agent”才产生 capture；
  语音对话则仅在助手完整回答后自动产生 `conversation.turn`。
- Agent 日志不出现 capture 正文和本机文件路径。
- 非 loopback `Host` 或 `Origin` 返回 `403 LOOPBACK_REQUIRED`。
- 非 JSON 请求返回 `415 JSON_REQUIRED`；超过 32 KiB 返回 `413`。
- Electron outbox 可能包含用户明确手工提交的内容，以及已完成语音轮次的
  用户/助手文字转写；不包含原始音频。
- Agent 的提取提示明确规定 `assistantText` 只能作为上下文，不能成为用户
  画像证据。
- `/context` 最多返回 4096 字节且只包含已确认记忆，不包含候选记忆。
- `/Users/lixudong/work/每日自我剖析/agent-memory` 下没有新增文件。
- 桌面助手仓库中不存在第二套 `agent-memory-service/`。

## 自动回归

Agent：

```bash
cd /Users/lixudong/work/自制agent
.venv/bin/python -m pytest -q
```

桌面助手：

```bash
cd /Users/lixudong/work/桌面助手
npm run typecheck
npm test -- --no-cache
npm run build
```
