// Apresentação de dados de planos e pagamentos.
// Nada aqui decide direitos nem preços — só formata o que o servidor envia.

// "99.00" → "99 MT" · "1910.00" → "1 910 MT" · "99.50" → "99,50 MT"
export function formatMoney(amount) {
  const n = Number(amount)
  if (!Number.isFinite(n)) return '—'
  const hasCents = Math.round(n * 100) % 100 !== 0
  return `${n.toLocaleString('pt-PT', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })} MT`
}

export function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export const PERIOD_LABEL = { MONTHLY: 'Mensal', ANNUAL: 'Anual' }
export const PERIOD_SUFFIX = { MONTHLY: '/mês', ANNUAL: '/ano' }

export const ORDER_STATUS = {
  AWAITING_PAYMENT:  { label: 'À espera do pagamento', tone: 'amber' },
  IN_REVIEW:         { label: 'Comprovativo em análise', tone: 'blue' },
  AWAITING_APPROVAL: { label: 'Pago — a aguardar verificação', tone: 'blue' },
  ACTIVATED:         { label: 'Aprovado', tone: 'green' },
  REJECTED:          { label: 'Rejeitado', tone: 'red' },
  CANCELLED:         { label: 'Cancelado', tone: 'gray' },
}

export const ORDER_KIND = {
  NEW: 'Novo plano',
  RENEWAL: 'Renovação',
  UPGRADE: 'Subida de plano',
  CATEGORY_CHANGE: 'Mudança para Empresa',
  EXTRA_MEMBERS: 'Membros extra',
}

export const TONE_CLASSES = {
  amber: 'bg-amber-100 text-amber-800',
  blue:  'bg-blue-100 text-blue-800',
  green: 'bg-green-100 text-green-800',
  red:   'bg-red-100 text-red-700',
  gray:  'bg-gray-100 text-gray-600',
}

export const PAYMENT_IN_PROGRESS = ['PENDING', 'PROCESSING']

// Razão de uma falha M-Pesa em português simples. O servidor envia
// failure_reason; se vier vazio, usamos uma frase pelo estado.
export function paymentFailureText(payment) {
  if (payment?.failure_reason) return payment.failure_reason
  if (payment?.status === 'EXPIRED') return 'Não recebemos resposta a tempo. O pedido no seu telemóvel expirou.'
  if (payment?.status === 'DECLINED') return 'O pagamento foi recusado.'
  return 'O pagamento não foi concluído.'
}

// Números Vodacom M-Pesa: 84/85 + 7 dígitos, com ou sem 258.
export function normalizeMsisdn(value) {
  const digits = String(value || '').replace(/\D/g, '')
  const local = digits.startsWith('258') ? digits.slice(3) : digits
  return /^8[45]\d{7}$/.test(local) ? local : null
}

// Número da conta, para pré-preencher (o utilizador pode mudar)
export function accountPhone() {
  try {
    const digits = String(localStorage.getItem('userContact') || '').replace(/\D/g, '')
    return digits.startsWith('258') ? digits.slice(3) : digits
  } catch (_) {
    return ''
  }
}

export function newIdempotencyKey() {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID()
  } catch (_) { /* contexto sem crypto.randomUUID (Android antigo) */ }
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

// Dias até uma data vinda do servidor (lida agora, nunca guardada no telemóvel).
export function daysUntil(iso) {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return Math.ceil((t - Date.now()) / 86_400_000)
}

// Data de fim depois de pagar, para mostrar ANTES de pagar.
// Renovar o mesmo plano soma-se ao fim actual; tudo o resto começa já.
// O servidor ainda não devolve esta data — quando devolver, troca-se só aqui.
export function estimateNewPeriodEnd({ subscription, plan, category, durationDays }) {
  if (!durationDays) return null
  const day = 86_400_000
  const activeEnd = subscription?.status === 'ACTIVE' ? new Date(subscription.current_period_end).getTime() : NaN
  const isRenewal = Number.isFinite(activeEnd) && activeEnd > Date.now()
    && subscription.plan === plan && (!category || subscription.category === category)
  const start = isRenewal ? activeEnd : Date.now()
  return { isRenewal, end: new Date(start + durationDays * day).toISOString() }
}

export function profileFromRole(role) {
  if (role === 'producer') return 'PRODUCER'
  if (role === 'seller') return 'SELLER'
  return 'NORMAL'
}

// Nomes legíveis para as chaves de direitos que o servidor envia.
// Os VALORES vêm sempre do servidor; aqui só está o texto.
const ENTITLEMENT_TEXT = {
  ai_questions_per_day:       ['Perguntas à IA', 'por dia'],
  photo_diagnoses_per_month:  ['Diagnósticos por foto', 'por mês'],
  pest_diagnoses_per_month:   ['Diagnósticos de pragas', 'por mês'],
  max_published_products:     ['Produtos publicados', ''],
  highlights_per_month:       ['Destaques', 'por mês'],
  featured_per_month:         ['Destaques', 'por mês'],
  offline_mode:               ['Funciona sem internet'],
  no_ads:                     ['Sem publicidade'],
  ad_free:                    ['Sem publicidade'],
  reports:                    ['Relatórios'],
  exportable_reports:         ['Relatórios exportáveis'],
  sales_statistics:           ['Estatísticas de vendas'],
  statistics:                 ['Estatísticas'],
  own_store:                  ['Loja própria'],
  stock_management:           ['Gestão de stock e encomendas'],
  production_management:      ['Gestão da produção'],
  market_prices:              ['Preços de mercado'],
  verified_badge:             ['Selo de verificado'],
  whatsapp_support:           ['Suporte por WhatsApp'],
  agricultural_calendar:      ['Calendário agrícola'],
  weather:                    ['Clima'],
  bulk_orders:                ['Pedidos em volume'],
}

function humanizeKey(key) {
  const s = String(key).replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// → { text, included } para a lista de cada cartão de plano
export function describeEntitlement(key, ent) {
  const value = ent?.value
  const [label, unit = ''] = ENTITLEMENT_TEXT[key] || [humanizeKey(key)]
  const perMember = ent?.per_member ? ' por membro' : ''
  if (typeof value === 'boolean') return { text: label, included: value }
  if (value === null) return { text: `${label}: sem limite`, included: true }
  if (typeof value === 'number') {
    if (value === 0) return { text: label, included: false }
    return { text: `${label}: ${value}${unit ? ' ' + unit : ''}${perMember}`, included: true }
  }
  if (value === undefined || value === '') return { text: label, included: false }
  return { text: `${label}: ${value}`, included: true }
}
