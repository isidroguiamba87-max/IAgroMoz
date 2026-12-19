import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import api from '../../services/api'
import { useEntitlements } from '../../context/EntitlementsContext'
import { BillingLayout, LoadingBlock, ErrorBlock, friendlyError } from './BillingLayout'
import { describeEntitlement, formatDate, formatMoney, PERIOD_SUFFIX } from '../../utils/billing'

export const RETURN_KEY = 'planosReturnTo'

function PeriodToggle({ value, onChange }) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white border border-gray-200 p-1" role="radiogroup" aria-label="Forma de pagamento">
      {[['MONTHLY', 'Mensal'], ['ANNUAL', 'Anual · 20% mais barato']].map(([code, label]) => (
        <button key={code} type="button" role="radio" aria-checked={value === code} onClick={() => onChange(code)}
          className={`py-3 rounded-xl text-sm font-bold transition ${value === code ? 'bg-green-600 text-white shadow' : 'text-gray-600'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}

function PlanCard({ plan, period, subscription, currentTier, hasActivePaid, blocked, onChoose }) {
  const price = plan.prices?.[period]
  const monthly = plan.prices?.MONTHLY
  const saving = period === 'ANNUAL' && price && monthly && !price.is_free
    ? Number(monthly.amount) * 12 - Number(price.amount)
    : 0
  const entitlements = Object.entries(plan.entitlements || {}).map(([k, v]) => describeEntitlement(k, v))
  const isLower = currentTier != null && plan.tier < currentTier

  let footer = null
  if (price?.is_free) {
    footer = plan.is_current
      ? null
      : <p className="text-xs text-gray-500">Para voltar ao Básico não precisa de fazer nada: basta não renovar.</p>
  } else if (isLower && hasActivePaid) {
    footer = <p className="text-xs text-gray-500">Pode escolher este plano quando o seu plano actual acabar.</p>
  } else {
    footer = (
      <button onClick={() => onChoose(plan)} disabled={blocked}
        className="btn-primary text-white w-full py-3 rounded-xl font-bold text-base disabled:opacity-50">
        {plan.is_current ? `Renovar o ${plan.name}` : `Escolher o ${plan.name}`}
      </button>
    )
  }

  return (
    <article className={`rounded-2xl bg-white border-2 p-5 space-y-4 ${plan.is_current ? 'border-green-500' : 'border-gray-100'}`}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-xl font-black text-gray-900">{plan.name}</h2>
        {plan.is_current && <span className="rounded-full bg-green-100 text-green-800 text-xs font-bold px-3 py-1">O seu plano</span>}
      </div>

      <div>
        {price?.is_free
          ? <p className="text-3xl font-black text-gray-900">Grátis</p>
          : <p className="text-3xl font-black text-gray-900">{formatMoney(price?.amount)}<span className="text-base font-semibold text-gray-500">{PERIOD_SUFFIX[period]}</span></p>}
        {saving > 0 && <p className="text-sm font-semibold text-green-700">Poupa {formatMoney(saving)} por ano</p>}
        {plan.is_current && subscription?.current_period_end && (
          <p className="text-sm text-gray-600 mt-1">Activo até {formatDate(subscription.current_period_end)}</p>
        )}
        {plan.included_members > 1 && <p className="text-sm text-gray-600 mt-1">Inclui {plan.included_members} membros</p>}
      </div>

      {entitlements.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {entitlements.map((e, i) => (
            <li key={i} className={`flex items-start gap-2 ${e.included ? 'text-gray-800' : 'text-gray-400 line-through'}`}>
              <i className={`bi ${e.included ? 'bi-check-circle-fill text-green-600' : 'bi-dash-circle'} mt-0.5`}></i>
              <span>{e.text}</span>
            </li>
          ))}
        </ul>
      )}

      {footer}
    </article>
  )
}

function Plans() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const ent = useEntitlements()
  const [period, setPeriod] = useState('MONTHLY')
  const [catalog, setCatalog] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [trialLoading, setTrialLoading] = useState(false)
  const [notice, setNotice] = useState('')

  // Só o Dono vê planos de uma organização
  const accounts = ent.accounts.filter(a => a.isOwner)
  const accountKey = params.get('conta') || 'individual'
  const account = accounts.find(a => a.key === accountKey) || accounts[0] || null
  const orgId = account?.organization?.id || null

  useEffect(() => {
    const from = location.state?.from
    if (from) { try { sessionStorage.setItem(RETURN_KEY, from) } catch (_) { /* opcional */ } }
  }, [location.state])

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      setCatalog(await api.getPlans(orgId ? { organization: orgId } : {}))
    } catch (err) {
      setError(friendlyError(err, 'Não foi possível carregar os planos.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [orgId])

  const plans = useMemo(() => [...(catalog?.plans || [])].sort((a, b) => a.tier - b.tier), [catalog])
  const state = account?.state
  const subscription = state?.subscription || null
  const openOrder = state?.open_order || null
  const currentTier = plans.find(p => p.is_current)?.tier ?? null
  const hasActivePaid = subscription?.status === 'ACTIVE' && !plans.find(p => p.is_current)?.prices?.MONTHLY?.is_free
  const isCompany = catalog?.category === 'COMPANY'
  const trialAvailable = isCompany ? !subscription : !!state?.trial_available && currentTier === plans[0]?.tier
  const trialPlan = isCompany ? plans[0] : plans.find(p => p.code === 'PLUS')

  const choose = (plan) => {
    const q = new URLSearchParams({ plano: plan.code, periodo: period })
    if (orgId) q.set('conta', String(orgId))
    navigate(`/planos/confirmar?${q}`)
  }

  const startTrial = async () => {
    setTrialLoading(true)
    setNotice('')
    try {
      const sub = await api.startTrial(orgId)
      window.dispatchEvent(new Event('entitlements-changed'))
      setNotice(`O seu teste do ${sub.plan_name || trialPlan?.name} está activo até ${formatDate(sub.current_period_end)}.`)
      load()
    } catch (err) {
      setNotice(friendlyError(err, 'Não foi possível começar o teste grátis.'))
    } finally {
      setTrialLoading(false)
    }
  }

  return (
    <BillingLayout
      title="Planos"
      subtitle={isCompany ? `Planos para ${account?.label}` : 'Escolha o que precisa'}
      action={
        <Link to="/planos/pedidos" className="text-sm font-semibold text-green-700 px-2 py-2 whitespace-nowrap">Os meus pedidos</Link>
      }>

      {accounts.length > 1 && (
        <div className="flex gap-2 overflow-x-auto scrollbar-hide" aria-label="Escolher a conta">
          {accounts.map(a => (
            <button key={a.key} onClick={() => setParams(a.key === 'individual' ? {} : { conta: a.key })}
              className={`px-4 py-2.5 rounded-full text-sm font-semibold whitespace-nowrap border ${a.key === account?.key ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-700 border-gray-200'}`}>
              {a.label}
            </button>
          ))}
        </div>
      )}

      {isCompany && account?.organization?.approval_status === 'PENDING_REVIEW' && (
        <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 text-sm text-blue-900">
          A sua organização ainda está a ser verificada pela equipa IAgroMoz. Pode pagar já: o plano activa-se assim que a verificação terminar.
        </div>
      )}

      {openOrder && (
        <Link to={`/planos/pedido/${openOrder.reference}`}
          className="block rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
          <p className="font-bold">Tem um pedido por concluir: {openOrder.plan_name} ({formatMoney(openOrder.amount_expected)})</p>
          <p>Toque aqui para continuar. Para escolher outro plano, cancele primeiro esse pedido.</p>
        </Link>
      )}

      {notice && <div className="rounded-2xl bg-green-50 border border-green-200 p-4 text-sm text-green-900" role="status">{notice}</div>}

      {trialAvailable && trialPlan && !openOrder && (
        <div className="rounded-2xl bg-gradient-to-br from-green-600 to-green-700 text-white p-5 space-y-3">
          <p className="text-lg font-black">Experimente o {trialPlan.name} 7 dias grátis</p>
          <p className="text-sm text-green-50">Sem pagar nada. No fim volta sozinho ao plano que tinha.</p>
          <button onClick={startTrial} disabled={trialLoading}
            className="w-full py-3 rounded-xl bg-white text-green-800 font-bold disabled:opacity-60">
            {trialLoading ? 'A activar…' : 'Começar o teste grátis'}
          </button>
        </div>
      )}

      <PeriodToggle value={period} onChange={setPeriod} />

      {loading ? <LoadingBlock text="A carregar os planos…" />
        : error ? <ErrorBlock text={error} onRetry={load} />
        : plans.length === 0 ? <div className="rounded-2xl bg-white border border-gray-100 p-6 text-center text-gray-600 text-sm">Ainda não há planos para o seu perfil.</div>
        : (
          <div className="space-y-4">
            {plans.map(plan => (
              <PlanCard key={plan.code} plan={plan} period={period} subscription={subscription}
                currentTier={currentTier} hasActivePaid={hasActivePaid} blocked={!!openOrder} onChoose={choose} />
            ))}
            {!isCompany && (
              <article className="rounded-2xl bg-gray-50 border-2 border-dashed border-gray-200 p-5 opacity-60" aria-disabled="true">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-black text-gray-500">Empresarial</h2>
                  <span className="rounded-full bg-gray-200 text-gray-600 text-xs font-bold px-3 py-1">Em breve</span>
                </div>
              </article>
            )}
          </div>
        )}

      <div className="rounded-2xl bg-white border border-gray-100 p-4 text-sm text-gray-600 space-y-2">
        <p><b>Como cancelo?</b> Não precisa de cancelar. Se não renovar, no fim do período volta ao Básico. Não perde a conta nem os dados.</p>
        {!isCompany && (
          <p><b>Tem uma cooperativa, loja ou empresa?</b> <Link to="/planos/empresa" className="font-semibold text-green-700 underline">Criar conta Empresa</Link></p>
        )}
      </div>
    </BillingLayout>
  )
}

export default Plans
