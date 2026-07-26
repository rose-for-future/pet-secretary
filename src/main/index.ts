import { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, screen, session } from 'electron'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { execFile } from 'child_process'
import { getPersona, setOmniVoice, OMNI_VOICES } from '../shared/persona'
import { Store } from './store'
import { TaskService } from './task-service'
import { ReminderEngine } from './reminder-engine'
import type { AddTaskInput, ReminderPayload } from '../shared/api'
import type { Task, MemoryItem, RecurRule, Settings, PetSkin } from '../shared/types'
import { OmniSession } from './omni'
import { think } from './brain'
import { prewarm } from './doh'
import { handleTool, buildAddInput, formatTodoList, formatMemory, type ToolCtx } from './tool-handler'
import { claimsCompletion } from '../shared/reply-guard'
import { needsBrain } from '../shared/route'
import { networkHint } from '../shared/error-hint'
import { AgentOutbox } from './agent-outbox'
import { AgentBridge } from './agent-bridge'
import { registerAgentIpc } from './agent-ipc'
import { AgentMemoryContext } from './agent-memory-context'
import { VoiceTurnMemory } from './voice-turn-memory'

// stdout/stderr 的读端被关掉时（以管道方式后台启动、父进程退出、打包后无终端等），一次 console.log
// 写失败会抛 EPIPE；在回调里没人接就变成 uncaughtException 崩掉主进程。给两个流挂兜底：写日志失败就静默忽略。
process.stdout.on('error', () => { /* 忽略 EPIPE 等写日志失败，绝不让日志搞崩 app */ })
process.stderr.on('error', () => { /* 同上 */ })

// 退出竞态兜底：窗口销毁后仍在排队的定时器/IPC 回调可能访问已销毁对象，抛
// "Object has been destroyed"。没有处理器时 Electron 会为每次未捕获异常弹一个原生报错框
// （退出瞬间 80ms 跟随定时器多跳几次，就会连弹好几下）。这里兜底记录、绝不再弹框。
process.on('uncaughtException', (err) => { console.error('[uncaught]', err) })
process.on('unhandledRejection', (reason) => { console.error('[unhandledRejection]', reason) })

// 托盘图标：用 idle 帧缩放成的小猫脸（44x44，菜单栏可见）
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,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'

let mainWindow: BrowserWindow | null = null
let petWindow: BrowserWindow | null = null
let petDragging = false // 渲染层正在拖动猫 → 暂停跟随转头
let lookTimer: ReturnType<typeof setInterval> | null = null
let tray: Tray | null = null
let quitting = false // 退出流程已开始：让跟随定时器立刻收手，别再碰正在销毁的窗口

const store = new Store(app.getPath('userData'))
let service: TaskService
let engine: ReminderEngine
let memories: MemoryItem[] = [] // 关于用户的长期记忆（偏好/事实/习惯）
let agentBridge: AgentBridge
let agentMemoryContext: AgentMemoryContext
let voiceTurnMemory: VoiceTurnMemory

// 串行化持久化：避免并发 saveTasks 争用同一 .tmp 文件导致写坏或抛未捕获异常。
// 链上每段都带 .catch，故返回的 Promise 永不 reject —— await 与 void 调用都安全。
let persistChain: Promise<void> = Promise.resolve()
function persist(): Promise<void> {
  const next = persistChain
    .then(() => store.saveTasks(service.list()))
    .catch((err) => {
      console.error('保存任务失败:', err)
    })
  persistChain = next
  return next
}

let memoryChain: Promise<void> = Promise.resolve()
function persistMemories(): Promise<void> {
  const next = memoryChain.then(() => store.saveMemories(memories)).catch((err) => console.error('保存记忆失败:', err))
  memoryChain = next
  return next
}

/** 组装动作执行层（tool-handler）所需的依赖上下文：注入持久化与刷新副作用。 */
function toolCtx(): ToolCtx {
  return {
    service,
    memories,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    now: () => Date.now(),
    uuid: () => randomUUID(),
    onTasksChanged: async () => { await persist(); mainWindow?.webContents.send('note:refresh') },
    onMemoriesChanged: async () => { await persistMemories() }
  }
}

// 最近几轮对话（每次点猫开新会话时清空）——让大脑能"先问日期、你答了再接着办"这类多轮交互。
let convo: { role: 'user' | 'assistant'; content: string }[] = []
const CONVO_MAX = 8 // 只留最近 8 条，控制提示词长度
// 大脑刚抛出反问/澄清（如"上午还是晚上呀？"）、在等用户回答时为 true：
// 下一句即使没命中任务关键词也强制走大脑，否则像"晚上"这种答句会被误判成闲聊、把多轮交互打断。
let awaitingFollowup = false

/** 语音主驱动：拿到用户这句听写文字（带最近对话）→ 大脑判断 → 执行待办/记忆或说话。 */
async function handleUserUtterance(transcript: string): Promise<void> {
  const sess = omniSession
  if (!sess) return
  const text = transcript.trim()
  if (!text) return
  // 路由：纯闲聊（且大脑没在等澄清回答）→ Omni 端到端快聊，省掉一次文字大脑往返。
  // 含任务/记忆/时间信号、或正等澄清回答的，才走大脑（慢但能可靠执行）。
  if (!needsBrain(text) && !awaitingFollowup) {
    console.log('[route]', text, '-> 闲聊(端到端)')
    voiceTurnMemory.begin(text)
    sess.respondNatural()
    return
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const now = new Date().toLocaleString('zh-CN', { dateStyle: 'full', timeStyle: 'short' })
    const t0 = Date.now()
    const out = await think(app.getPath('userData'), text, {
      now,
      todoList: formatTodoList(service, tz),
      memory: formatMemory(memories),
      agentMemory: agentMemoryContext.current(),
      history: convo.slice()
    })
    console.log('[latency] brain.think', Date.now() - t0, 'ms')
    let spoken: string
    if (out.tool) {
      console.log('[brain]', text, '->', out.tool.name, JSON.stringify(out.tool.args))
      spoken = await handleTool(out.tool.name, out.tool.args, toolCtx())
      console.log('[brain] result', spoken)
    } else {
      // 真话底线（代码强制）：没调工具却声称"已设好/已删/清完了"的，一律拦下，不让假话出口。
      spoken = out.reply || '喵？'
      if (claimsCompletion(spoken)) {
        console.warn('[brain] 拦截未执行却声称完成的回复:', spoken)
        spoken = '诶，这条我刚才没真弄成喵…你再说一遍，我立刻帮你做～'
      } else {
        console.log('[brain]', text, '-> chat/反问')
      }
    }
    voiceTurnMemory.begin(text)
    sess.say(spoken)
    // 这句若是反问/澄清（含「？」），置位 → 下一句强制回大脑接上多轮；否则清掉、恢复正常路由。
    awaitingFollowup = spoken.includes('？') || spoken.includes('?')
    // 记进对话历史（含反问），下一句大脑才接得上
    convo.push({ role: 'user', content: text }, { role: 'assistant', content: spoken })
    if (convo.length > CONVO_MAX) convo = convo.slice(-CONVO_MAX)
  } catch (e) {
    console.error('[brain] error', e)
    const hint = networkHint(e)
    petWindow?.webContents.send('cat:text', hint) // 文字气泡：断网时语音多半也出不了声，先保证看得见
    omniSession?.say(hint)                         // 万一只是大脑这一跳挂了、Omni 还活着，也念出来
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 360,
    height: 600,
    show: false,
    frame: false,
    transparent: false,
    resizable: true,
    alwaysOnTop: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  // 窗口销毁后把引用清空，避免别处 mainWindow?.webContents 命中已销毁对象抛错。
  mainWindow.on('closed', () => { mainWindow = null })
}

function createTray(): void {
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL).resize({ width: 18, height: 18 })
  tray = new Tray(icon)
  if (process.platform === 'darwin') tray.setTitle('喵')
  tray.setToolTip('宠物秘书')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示/隐藏',
        click: () => {
          if (!mainWindow) return createWindow()
          mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show()
        }
      },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() }
    ])
  )
}

// 创建一个配好回调的 Omni 会话（voice:start 与换音色热重连共用，避免回调重复）。
function newOmniSession(): OmniSession {
  return new OmniSession(app.getPath('userData'), {
    onAudio: (b64) => petWindow?.webContents.send('cat:audio', b64),
    onCatText: (t) => {
      petWindow?.webContents.send('cat:text', t)
      void voiceTurnMemory.complete(t).catch((error) => {
        console.error('[agent-memory] capture failed', error)
      })
    },
    onInterrupt: () => {
      voiceTurnMemory.interrupt()
      petWindow?.webContents.send('cat:stop-audio')
    },
    onError: (m) => petWindow?.webContents.send('voice:error', m),
    // 主驱动：每说完一句，交给文字大脑判断/执行，再让猫说出真实结果。
    onUserText: (transcript) => { void handleUserUtterance(transcript) }
  }, agentMemoryContext.current())
}

// 对话中换音色：Omni 音色在连接时锁定，故用新音色热重连一次。麦克风不停（在渲染端），
// 新会话会缓存 pre-roll 音频直到连上，几乎无缝；新声从下一句猫说话起生效。
async function restartVoiceForVoiceChange(): Promise<void> {
  if (!omniSession) return // 没在对话：不重连，下次点猫说话自然用新音色
  voiceTurnMemory.interrupt()
  const old = omniSession
  const fresh = newOmniSession()
  omniSession = fresh // 立刻接管，新进来的 PCM 走它（未连上时自动缓存）
  try {
    await fresh.start()
  } catch (e) {
    if (omniSession === fresh) omniSession = null
    petWindow?.webContents.send('voice:error', networkHint(e))
  }
  old.close()
}

// 右键菜单选了新音色：改 persona、存进 settings、给猫冒泡反馈；对话中则热重连立刻生效。
async function changeVoice(voice: string): Promise<void> {
  if (!setOmniVoice(voice)) return
  currentSettings = { ...currentSettings, omniVoice: voice }
  await store.saveSettings(currentSettings)
  const live = !!omniSession
  petWindow?.webContents.send('cat:text', `音色换成 ${voice} 啦喵～${live ? '' : '下次说话生效'}`)
  await restartVoiceForVoiceChange()
}

async function changePetSkin(skin: PetSkin): Promise<void> {
  currentSettings = { ...currentSettings, petSkin: skin }
  await store.saveSettings(currentSettings)
  petWindow?.webContents.send('pet:skin', skin)
  petWindow?.webContents.send('pet:bubble', skin === 'dog' ? '换成小狗啦～' : '换回小猫啦～')
}

function createPetWindow(): void {
  const wa = screen.getPrimaryDisplay().workArea
  petWindow = new BrowserWindow({
    // 全屏透明覆盖窗：铺满工作区、永远不动；猫在窗内用 CSS 自由定位，可拖到任意角落（含最顶）。
    x: wa.x,
    y: wa.y,
    width: wa.width,
    height: wa.height,
    show: true,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    hasShadow: false,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  // 默认整窗穿透点击（forward:true 仍能收到 mousemove，渲染层据此在光标移到猫上时夺回点击）。
  petWindow.setIgnoreMouseEvents(true, { forward: true })
  if (process.env['ELECTRON_RENDERER_URL']) {
    petWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/pet.html`)
  } else {
    petWindow.loadFile(join(__dirname, '../renderer/pet.html'))
  }
  petWindow.webContents.on('did-finish-load', () => {
    petWindow?.webContents.send('pet:skin', currentSettings.petSkin)
  })
  // 桌宠窗销毁：清引用 + 停掉跟随定时器，杜绝定时器继续访问已销毁窗口。
  petWindow.on('closed', () => {
    petWindow = null
    if (lookTimer) { clearInterval(lookTimer); lookTimer = null }
  })
  petWindow.webContents.on('context-menu', () => {
    Menu.buildFromTemplate([
      { label: '查看待办清单', click: () => {
        if (!mainWindow) return
        if (mainWindow.isVisible()) mainWindow.hide()
        else { mainWindow.show(); mainWindow.focus(); mainWindow.webContents.send('note:refresh') }
      } },
      { type: 'checkbox', label: '跟随鼠标看', checked: followEnabled, click: (item) => { followEnabled = item.checked } },
      { label: '形象', submenu: [
        { type: 'radio', label: '小猫', checked: currentSettings.petSkin === 'cat', click: () => { void changePetSkin('cat') } },
        { type: 'radio', label: '小狗', checked: currentSettings.petSkin === 'dog', click: () => { void changePetSkin('dog') } }
      ] },
      { label: '音色', submenu: OMNI_VOICES.map((v) => ({
        type: 'radio' as const,
        label: v.label,
        checked: getPersona().omniVoice === v.id,
        click: () => { void changeVoice(v.id) }
      })) },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() }
    ]).popup({ window: petWindow! })
  })
  startLookTracking()
}

// 让猫的头跟着鼠标看：轮询全局鼠标位置，算出相对桌宠的方向 → 映射成 head360 的帧号推给桌宠窗。
// head360 是头部绕一圈：右=第0帧、上=48、左=96、下=144（实测的 quarter 点），即逆时针线性一圈。
const LOOK_RADIUS = 700      // 鼠标超出这个半径就不跟随，回到舔脚待机
const IDLE_AFTER_MS = 2500   // 鼠标静止超过这么久 → 回去舔脚（这样两个动画会自然来回切）
let followEnabled = true     // 右键菜单可手动关闭跟随
let lastCursor = { x: -1, y: -1 }
let lastMoveAt = 0
// 猫在桌宠窗内的中心（client 坐标，渲染层拖动时上报）；窗口铺满工作区，加窗口原点即得屏幕坐标。
let catClientCenter = { x: 0, y: 0 }
// 猫(+可见气泡)的可点区域（client 矩形，渲染层上报）；全局光标在其中 → 夺回点击，否则穿透。
let petHitRect = { x: 0, y: 0, w: 0, h: 0 }
let mouseIgnored = true // 当前覆盖窗是否处于穿透态（避免重复调用 setIgnoreMouseEvents）

// 按全局光标切换覆盖窗穿透点击（不依赖 forward 的 mousemove —— 那在 macOS 不可靠）。
function updateMouseCapture(p: { x: number; y: number }): void {
  if (!petWindow || petWindow.isDestroyed()) return
  let want: boolean
  if (petDragging) {
    want = true // 拖动中始终可点，别中途丢失捕获
  } else {
    const [wx, wy] = petWindow.getPosition()
    const rx = wx + petHitRect.x
    const ry = wy + petHitRect.y
    want = p.x >= rx && p.x <= rx + petHitRect.w && p.y >= ry && p.y <= ry + petHitRect.h
  }
  const ignore = !want
  if (ignore !== mouseIgnored) {
    mouseIgnored = ignore
    try { petWindow.setIgnoreMouseEvents(ignore, { forward: true }) } catch { /* noop */ }
  }
}
function startLookTracking(): void {
  if (lookTimer) return
  lookTimer = setInterval(() => {
    if (quitting || !petWindow || petWindow.isDestroyed()) return
    const p = screen.getCursorScreenPoint()
    updateMouseCapture(p) // 先按全局光标切换穿透点击（不受下面跟随/拖动早退影响）
    if (petDragging) return // 拖动中不转头（穿透已在上面保证为"可点"）
    if (Math.abs(p.x - lastCursor.x) > 2 || Math.abs(p.y - lastCursor.y) > 2) {
      lastMoveAt = Date.now()
      lastCursor = { x: p.x, y: p.y }
    }
    const moving = Date.now() - lastMoveAt < IDLE_AFTER_MS
    const [wx, wy] = petWindow.getPosition()
    // 猫中心 = 窗口原点 + 渲染层上报的猫 client 中心。
    const cx = wx + catClientCenter.x
    const cy = wy + catClientCenter.y
    const dx = p.x - cx
    const dy = p.y - cy
    const dist = Math.hypot(dx, dy)
    // 不跟随的情形 → 回去舔脚待机：手动关了 / 鼠标走远 / 鼠标静止太久
    if (!followEnabled || dist > LOOK_RADIUS || !moving) { petWindow.webContents.send('pet:look', -1); return }
    if (dist < 40) return // 鼠标基本在猫身上 → 保持当前朝向，别乱转
    // 左右做镜像（-dx）：实测之前左右是反的；上下保持（-dy）。
    let a = (Math.atan2(-dy, -dx) * 180) / Math.PI
    if (a < 0) a += 360
    const frame = Math.round((a / 360) * 192) % 192
    petWindow.webContents.send('pet:look', frame)
  }, 80)
}


/** 用角色的口吻把提醒念出来。macOS 直接调系统 say（最可靠、断网也响）；其它平台退回渲染层 TTS。 */
function speakReminder(text: string): void {
  if (currentSettings.muted) return
  if (process.platform === 'darwin') {
    execFile('say', ['-v', getPersona().sayVoice, text], (err) => { if (err) console.error('[reminder] say 失败', err) })
  } else {
    petWindow?.webContents.send('pet:speak', text)
  }
}

function fireReminder(taskTitle: string, note: string | undefined, payload: ReminderPayload): void {
  console.log('[reminder] 触发:', taskTitle)
  // 先把可见提醒推给桌宠/清单窗（系统通知可能在 dev 版 macOS 弹不出，绝不能让它的失败挡住这步）
  mainWindow?.webContents.send('reminder:fire', payload)
  petWindow?.webContents.send('reminder:fire', payload)
  // 用猫的口吻念出来（系统 TTS，最可靠）
  speakReminder(getPersona().announceReminder(taskTitle, note))
  // 把桌宠提到最前 + 抖一下 Dock，确保抓到注意力（桌宠是自己的置顶窗，最可靠）
  try {
    if (petWindow) { petWindow.showInactive(); petWindow.moveTop() }
    if (process.platform === 'darwin') app.dock?.bounce('critical')
  } catch (e) { console.error('[reminder] 置顶失败', e) }
  // 系统通知：best-effort，包起来，失败不影响上面的提醒
  try {
    if (!currentSettings.muted && Notification.isSupported()) {
      new Notification({ title: taskTitle, body: note ?? '该做这件事啦～' }).show()
    }
  } catch (e) { console.error('[reminder] 系统通知失败', e) }
}

let currentSettings: Settings = { defaultLeadMinutes: 10, snoozeMinutes: 10, soundEnabled: true, muted: false, omniVoice: 'Sunny', petSkin: 'cat' }
let omniSession: OmniSession | null = null

function registerIpc(): void {
  ipcMain.handle('tasks:list', () => service.list())
  ipcMain.handle('tasks:add', async (_e, input: AddTaskInput) => {
    const t = service.add(input)
    await persist()
    return t
  })
  // 手动「＋」：标题 + 可选自然语言时间，走与语音建提醒同一套解析。
  ipcMain.handle('tasks:quickAdd', async (_e, payload: { title: string; when?: string }) => {
    const title = String(payload?.title ?? '').trim()
    if (!title) return null
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const t = service.add(buildAddInput(title, payload?.when, undefined, tz, Date.now()))
    await persist()
    mainWindow?.webContents.send('note:refresh')
    return t
  })
  ipcMain.handle('tasks:update', async (_e, id: string, input: AddTaskInput) => {
    const t = service.update(id, input)
    await persist()
    return t
  })
  ipcMain.handle('tasks:complete', async (_e, id: string) => {
    service.complete(id)
    await persist()
  })
  ipcMain.handle('tasks:snooze', async (_e, id: string) => {
    service.snooze(id)
    await persist()
  })
  ipcMain.handle('tasks:delete', async (_e, id: string) => {
    service.remove(id)
    await persist()
  })
  ipcMain.on('pet:open-note', () => {
    if (!mainWindow) return
    if (mainWindow.isVisible()) mainWindow.hide()
    else { mainWindow.show(); mainWindow.focus(); mainWindow.webContents.send('note:refresh') }
  })
ipcMain.on('pet:say', (_e, text: string) => {
    petWindow?.webContents.send('pet:bubble', text)
  })
  // 拖动现在由渲染层移动"猫"本身（窗口铺满屏不动）；这里只记录拖动中以暂停跟随转头。
  ipcMain.on('pet:drag-start', () => { petDragging = true })
  ipcMain.on('pet:drag-end', () => { petDragging = false })
  // 渲染层上报猫当前中心（client 坐标），供跟随转头计算方向。
  ipcMain.on('pet:cat-pos', (_e, cx: number, cy: number) => { catClientCenter = { x: cx, y: cy } })
  // 渲染层上报可点区域（client 矩形）；穿透切换在跟随轮询里用全局光标判断（updateMouseCapture）。
  ipcMain.on('pet:hit-rect', (_e, x: number, y: number, w: number, h: number) => { petHitRect = { x, y, w, h } })
  ipcMain.on('voice:start', async () => {
    try {
      convo = [] // 新会话清空对话历史
      awaitingFollowup = false
      omniSession = newOmniSession()
      void agentMemoryContext.refresh()
      await omniSession.start()
    } catch (e) {
      omniSession = null
      petWindow?.webContents.send('voice:error', networkHint(e))
    }
  })
  ipcMain.on('voice:pcm', (_e, pcm: ArrayBuffer) => omniSession?.appendAudio(Buffer.from(pcm)))
  ipcMain.on('voice:stop', () => {
    voiceTurnMemory.interrupt()
    omniSession?.close()
    omniSession = null
    void agentMemoryContext.refresh()
  })
}

app.whenReady().then(async () => {
  const tasks = await store.loadTasks()
  currentSettings = await store.loadSettings()
  setOmniVoice(currentSettings.omniVoice) // 应用上次选的音色（非法/缺省则保持默认）
  memories = await store.loadMemories()
  void prewarm('dashscope.aliyuncs.com') // 后台预热好 IP，首句语音少等几秒

  service = new TaskService(tasks, {
    now: () => Date.now(),
    uuid: () => randomUUID(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    getSettings: () => currentSettings
  })

  engine = new ReminderEngine(
    () => service.list(),
    (t) => fireReminder(t.title, t.note, { id: t.id, title: t.title, note: t.note }),
    (id, at) => {
      const t = service.list().find((x) => x.id === id)
      if (t?.recur) service.advanceRecur(id) // 周期：排下一次、继续待提醒
      else service.markFired(id, at)          // 一次性：标记已提醒
      mainWindow?.webContents.send('note:refresh')
      void persist()
    },
    () => Date.now()
  )

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    // 'audioCapture' is valid at runtime in Electron but not in the TS union — cast via any
    callback(permission === 'media' || (permission as string) === 'audioCapture')
  })

  registerIpc()
  const agentOutbox = new AgentOutbox(app.getPath('userData'))
  agentBridge = new AgentBridge({
    baseUrl: process.env['AGENT_BRIDGE_URL']
      ?? 'http://127.0.0.1:8765/api/v1/bridge',
    outbox: agentOutbox,
  })
  agentMemoryContext = new AgentMemoryContext(() => agentBridge.context())
  voiceTurnMemory = new VoiceTurnMemory(
    async (capture) => agentBridge.capture(capture),
    {
      uuid: () => randomUUID(),
      now: () => new Date(),
    },
  )
  registerAgentIpc(ipcMain, agentBridge)
  void agentBridge.flush()
  void agentMemoryContext.refresh()
  createWindow()
  createPetWindow()
  createTray()
  engine.start(30000) // 30 秒心跳

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// 退出一开始就收手：停掉 80ms 跟随定时器、关掉语音会话，避免窗口销毁后定时器/回调
// 再去访问已销毁窗口（这正是退出时连弹多个报错框的根因）。
app.on('before-quit', () => {
  quitting = true
  if (lookTimer) { clearInterval(lookTimer); lookTimer = null }
  try { omniSession?.close() } catch { /* 关会话失败不该挡住退出 */ }
  omniSession = null
})

app.on('window-all-closed', () => {
  // 托盘常驻，不随窗口关闭退出
})
