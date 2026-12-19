import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useEntitlements } from '../context/EntitlementsContext'
import { formatDate } from '../utils/billing'

// Aviso a partir de 5 dias antes do fim do plano. Pode fechar-se; volta a
// aparecer noutra sessão ou se a data de fim mudar.
function PlanExpiryBanner() {
  const { enabled, expiringSoon, subscription, daysLeft } = useEntitlements()
  const location = useLocation()
  const key = subscription ? `planExpiryDismissed:${subscription.id}:${subscription.current_period_end}` : null
  const [dismissedKey, setDismissedKey] = useState(null)

  if (!enabled || !expiringSoon || !subscription) return null
  if (location.pathname.startsWith('/planos') || location.pathname.startsWith('/admin')) return null

  let dismissed = dismissedKey === key
  try { dismissed = dismissed || sessionStorage.getItem(key) === '1' } catch (_) { /* sem sessionStorage */ }
  if (dismissed) return null

  const close = () => {
    setDismissedKey(key)
    try { sessionStorage.setItem(key, '1') } catch (_) { /* fecha só nesta vista */ }
  }

  const when = daysLeft <= 0 ? 'hoje' : daysLeft === 1 ? 'amanhã' : `em ${daysLeft} dias`

  return (
    <div className="fixed top-3 inset-x-3 sm:left-auto sm:right-4 sm:w-96 z-50" role="status">
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-xl flex items-start gap-3">
        <i className="bi bi-hourglass-split text-amber-600 text-xl mt-0.5"></i>
        <div className="flex-1 text-sm">
          <p className="font-semibold text-amber-900">O seu plano {subscription.plan_name} acaba {when}.</p>
          <p className="text-amber-800">Termina a {formatDate(subscription.current_period_end)}. Depois volta ao Básico e não perde nada.</p>
          <Link to="/planos" onClick={close} className="inline-block mt-2 font-bold text-amber-900 underline">Renovar agora</Link>
        </div>
        <button onClick={close} aria-label="Fechar aviso" className="text-amber-700 hover:text-amber-900 p-1">
          <i className="bi bi-x-lg"></i>
        </button>
      </div>
    </div>
  )
}

export default PlanExpiryBanner
