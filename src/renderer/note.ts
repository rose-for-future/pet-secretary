import type { Task } from '../shared/types'
import type { Api } from '../shared/api'
import type {
  AgentBridgeSnapshot,
  AgentPrivacy,
} from '../shared/agent-bridge'
import { buildAgentCapture } from '../shared/agent-bridge'
import {
  captureStatusLabel,
  deliveryStatusLabel,
} from '../shared/agent-view'
import { recurLabel } from '../shared/recur'

declare global {
  interface Window {
    api: Api
  }
}

const api = window.api
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const mainView = $('main-view')
const detailView = $('detail-view')
const agentView = $('agent-view')
const listEl = $<HTMLUListElement>('task-list')
const emptyEl = $('list-empty')
let agentPoll: number | null = null

function fmtShort(utcMs: number | null): string {
  if (utcMs == null) return '无时间'
  return new Date(utcMs).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}
function fmtFull(utcMs: number | null): string {
  if (utcMs == null) return '无时间'
  return new Date(utcMs).toLocaleString()
}
function statusLabel(s: Task['status']): string {
  return { pending: '待办', done: '已完成', snoozed: '已推迟', expired: '已过期' }[s]
}
/** 列表里那一行的时间：周期提醒显示重复规则；事件与提醒不同就两个都显示；否则单个时间。 */
function timesLabel(t: Task): string {
  if (t.recur) return recurLabel(t.recur)
  const ev = t.eventTimeUtc
  const rem = t.reminderTimeUtc
  if (ev != null && rem != null && ev !== rem) return `提醒 ${fmtShort(rem)} · 事件 ${fmtShort(ev)}`
  const single = rem ?? ev
  return single != null ? fmtShort(single) : '无时间'
}

async function refresh(): Promise<void> {
  const tasks = await api.listTasks()
  tasks.sort((a, b) => (a.reminderTimeUtc ?? Infinity) - (b.reminderTimeUtc ?? Infinity))
  listEl.innerHTML = ''
  if (tasks.length === 0) {
    emptyEl.classList.remove('hidden')
    return
  }
  emptyEl.classList.add('hidden')
  for (const t of tasks) {
    const li = document.createElement('li')
    li.className = 'task-row' + (t.status === 'done' ? ' done' : '')

    const dot = document.createElement('span')
    const fired = t.lastFiredAtUtc != null && t.status === 'pending'
    dot.className = 'dot ' + (fired ? 'fired' : t.status)

    const main = document.createElement('div')
    main.className = 'row-main'
    const title = document.createElement('div')
    title.className = 'row-title'
    title.textContent = t.title
    const times = document.createElement('div')
    times.className = 'row-times'
    times.textContent = timesLabel(t)
    main.append(title, times)

    li.append(dot, main)
    li.addEventListener('click', () => openDetail(t))
    listEl.append(li)
  }
}

function openDetail(t: Task): void {
  $('d-title').textContent = t.title
  $('d-note').textContent = t.note ? t.note : '（无备注）'
  const fired = t.lastFiredAtUtc != null && t.status === 'pending' ? ' · 已提醒' : ''
  $('d-meta').textContent = t.recur
    ? `重复　　　${recurLabel(t.recur)}\n下次提醒　${fmtFull(t.reminderTimeUtc)}\n状态　　　${statusLabel(t.status)}${fired}`
    : `提醒时间　${fmtFull(t.reminderTimeUtc)}\n事件时间　${fmtFull(t.eventTimeUtc)}\n状态　　　${statusLabel(t.status)}${fired}`
  $<HTMLButtonElement>('d-complete').onclick = async () => {
    await api.completeTask(t.id)
    closeDetail()
    refresh()
  }
  $<HTMLButtonElement>('d-snooze').onclick = async () => {
    await api.snoozeTask(t.id)
    closeDetail()
    refresh()
  }
  $<HTMLButtonElement>('d-agent').onclick = async () => {
    const button = $<HTMLButtonElement>('d-agent')
    button.disabled = true
    try {
      const content = [
        `待办：${t.title}`,
        t.note ? `备注：${t.note}` : '',
        `时间：${timesLabel(t)}`,
      ].filter(Boolean).join('\n')
      const receipt = await api.agent.capture(
        buildAgentCapture(content, 'task-detail', t.id),
      )
      await openAgentView()
      setAgentStatus(deliveryStatusLabel(receipt), receipt.deliveryStatus)
    } catch (error) {
      button.disabled = false
      button.textContent = errorMessage(error)
    }
  }
  $<HTMLButtonElement>('d-delete').onclick = async () => {
    await api.deleteTask(t.id)
    closeDetail()
    refresh()
  }
  mainView.classList.add('hidden')
  detailView.classList.remove('hidden')
}
function closeDetail(): void {
  detailView.classList.add('hidden')
  mainView.classList.remove('hidden')
}
$<HTMLButtonElement>('d-back').addEventListener('click', closeDetail)

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败'
}

function setAgentStatus(
  message: string,
  state: 'accepted' | 'queued' | 'error' | 'ok' = 'ok',
): void {
  const status = $('agent-status')
  status.textContent = message
  status.className = `agent-status ${
    state === 'accepted' || state === 'ok'
      ? 'ok'
      : state === 'queued'
        ? 'warn'
        : 'error'
  }`
}

function emptyAgentList(container: HTMLElement, message: string): void {
  const empty = document.createElement('div')
  empty.className = 'agent-empty'
  empty.textContent = message
  container.append(empty)
}

function agentCard(
  titleText: string,
  metaText: string,
): { card: HTMLDivElement; actions: HTMLDivElement } {
  const card = document.createElement('div')
  card.className = 'agent-card'
  const title = document.createElement('div')
  title.className = 'agent-card-title'
  title.textContent = titleText
  const meta = document.createElement('div')
  meta.className = 'agent-card-meta'
  meta.textContent = metaText
  const actions = document.createElement('div')
  actions.className = 'agent-card-actions'
  card.append(title, meta)
  return { card, actions }
}

function actionButton(
  label: string,
  action: () => Promise<void>,
  primary = false,
): HTMLButtonElement {
  const button = document.createElement('button')
  button.textContent = label
  button.classList.toggle('primary', primary)
  button.onclick = async () => {
    button.disabled = true
    try {
      await action()
    } catch (error) {
      setAgentStatus(errorMessage(error), 'error')
      button.disabled = false
    }
  }
  return button
}

function renderAgentSnapshot(snapshot: AgentBridgeSnapshot): void {
  const candidates = $('agent-candidates')
  const confirmed = $('agent-confirmed')
  const preparations = $('agent-preparations')
  const captures = $('agent-captures')
  for (const container of [candidates, confirmed, preparations, captures]) {
    container.replaceChildren()
  }

  if (snapshot.profile.candidates.length === 0) {
    emptyAgentList(candidates, '没有待确认记忆')
  }
  for (const fact of snapshot.profile.candidates) {
    const { card, actions } = agentCard(
      fact.text,
      `${fact.kind} · 置信度 ${Math.round(fact.confidence * 100)}%`,
    )
    actions.append(
      actionButton('确认', async () => {
        renderAgentSnapshot(
          await api.agent.reviewCandidate(fact.id, 'promote'),
        )
        setAgentStatus('已确认这条长期记忆')
      }, true),
      actionButton('拒绝', async () => {
        renderAgentSnapshot(
          await api.agent.reviewCandidate(fact.id, 'reject'),
        )
        setAgentStatus('已拒绝这条候选记忆')
      }),
    )
    card.append(actions)
    candidates.append(card)
  }

  if (snapshot.profile.confirmed.length === 0) {
    emptyAgentList(confirmed, '还没有已确认记忆')
  }
  for (const fact of snapshot.profile.confirmed) {
    const { card } = agentCard(
      fact.text,
      `${fact.kind} · ${fact.evidenceCaptureIds.length} 条证据`,
    )
    confirmed.append(card)
  }

  if (snapshot.preparations.length === 0) {
    emptyAgentList(preparations, '没有需要准备的事项')
  }
  for (const preparation of snapshot.preparations) {
    const { card, actions } = agentCard(
      preparation.title,
      `${preparation.why} · ${preparation.status}`,
    )
    if (preparation.status === 'queued') {
      actions.append(
        actionButton('已完成', async () => {
          await api.agent.updatePreparation(preparation.id, 'prepared')
          await refreshAgent()
        }, true),
        actionButton('忽略', async () => {
          await api.agent.updatePreparation(preparation.id, 'dismissed')
          await refreshAgent()
        }),
      )
      card.append(actions)
    }
    preparations.append(card)
  }

  if (snapshot.captures.length === 0) {
    emptyAgentList(captures, '还没有提交记录')
  }
  for (const capture of snapshot.captures.slice(0, 20)) {
    const { card } = agentCard(
      `${capture.kind} · ${capture.privacy}`,
      `${captureStatusLabel(capture.processingStatus)} · ${
        new Date(capture.createdAt).toLocaleString()
      }${capture.errorCode ? ` · ${capture.errorCode}` : ''}`,
    )
    captures.append(card)
  }
}

async function refreshAgent(): Promise<void> {
  try {
    const delivery = await api.agent.flush()
    const snapshot = await api.agent.snapshot()
    renderAgentSnapshot(snapshot)
    setAgentStatus(
      delivery.pending > 0
        ? `Agent 已连接，本机仍有 ${delivery.pending} 条待发送`
        : `Agent 已连接 · 更新于 ${
          new Date(snapshot.updatedAt).toLocaleTimeString()
        }`,
      delivery.pending > 0 ? 'queued' : 'ok',
    )
  } catch (error) {
    setAgentStatus(
      `Agent 暂时不可用；已提交内容仍会保存在本机。${errorMessage(error)}`,
      'error',
    )
  }
}

async function openAgentView(): Promise<void> {
  toggleQuickAdd(false)
  mainView.classList.add('hidden')
  detailView.classList.add('hidden')
  agentView.classList.remove('hidden')
  $('title-label').textContent = 'Agent 协作'
  if (agentPoll === null) {
    agentPoll = window.setInterval(() => {
      if (!agentView.classList.contains('hidden')) void refreshAgent()
    }, 5_000)
  }
  await refreshAgent()
}

function closeAgentView(): void {
  agentView.classList.add('hidden')
  mainView.classList.remove('hidden')
  $('title-label').textContent = '待办清单'
  if (agentPoll !== null) {
    window.clearInterval(agentPoll)
    agentPoll = null
  }
}

$<HTMLButtonElement>('agent-toggle').addEventListener(
  'click',
  () => void openAgentView(),
)
$<HTMLButtonElement>('agent-back').addEventListener('click', closeAgentView)
$<HTMLButtonElement>('agent-refresh').addEventListener(
  'click',
  () => void refreshAgent(),
)

const agentContent = $<HTMLTextAreaElement>('agent-content')
const agentPrivacy = $<HTMLSelectElement>('agent-privacy')
$<HTMLButtonElement>('agent-submit').addEventListener('click', async () => {
  const content = agentContent.value.trim()
  if (!content) {
    agentContent.focus()
    return
  }
  const button = $<HTMLButtonElement>('agent-submit')
  button.disabled = true
  try {
    const capture = buildAgentCapture(content, 'manual-paste')
    capture.privacy = agentPrivacy.value as AgentPrivacy
    const receipt = await api.agent.capture(capture)
    agentContent.value = ''
    setAgentStatus(deliveryStatusLabel(receipt), receipt.deliveryStatus)
    if (receipt.deliveryStatus === 'accepted') await refreshAgent()
  } catch (error) {
    setAgentStatus(errorMessage(error), 'error')
  } finally {
    button.disabled = false
  }
})

// —— 轻量手动「＋」：标题 + 可选时间，时间解析与语音建提醒共用 ——
const addToggle = $<HTMLButtonElement>('add-toggle')
const quickAdd = $('quick-add')
const qaTitle = $<HTMLInputElement>('qa-title')
const qaWhen = $<HTMLInputElement>('qa-when')

function toggleQuickAdd(show?: boolean): void {
  const willShow = show ?? quickAdd.classList.contains('hidden')
  quickAdd.classList.toggle('hidden', !willShow)
  addToggle.textContent = willShow ? '×' : '＋'
  if (willShow) qaTitle.focus()
  else { qaTitle.value = ''; qaWhen.value = '' }
}
async function submitQuickAdd(): Promise<void> {
  const title = qaTitle.value.trim()
  if (!title) { qaTitle.focus(); return }
  await api.quickAdd({ title, when: qaWhen.value.trim() || undefined })
  toggleQuickAdd(false)
  refresh()
}
addToggle.addEventListener('click', () => {
  if (!agentView.classList.contains('hidden')) closeAgentView()
  toggleQuickAdd()
})
$<HTMLButtonElement>('qa-submit').addEventListener('click', () => void submitQuickAdd())
for (const el of [qaTitle, qaWhen]) {
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void submitQuickAdd()
    else if (e.key === 'Escape') toggleQuickAdd(false)
  })
}

api.onReminder(() => refresh())
api.onNoteRefresh(() => refresh())

refresh()
