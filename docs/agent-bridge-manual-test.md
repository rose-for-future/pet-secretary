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

## 离线与幂等流程

1. 停止 Agent。
2. 再提交一条内容，确认界面显示“已安全保存在本机”，并且
   `agent-bridge-outbox.json` 中恰有该 capture。
3. 重启 Agent，打开 Agent 面板并点击“刷新 / 重试”。
4. 确认该 capture 只被接收一次，outbox 中对应项被移除。
5. 使用同一 capture id、不同正文请求 `POST /captures`，确认返回
   `409 CAPTURE_ID_CONFLICT` 且不会自动重试。

## 隐私与边界

- 未点击“安全提交”或“交给 Agent”时不产生 capture。
- Agent 日志不出现 capture 正文和本机文件路径。
- 非 loopback `Host` 或 `Origin` 返回 `403 LOOPBACK_REQUIRED`。
- 非 JSON 请求返回 `415 JSON_REQUIRED`；超过 32 KiB 返回 `413`。
- Electron outbox 只包含用户明确提交的内容。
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
