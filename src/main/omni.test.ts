import { describe, expect, test } from 'vitest'
import { buildOmniInstructions } from './omni'

describe('buildOmniInstructions', () => {
  test('injects confirmed Agent memory with relevance guidance', () => {
    const prompt = buildOmniInstructions('用户喜欢简洁直接的回答')

    expect(prompt).toContain('Agent 已确认记忆')
    expect(prompt).toContain('用户喜欢简洁直接的回答')
    expect(prompt).toContain('只在与当前对话相关时自然使用')
    expect(prompt).toContain('不要逐条复述')
  })

  test('does not add an empty memory section', () => {
    const prompt = buildOmniInstructions('')

    expect(prompt).not.toContain('Agent 已确认记忆')
  })
})
