import { describe, it, expect } from 'vitest'
import { formatMoney, normalizeMsisdn, describeEntitlement, estimateNewPeriodEnd } from '../utils/billing'

describe('billing utils', () => {
  it('formata meticais', () => {
    expect(formatMoney('99.00')).toMatch(/^99 MT$/)
    expect(formatMoney('99.50')).toMatch(/99,50 MT/)
    expect(formatMoney(undefined)).toBe('—')
  })

  it('aceita só números Vodacom', () => {
    expect(normalizeMsisdn('84 123 4567')).toBe('841234567')
    expect(normalizeMsisdn('+258851234567')).toBe('851234567')
    expect(normalizeMsisdn('861234567')).toBeNull()
    expect(normalizeMsisdn('8412345')).toBeNull()
  })

  it('descreve direitos sem inventar valores', () => {
    expect(describeEntitlement('ai_questions_per_day', { value: 30 }).text).toBe('Perguntas à IA: 30 por dia')
    expect(describeEntitlement('max_published_products', { value: null }).text).toBe('Produtos publicados: sem limite')
    expect(describeEntitlement('offline_mode', { value: false }).included).toBe(false)
  })

  it('renovação soma-se ao fim actual; subida começa já', () => {
    const end = new Date(Date.now() + 10 * 86_400_000).toISOString()
    const sub = { status: 'ACTIVE', plan: 'PLUS', category: 'INDIVIDUAL', current_period_end: end }
    const renew = estimateNewPeriodEnd({ subscription: sub, plan: 'PLUS', category: 'INDIVIDUAL', durationDays: 30 })
    expect(renew.isRenewal).toBe(true)
    expect(new Date(renew.end).getTime()).toBe(new Date(end).getTime() + 30 * 86_400_000)
    const up = estimateNewPeriodEnd({ subscription: sub, plan: 'PRO', category: 'INDIVIDUAL', durationDays: 30 })
    expect(up.isRenewal).toBe(false)
  })
})
