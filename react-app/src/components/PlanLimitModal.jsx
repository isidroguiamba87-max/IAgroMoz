import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { formatDateTime, formatMoney } from '../utils/billing'

// Janela única para quando o servidor trava uma acção por causa do plano.
// Abre com o evento 'plan-limit', lançado pelo api.js (nunca por cada ecrã).
function PlanLimitModal() {
  const navigate = useNavigate()
  const location = useLocation()
  const [limit, setLimit] = useState(null)

  useEffect(() => {
    const onLimit = (event) => setLimit(event.detail || null)
    window.addEventListener('plan-limit', onLimit)
    return () => window.removeEventListener('plan-limit', onLimit)
  }, [])

  useEffect(() => { setLimit(null) }, [location.pathname])

  if (!limit) return null

  const plan = limit.suggestedPlan
  const isQuota = limit.kind === 'quota' && limit.limit != null
  const periodText = limit.period === 'day' ? 'hoje' : limit.period === 'month' ? 'este mês' : ''
  const gain = plan
    ? plan.feature_limit === null ? ' fica sem limite'
      : plan.feature_limit != null ? ` passa a ter ${plan.feature_limit}`
      : ' fica desbloqueado'
    : ''

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-[60] px-4 pb-4" role="dialog" aria-modal="true" aria-labelledby="plan-limit-title">
      <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full">
        <div className="w-14 h-14 rounded-full bg-amber-100 flex items-center justify-center mx-auto mb-3">
          <i className="bi bi-lock-fill text-amber-600 text-2xl"></i>
        </div>
        <h3 id="plan-limit-title" className="text-lg font-bold text-gray-900 text-center mb-2">{limit.message}</h3>

        {isQuota && (
          <p className="text-sm text-gray-600 text-center">
            Já usou {limit.used ?? limit.limit} de {limit.limit} {periodText}.
          </p>
        )}
        {limit.resetsAt && (
          <p className="text-sm text-gray-600 text-center mt-1">Volta a ter acesso a {formatDateTime(limit.resetsAt)}.</p>
        )}

        {plan && (
          <div className="mt-4 rounded-xl bg-green-50 border border-green-100 p-3 text-center">
            <p className="text-sm text-green-800">Com o <b>{plan.name}</b>{gain}.</p>
            {plan.price && (
              <p className="text-xl font-black text-green-700 mt-1">
                {formatMoney(plan.price)}<span className="text-sm font-semibold">/mês</span>
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2 mt-5">
          <button
            onClick={() => { setLimit(null); navigate('/planos', { state: { from: location.pathname + location.search } }) }}
            className="btn-primary text-white w-full py-3 rounded-xl font-bold text-base">
            {plan ? `Ver o plano ${plan.name}` : 'Ver planos'}
          </button>
          <button onClick={() => setLimit(null)} className="w-full py-3 rounded-xl text-gray-600 font-semibold text-sm hover:bg-gray-50">
            Agora não
          </button>
        </div>
      </div>
    </div>
  )
}

export default PlanLimitModal
