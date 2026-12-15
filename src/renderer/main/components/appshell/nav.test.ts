import { describe, expect, it } from 'vitest'
import { deviceLabel, panelToNavId, serialTail } from './nav'

describe('serialTail', () => {
  it('shows last 4 with bullets', () => {
    expect(serialTail('ABCDEF7093')).toBe('\u2022\u20227093')
  })
  it('handles short ids', () => {
    expect(serialTail('AB')).toBe('\u2022\u2022AB')
  })
})

describe('deviceLabel', () => {
  it('includes name and serial tail', () => {
    expect(deviceLabel('Lyra B Ultra', 'xxxx7093')).toContain('Lyra B Ultra')
    expect(deviceLabel('Lyra B Ultra', 'xxxx7093')).toContain('7093')
  })
})

describe('panelToNavId', () => {
  it('maps tool panels to tools', () => {
    expect(panelToNavId('application')).toBe('tools')
    expect(panelToNavId('shell')).toBe('shell')
    expect(panelToNavId('overview')).toBe('overview')
  })
})
