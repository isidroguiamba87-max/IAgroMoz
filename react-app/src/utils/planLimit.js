// Reconhece a resposta 403 do servidor que significa "o seu plano não permite
// isto" e converte-a num objecto único para a janela de limite (PlanLimitModal).
// Aceita o contrato plano ({ code, feature, ... }) e o envelope do backend
// ({ error: { code, message, ... } }).

const LIMIT_CODES = new Set([
  'PLAN_LIMIT', 'PLAN_FEATURE_LOCKED',
  'plan_limit', 'plan_feature_locked',
])

export function parsePlanLimit(data) {
  if (!data || typeof data !== 'object') return null
  const src = data.error && typeof data.error === 'object' ? { ...data, ...data.error } : data
  if (!src.code || !LIMIT_CODES.has(String(src.code))) return null
  return {
    code: String(src.code),
    message: src.message || src.detail || 'Atingiu o limite do seu plano.',
    feature: src.feature || null,
    kind: src.kind || (src.limit != null ? 'quota' : 'feature'),
    limit: src.limit ?? null,
    used: src.used ?? null,
    period: src.period ?? null,
    resetsAt: src.resets_at || null,
    currentPlan: src.current_plan || null,
    suggestedPlan: src.suggested_plan || null,
  }
}
