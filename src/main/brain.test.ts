import { describe, expect, test } from 'vitest'
import { buildBrainSystemPrompt } from './brain'

describe('buildBrainSystemPrompt', () => {
  test('injects confirmed Agent memory separately from desktop memory', () => {
    const prompt = buildBrainSystemPrompt({
      now: '2026年7月27日',
      todoList: '1. 写方案',
      memory: '本机记忆：喜欢猫',
      agentMemory: '用户喜欢简洁直接的回答',
      history: [],
    })

    expect(prompt).toContain('本机记忆：喜欢猫')
    expect(prompt).toContain('Agent 已确认记忆')
    expect(prompt).toContain('用户喜欢简洁直接的回答')
    expect(prompt).toContain('只在与当前请求相关时自然使用')
    expect(prompt).toContain('不要逐条复述')
  })

  test('omits the Agent section when no confirmed memory is cached', () => {
    const prompt = buildBrainSystemPrompt({
      now: '2026年7月27日',
      todoList: '暂无',
      memory: '暂无',
      agentMemory: '',
      history: [],
    })

    expect(prompt).not.toContain('Agent 已确认记忆')
  })
})
