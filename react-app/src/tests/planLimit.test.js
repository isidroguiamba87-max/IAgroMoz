import { describe, it, expect } from 'vitest'
import { parsePlanLimit } from '../utils/planLimit'

describe('parsePlanLimit', () => {
  it('ignora 403 genéricos', () => {
    expect(parsePlanLimit({ detail: 'Sem permissão' })).toBeNull()
    expect(parsePlanLimit({ error: { code: 'not_owner', message: 'Só o Dono' } })).toBeNull()
    expect(parsePlanLimit(null)).toBeNull()
  })

  it('lê o contrato plano', () => {
    const r = parsePlanLimit({
      code: 'PLAN_LIMIT', detail: 'Atingiu o limite de 3 perguntas por dia.', feature: 'ai_questions',
      kind: 'quota', limit: 3, used: 3, period: 'day', resets_at: '2026-10-26T00:00:00+02:00',
      suggested_plan: { code: 'PLUS', name: 'Plus', price: '99.00' },
    })
    expect(r.message).toBe('Atingiu o limite de 3 perguntas por dia.')
    expect(r.limit).toBe(3)
    expect(r.suggestedPlan.price).toBe('99.00')
  })

  it('lê o envelope { error } do backend', () => {
    const r = parsePlanLimit({ error: { code: 'plan_feature_locked', message: 'Disponível no Plus.' } })
    expect(r.code).toBe('plan_feature_locked')
    expect(r.kind).toBe('feature')
  })
})
