import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import api from '../../services/api'
import { useEntitlements } from '../../context/EntitlementsContext'
import { BillingLayout, LoadingBlock, ErrorBlock, friendlyError, isNetworkError } from './BillingLayout'
import { estimateNewPeriodEnd, formatDate, formatMoney, newIdempotencyKey, PERIOD_LABEL } from '../../utils/billing'

// Confirmação antes de criar o pedido: o que compra, quanto custa (calculado
// pelo servidor) e até quando fica com o plano.
function Checkout() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const ent = useEntitlements()
  const plan = params.get('plano')
  const period = params.get('periodo') === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY'
  const orgId = params.get('conta') ? Number(params.get('conta')) : null

  const [extraMembers, setExtraMembers] = useState(0)
  const [quote, setQuote] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [conflict, setConflict] = useState(false)
  // Uma chave por intenção: só muda quando o pedido muda (plano, período, membros)
  const keyRef = useRef(null)

  const account = orgId
    ? ent.accounts.find(a => a.organization?.id === orgId)
    : ent.accounts.find(a => a.key === 'individual')
  const subscription = account?.state?.subscription || null
  const openOrderRef = account?.state?.open_order?.reference || null

  const loadQuote = async () => {
    setLoading(true)
    setError('')
    try {
      setQuote(await api.getQuote({ plan, period, extra_members: extraMembers || undefined, organization: orgId || undefined }))
    } catch (err) {
      setError(friendlyError(err, 'Não foi possível calcular o preço.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    keyRef.current = null
    loadQuote()
  }, [plan, period, extraMembers, orgId])

  const estimate = quote ? estimateNewPeriodEnd({
    subscription, plan: quote.plan, category: quote.category, durationDays: quote.duration_days,
  }) : null
  const allowsExtra = quote?.category === 'COMPANY' && quote?.extra_member_amount != null

  const submit = async () => {
    setSubmitting(true)
    setSubmitError('')
    setConflict(false)
    if (!keyRef.current) keyRef.current = newIdempotencyKey()
    try {
      const body = { plan, period }
      if (orgId) body.organization = orgId
      if (extraMembers) body.extra_members = extraMembers
      const order = await api.createOrder(body, keyRef.current)
      window.dispatchEvent(new Event('entitlements-changed'))
      navigate(`/planos/pedido/${order.reference}`, { replace: true })
    } catch (err) {
      // Sem rede: mantém a mesma chave, para a repetição não criar outro pedido
      if (!isNetworkError(err)) keyRef.current = null
      if (err?.code === 'order_already_open' || err?.status === 409) {
        setConflict(true)
        ent.refresh()
      }
      setSubmitError(friendlyError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <BillingLayout title="Confirmar plano" subtitle={account?.organization ? account.label : 'A minha conta'}>
      {loading && !quote ? <LoadingBlock text="A calcular o preço…" />
        : error ? <ErrorBlock text={error} onRetry={loadQuote} />
        : quote && (
          <>
            <section className="rounded-2xl bg-white border border-gray-100 p-5 space-y-3">
              <p className="text-sm text-gray-500">Vai comprar</p>
              <p className="text-2xl font-black text-gray-900">{quote.plan_name} · {PERIOD_LABEL[quote.period]}</p>
              <dl className="text-sm space-y-1.5">
                <div className="flex justify-between"><dt className="text-gray-600">Plano ({quote.duration_days} dias)</dt><dd className="font-semibold">{formatMoney(quote.base_amount)}</dd></div>
                {quote.extra_members > 0 && (
                  <div className="flex justify-between"><dt className="text-gray-600">{quote.extra_members} membro(s) extra</dt><dd className="font-semibold">{formatMoney(quote.extra_members_total)}</dd></div>
                )}
                <div className="flex justify-between border-t border-gray-100 pt-2 text-base"><dt className="font-bold">Total</dt><dd className="font-black text-green-700">{formatMoney(quote.total)}</dd></div>
              </dl>
            </section>

            {allowsExtra && (
              <section className="rounded-2xl bg-white border border-gray-100 p-5 space-y-3">
                <p className="font-bold text-gray-900">Membros da equipa</p>
                <p className="text-sm text-gray-600">
                  O plano inclui {quote.included_members} {quote.included_members === 1 ? 'membro' : 'membros'}.
                  Cada membro extra custa {formatMoney(quote.extra_member_amount)} neste período.
                </p>
                <div className="flex items-center gap-4">
                  <button type="button" onClick={() => setExtraMembers(n => Math.max(0, n - 1))} disabled={extraMembers === 0}
                    aria-label="Menos um membro" className="w-12 h-12 rounded-full border-2 border-gray-200 text-xl font-bold disabled:opacity-40">−</button>
                  <span className="text-2xl font-black w-10 text-center" aria-live="polite">{extraMembers}</span>
                  <button type="button" onClick={() => setExtraMembers(n => Math.min(100, n + 1))}
                    aria-label="Mais um membro" className="w-12 h-12 rounded-full border-2 border-gray-200 text-xl font-bold">+</button>
                </div>
                <p className="text-xs text-gray-500">Os membros extra ficam pagos com o plano. Adicionar pessoas à equipa ainda não está disponível na app.</p>
              </section>
            )}

            {estimate && (
              <section className="rounded-2xl bg-green-50 border border-green-100 p-5 text-sm text-green-900 space-y-1">
                {estimate.isRenewal
                  ? <p>Os {quote.duration_days} dias somam-se ao que ainda tem.</p>
                  : <p>O plano começa assim que o pagamento for confirmado.</p>}
                <p className="font-bold">Fica activo até cerca de {formatDate(estimate.end)}.</p>
                {!estimate.isRenewal && subscription?.status === 'ACTIVE' && (
                  <p className="text-green-800">Os dias que faltam no plano actual não são descontados.</p>
                )}
              </section>
            )}

            {submitError && (
              <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-800" role="alert">
                <p>{submitError}</p>
                {conflict && openOrderRef && <Link to={`/planos/pedido/${openOrderRef}`} className="font-bold underline mt-2 inline-block">Ver o pedido em curso</Link>}
              </div>
            )}

            <button onClick={submit} disabled={submitting || loading}
              className="btn-primary text-white w-full py-4 rounded-xl font-bold text-lg disabled:opacity-60">
              {submitting ? 'A preparar o pedido…' : `Continuar para pagar ${formatMoney(quote.total)}`}
            </button>
            <p className="text-xs text-gray-500 text-center">No passo seguinte escolhe como paga: M-Pesa ou comprovativo.</p>
          </>
        )}
    </BillingLayout>
  )
}

export default Checkout
