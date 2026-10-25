import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import api from '../../services/api'
import { useEntitlements } from '../../context/EntitlementsContext'
import { BillingLayout, LoadingBlock, ErrorBlock, friendlyError, isNetworkError } from './BillingLayout'
import { RETURN_KEY } from './Plans'
import { compressImage } from '../../utils/compressImage'
import {
  accountPhone, formatDate, formatDateTime, formatMoney, newIdempotencyKey, normalizeMsisdn,
  ORDER_STATUS, PAYMENT_IN_PROGRESS, paymentFailureText, PERIOD_LABEL, TONE_CLASSES,
} from '../../utils/billing'

// Este ecrã mostra SEMPRE o estado que o servidor devolve. Se a pessoa fechar
// a app ou perder a rede a meio, ao voltar lê o pedido de novo e continua dali.

const MPESA_WINDOW_S = 120          // tempo que a operadora dá para o PIN
const MAX_POLL_MS = 3 * 60_000      // depois disto pára e pede para verificar à mão
const ORDER_POLL_MS = 30_000        // comprovativo em análise / organização por verificar
const MAX_PROOF_BYTES = 5 * 1024 * 1024
const PROOF_TYPES = ['application/pdf', 'image/png', 'image/jpeg']

const pollDelay = (elapsed) => (elapsed < 30_000 ? 3_000 : elapsed < 90_000 ? 5_000 : 8_000)

function StatusChip({ status }) {
  const s = ORDER_STATUS[status] || { label: status, tone: 'gray' }
  return <span className={`rounded-full text-xs font-bold px-3 py-1 ${TONE_CLASSES[s.tone]}`}>{s.label}</span>
}

function ProofSteps({ status }) {
  const steps = [
    ['AWAITING_PAYMENT', 'À espera do pagamento'],
    ['IN_REVIEW', 'Em análise'],
    [status === 'REJECTED' ? 'REJECTED' : 'ACTIVATED', status === 'REJECTED' ? 'Rejeitado' : 'Aprovado'],
  ]
  const current = status === 'AWAITING_APPROVAL' ? 1 : Math.max(0, steps.findIndex(([code]) => code === status))
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label="Estado do pedido">
      {steps.map(([code, label], i) => (
        <li key={code} className="flex-1">
          <div className={`h-1.5 rounded-full ${i <= current ? (status === 'REJECTED' && i === 2 ? 'bg-red-500' : 'bg-green-600') : 'bg-gray-200'}`}></div>
          <p className={`mt-1 ${i === current ? 'font-bold text-gray-900' : 'text-gray-500'}`}>{label}</p>
        </li>
      ))}
    </ol>
  )
}

function CopyButton({ value }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
    } catch (_) {
      const el = document.createElement('textarea')
      el.value = value
      document.body.appendChild(el)
      el.select()
      try { document.execCommand('copy') } catch (__) { /* sem cópia: a referência está à vista */ }
      el.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button type="button" onClick={copy} className="shrink-0 rounded-xl bg-green-600 text-white text-sm font-bold px-4 py-2.5">
      {copied ? <><i className="bi bi-check-lg"></i> Copiado</> : <><i className="bi bi-copy"></i> Copiar</>}
    </button>
  )
}

// ─── M-Pesa: número e botão de pagar ──────────────────────────────────────────
function MpesaForm({ order, onPaid, onUnavailable, onUseProof, previousFailure }) {
  const [phone, setPhone] = useState(accountPhone())
  const [touched, setTouched] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const keyRef = useRef(null)
  const msisdn = normalizeMsisdn(phone)

  const pay = async (e) => {
    e.preventDefault()
    setTouched(true)
    if (!msisdn) return
    setSending(true)
    setError('')
    if (!keyRef.current) keyRef.current = newIdempotencyKey()
    try {
      const payment = await api.payOrderMpesa(order.reference, msisdn, keyRef.current)
      keyRef.current = null
      onPaid(payment)
    } catch (err) {
      if (err?.status === 503) { onUnavailable(); return }
      if (isNetworkError(err)) {
        // Não sabemos se o pedido chegou: a mesma chave evita cobrar duas vezes
        setError('Perdemos a ligação. Verifique a rede e carregue outra vez em pagar — não será cobrado duas vezes.')
      } else {
        keyRef.current = null
        setError(friendlyError(err))
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={pay} className="rounded-2xl bg-white border border-gray-100 p-5 space-y-4" noValidate>
      {previousFailure && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800" role="alert">
          <p className="font-bold">O pagamento não foi feito.</p>
          <p>{previousFailure}</p>
        </div>
      )}
      <div>
        <label htmlFor="mpesa-phone" className="block font-semibold text-gray-800 mb-1.5">Número M-Pesa</label>
        <input id="mpesa-phone" type="tel" inputMode="numeric" autoComplete="tel" value={phone}
          onChange={e => setPhone(e.target.value)} onBlur={() => setTouched(true)}
          placeholder="84 123 4567" aria-invalid={touched && !msisdn} aria-describedby="mpesa-help"
          className="form-input w-full text-lg tracking-wide" />
        <p id="mpesa-help" className={`text-sm mt-1.5 ${touched && !msisdn ? 'text-red-700 font-semibold' : 'text-gray-500'}`}>
          {touched && !msisdn ? 'Escreva um número Vodacom que comece por 84 ou 85, com 9 dígitos.' : 'Só números Vodacom (84 ou 85).'}
        </p>
      </div>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <button type="submit" disabled={sending}
        className="btn-primary text-white w-full py-4 rounded-xl font-bold text-lg disabled:opacity-60">
        {sending ? 'A enviar o pedido…' : `Pagar ${formatMoney(order.amount_expected)}`}
      </button>
      <p className="text-xs text-gray-500 text-center">A IAgroMoz nunca lhe pede o PIN. O PIN só se escreve no pedido da M-Pesa que aparece no seu telemóvel.</p>
      <button type="button" onClick={onUseProof} className="w-full text-sm font-semibold text-green-700 py-2">
        Prefiro pagar e enviar comprovativo
      </button>
    </form>
  )
}

// ─── M-Pesa: à espera do PIN ──────────────────────────────────────────────────
function MpesaWaiting({ order, payment, startedAt, expired, offline, onCheckAgain }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const left = Math.max(0, MPESA_WINDOW_S - Math.floor((now - startedAt) / 1000))
  const pct = (left / MPESA_WINDOW_S) * 100

  return (
    <section className="rounded-2xl bg-white border border-gray-100 p-6 space-y-4 text-center" aria-live="polite">
      <i className="bi bi-phone-vibrate text-5xl text-green-600 block"></i>
      <p className="text-lg font-bold text-gray-900">
        Vai receber um pedido no seu telemóvel. Introduza o seu PIN para confirmar o pagamento de {formatMoney(order.amount_expected)}.
      </p>
      {payment.msisdn_masked && <p className="text-sm text-gray-600">Número: {payment.msisdn_masked}</p>}

      {!expired ? (
        <>
          <div className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true">
            <div className="h-full bg-green-600 transition-all duration-1000" style={{ width: `${pct}%` }}></div>
          </div>
          <p className="text-sm text-gray-600">
            {left > 0
              ? `Tem cerca de ${left >= 60 ? `${Math.ceil(left / 60)} min` : `${left} s`} para confirmar.`
              : 'A aguardar a resposta da operadora…'}
          </p>
          <p className="flex items-center justify-center gap-2 text-sm text-gray-500">
            <i className="bi bi-arrow-repeat animate-spin"></i> A verificar o pagamento
          </p>
        </>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-gray-700">Ainda não temos resposta da operadora. Se já introduziu o PIN, não pague outra vez.</p>
          <button onClick={onCheckAgain} className="btn-primary text-white w-full py-3 rounded-xl font-bold">Verificar outra vez</button>
        </div>
      )}
      {offline && <p className="text-sm font-semibold text-amber-800 bg-amber-50 rounded-xl p-2">Sem internet. Vamos verificar assim que a rede voltar.</p>}
      <p className="text-xs text-gray-500">Pode fechar a app. Quando voltar, mostramos o estado verdadeiro do pagamento.</p>
    </section>
  )
}

// ─── Comprovativo: instruções e envio ─────────────────────────────────────────
function ProofPanel({ order, onSent, unavailableNote }) {
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [preparing, setPreparing] = useState(false)
  const [transactionId, setTransactionId] = useState('')
  const [payerPhone, setPayerPhone] = useState(accountPhone())
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [touched, setTouched] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      setInfo(await api.getManualInstructions(order.reference))
    } catch (err) {
      if (err?.status === 503) setUnavailable(true)
      else setError(friendlyError(err, 'Não foi possível carregar as instruções.'))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [order.reference])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const pickFile = async (e) => {
    const picked = e.target.files?.[0]
    e.target.value = ''
    if (!picked) return
    setSendError('')
    if (!PROOF_TYPES.includes(picked.type)) {
      setSendError('Escolha uma foto (JPG ou PNG) ou um PDF.')
      return
    }
    setPreparing(true)
    const ready = await compressImage(picked)
    setPreparing(false)
    if (ready.size > MAX_PROOF_BYTES) {
      setSendError('O ficheiro é maior do que 5 MB. Tire uma foto do comprovativo em vez de enviar o PDF.')
      return
    }
    setFile(ready)
    setPreview(ready.type.startsWith('image/') ? URL.createObjectURL(ready) : null)
  }

  const send = async (e) => {
    e.preventDefault()
    setTouched(true)
    if (!file || !transactionId.trim()) return
    setSending(true)
    setSendError('')
    try {
      const res = await api.uploadProof(order.reference, {
        file,
        transactionId: transactionId.trim(),
        declaredAmount: order.amount_expected,
        payerPhone: payerPhone.trim() || undefined,
      })
      onSent(res.order)
    } catch (err) {
      setSendError(friendlyError(err, 'Não foi possível enviar o comprovativo.'))
    } finally {
      setSending(false)
    }
  }

  if (loading) return <LoadingBlock text="A carregar as instruções…" />
  if (unavailable) {
    return <ErrorBlock text="O pagamento com comprovativo não está disponível neste momento. Tente mais tarde." onRetry={load} />
  }
  if (error) return <ErrorBlock text={error} onRetry={load} />

  return (
    <>
      {unavailableNote && (
        <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 text-sm text-blue-900">{unavailableNote}</div>
      )}
      <section className="rounded-2xl bg-white border border-gray-100 p-5 space-y-4">
        <div>
          <p className="text-sm text-gray-600">Escreva esta referência na transferência</p>
          <div className="flex items-center gap-3 mt-1">
            <p className="flex-1 text-2xl font-black tracking-wider text-gray-900 break-all">{info.reference}</p>
            <CopyButton value={info.reference} />
          </div>
        </div>
        <p className="text-lg">Valor a pagar: <b>{formatMoney(info.amount)}</b></p>
        {info.account_holder && <p className="text-sm text-gray-700">Em nome de: <b>{info.account_holder}</b></p>}

        <ul className="space-y-3">
          {(info.destinations || []).map((d, i) => (
            <li key={i} className="rounded-xl bg-gray-50 p-3 text-sm">
              <p className="font-bold text-gray-900">{d.label}</p>
              <p className="text-base font-mono text-gray-900">{d.account}</p>
              {d.instructions && <p className="text-gray-600 mt-1 whitespace-pre-line">{d.instructions}</p>}
            </li>
          ))}
        </ul>

        <p className="text-sm text-gray-700">A confirmação é feita pela equipa IAgroMoz em até 24 horas úteis.</p>
        {info.proof_deadline && <p className="text-sm text-gray-600">Envie o comprovativo até {formatDateTime(info.proof_deadline)}.</p>}
      </section>

      <form onSubmit={send} className="rounded-2xl bg-white border border-gray-100 p-5 space-y-4" noValidate>
        <p className="font-bold text-gray-900">Depois de pagar, envie o comprovativo</p>

        <div>
          <label className="block">
            <span className="block font-semibold text-gray-800 mb-1.5">Foto ou PDF do comprovativo</span>
            <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={pickFile}
              className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-green-50 file:px-4 file:py-3 file:font-semibold file:text-green-800" />
          </label>
          {preparing && <p className="text-sm text-gray-600 mt-2">A preparar a foto…</p>}
          {file && (
            <div className="mt-3 rounded-xl border border-gray-200 p-2 flex items-center gap-3">
              {preview
                ? <img src={preview} alt="Pré-visualização do comprovativo" className="w-20 h-20 object-cover rounded-lg" />
                : <i className="bi bi-file-earmark-pdf text-4xl text-red-600 px-3"></i>}
              <div className="text-sm min-w-0">
                <p className="font-semibold truncate">{file.name}</p>
                <p className="text-gray-500">{Math.max(1, Math.round(file.size / 1024))} KB</p>
              </div>
            </div>
          )}
          {touched && !file && <p className="text-sm text-red-700 font-semibold mt-1">Escolha a foto ou o PDF do comprovativo.</p>}
        </div>

        <div>
          <label htmlFor="proof-tx" className="block font-semibold text-gray-800 mb-1.5">Código da transacção</label>
          <input id="proof-tx" value={transactionId} onChange={e => setTransactionId(e.target.value)} maxLength={100}
            placeholder="Vem no SMS de confirmação" aria-invalid={touched && !transactionId.trim()}
            className="form-input w-full" />
          {touched && !transactionId.trim() && <p className="text-sm text-red-700 font-semibold mt-1">Escreva o código que veio no SMS ou no recibo.</p>}
        </div>

        <div>
          <label htmlFor="proof-phone" className="block font-semibold text-gray-800 mb-1.5">Número de onde pagou (opcional)</label>
          <input id="proof-phone" type="tel" inputMode="numeric" value={payerPhone} onChange={e => setPayerPhone(e.target.value)}
            maxLength={20} className="form-input w-full" />
        </div>

        {sendError && <p className="text-sm text-red-700" role="alert">{sendError}</p>}
        <button type="submit" disabled={sending || preparing}
          className="btn-primary text-white w-full py-4 rounded-xl font-bold text-lg disabled:opacity-60">
          {sending ? 'A enviar…' : 'Enviar comprovativo'}
        </button>
      </form>
    </>
  )
}

function CancelOrderModal({ open, loading, onConfirm, onClose }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center space-y-4">
        <h3 className="text-lg font-bold text-gray-900">Cancelar este pedido?</h3>
        <p className="text-sm text-gray-600">Se já pagou, não cancele: envie o comprovativo.</p>
        <div className="flex gap-3">
          <button onClick={onClose} disabled={loading} className="flex-1 py-3 rounded-xl border-2 border-gray-200 font-semibold">Voltar</button>
          <button onClick={onConfirm} disabled={loading} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold disabled:opacity-60">
            {loading ? 'A cancelar…' : 'Cancelar pedido'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Página ───────────────────────────────────────────────────────────────────
function OrderPage() {
  const { reference } = useParams()
  const navigate = useNavigate()
  const ent = useEntitlements()
  const [order, setOrder] = useState(null)
  const [payment, setPayment] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [method, setMethod] = useState(null) // null | 'mpesa' | 'proof'
  const [mpesaUnavailable, setMpesaUnavailable] = useState(false)
  const [pollExpired, setPollExpired] = useState(false)
  const [offline, setOffline] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const pollStart = useRef(null)

  const loadOrder = async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true)
    try {
      const o = await api.getOrder(reference, { quiet })
      setOrder(o)
      setPayment(o.latest_payment || null)
      setError('')
      setOffline(false)
    } catch (err) {
      if (quiet && isNetworkError(err)) setOffline(true)
      else if (!quiet) setError(friendlyError(err, 'Não foi possível abrir este pedido.'))
    } finally {
      if (!quiet) setLoading(false)
    }
  }

  useEffect(() => { loadOrder() }, [reference])

  // Ao voltar à app ou quando a rede volta: ler o estado verdadeiro outra vez
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') loadOrder({ quiet: true }) }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reference])

  // Comprovativo em análise / organização por verificar: ir perguntando
  const waitingTeam = order && ['IN_REVIEW', 'AWAITING_APPROVAL'].includes(order.status)
  useEffect(() => {
    if (!waitingTeam) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') loadOrder({ quiet: true })
    }, ORDER_POLL_MS)
    return () => clearInterval(id)
  }, [waitingTeam, reference])

  // Pagamento M-Pesa em curso: 3 s ao início, mais espaçado depois
  const mpesaInProgress = payment?.method === 'MPESA' && PAYMENT_IN_PROGRESS.includes(payment.status)
  useEffect(() => {
    if (!mpesaInProgress || pollExpired) return
    if (!pollStart.current) {
      const created = Date.parse(payment.created_at)
      pollStart.current = Number.isFinite(created) && created <= Date.now() && Date.now() - created < MAX_POLL_MS
        ? created : Date.now()
    }
    let cancelled = false
    let timer
    const tick = async () => {
      if (Date.now() - pollStart.current > MAX_POLL_MS) { setPollExpired(true); return }
      try {
        const p = await api.getPaymentStatus(payment.reference)
        if (cancelled) return
        setOffline(false)
        if (p.status !== payment.status) {
          setPayment(p)
          if (!PAYMENT_IN_PROGRESS.includes(p.status)) {
            if (p.status === 'CONFIRMED') window.dispatchEvent(new Event('entitlements-changed'))
            loadOrder({ quiet: true })
          }
          return
        }
      } catch (err) {
        if (cancelled) return
        setOffline(isNetworkError(err))
      }
      timer = setTimeout(tick, pollDelay(Date.now() - pollStart.current))
    }
    timer = setTimeout(tick, pollDelay(Date.now() - pollStart.current))
    const onOnline = () => { clearTimeout(timer); tick() }
    window.addEventListener('online', onOnline)
    return () => {
      cancelled = true
      clearTimeout(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [mpesaInProgress, payment?.reference, payment?.status, pollExpired])

  // Plano activo: os direitos mudam já, sem sair e voltar a entrar
  const activated = order?.status === 'ACTIVATED'
  useEffect(() => {
    if (activated) window.dispatchEvent(new Event('entitlements-changed'))
  }, [activated])

  const goBack = () => {
    let to = '/feed'
    try { to = sessionStorage.getItem(RETURN_KEY) || to; sessionStorage.removeItem(RETURN_KEY) } catch (_) { /* sem sessionStorage */ }
    navigate(to)
  }

  const cancel = async () => {
    setCancelling(true)
    setCancelError('')
    try {
      const o = await api.cancelOrder(reference)
      setOrder(o)
      setCancelOpen(false)
      window.dispatchEvent(new Event('entitlements-changed'))
    } catch (err) {
      setCancelOpen(false)
      setCancelError(friendlyError(err, 'Não foi possível cancelar o pedido.'))
      loadOrder({ quiet: true })
    } finally {
      setCancelling(false)
    }
  }

  const onPaid = (p) => {
    pollStart.current = Date.now()
    setPollExpired(false)
    setPayment(p)
  }

  const checkAgain = () => {
    pollStart.current = Date.now()
    setPollExpired(false)
    loadOrder({ quiet: true })
  }

  if (loading) return <BillingLayout title="Pedido"><LoadingBlock text="A abrir o pedido…" /></BillingLayout>
  if (error || !order) return <BillingLayout title="Pedido"><ErrorBlock text={error || 'Pedido não encontrado.'} onRetry={() => loadOrder()} /></BillingLayout>

  const account = order.organization
    ? ent.accounts.find(a => a.organization?.id === order.organization)
    : ent.accounts.find(a => a.key === 'individual')
  const sub = account?.state?.subscription
  const activeUntil = sub && sub.plan === order.plan ? sub.current_period_end : null
  const mpesaFailed = payment?.method === 'MPESA' && ['DECLINED', 'EXPIRED'].includes(payment.status)
  const mpesaUnknown = payment?.method === 'MPESA' && payment.status === 'UNKNOWN'
  const canCancel = order.status === 'AWAITING_PAYMENT' && !mpesaInProgress && !mpesaUnknown
  const usedProof = order.status === 'IN_REVIEW' || !!order.rejection_reason

  let body
  if (order.status === 'ACTIVATED') {
    body = (
      <section className="rounded-2xl bg-white border border-gray-100 p-6 text-center space-y-4" role="status">
        <i className="bi bi-check-circle-fill text-6xl text-green-600 block"></i>
        <p className="text-xl font-black text-gray-900">
          O seu plano {order.plan_name} está activo{activeUntil ? ` até ${formatDate(activeUntil)}` : ''}.
        </p>
        <p className="text-sm text-gray-600">Já pode usar tudo o que o plano inclui.</p>
        <button onClick={goBack} className="btn-primary text-white w-full py-4 rounded-xl font-bold text-lg">Voltar onde estava</button>
      </section>
    )
  } else if (order.status === 'CANCELLED') {
    body = (
      <section className="rounded-2xl bg-white border border-gray-100 p-6 text-center space-y-4">
        <p className="text-lg font-bold text-gray-900">Este pedido foi cancelado.</p>
        <Link to="/planos" className="btn-primary text-white block w-full py-3 rounded-xl font-bold">Ver planos</Link>
      </section>
    )
  } else if (order.status === 'REJECTED') {
    body = (
      <section className="rounded-2xl bg-white border border-gray-100 p-6 space-y-4">
        <ProofSteps status="REJECTED" />
        <p className="text-lg font-bold text-gray-900">O pedido foi rejeitado.</p>
        {order.rejection_reason && <p className="text-sm text-gray-700">Motivo: {order.rejection_reason}</p>}
        <p className="text-sm text-gray-600">Se pagou e o pedido foi rejeitado, a equipa IAgroMoz trata do reembolso.</p>
        <Link to="/planos" className="btn-primary text-white block w-full py-3 rounded-xl font-bold text-center">Fazer novo pedido</Link>
      </section>
    )
  } else if (order.status === 'IN_REVIEW') {
    body = (
      <section className="rounded-2xl bg-white border border-gray-100 p-6 space-y-4" role="status">
        <ProofSteps status="IN_REVIEW" />
        <p className="text-lg font-bold text-gray-900">Recebemos o seu comprovativo.</p>
        <p className="text-sm text-gray-700">A equipa IAgroMoz confirma em até 24 horas úteis. Avisamos aqui assim que o plano ficar activo — não precisa de sair da app.</p>
      </section>
    )
  } else if (order.status === 'AWAITING_APPROVAL') {
    body = (
      <section className="rounded-2xl bg-white border border-gray-100 p-6 space-y-4" role="status">
        <p className="text-lg font-bold text-gray-900">Pagamento recebido.</p>
        <p className="text-sm text-gray-700">Estamos a verificar a sua organização. O plano activa-se assim que a verificação terminar.</p>
      </section>
    )
  } else if (mpesaInProgress) {
    body = <MpesaWaiting order={order} payment={payment} startedAt={pollStart.current || Date.now()}
      expired={pollExpired} offline={offline} onCheckAgain={checkAgain} />
  } else if (mpesaUnknown) {
    body = (
      <section className="rounded-2xl bg-white border border-amber-200 p-6 space-y-3" role="status">
        <p className="text-lg font-bold text-gray-900">Ainda não sabemos se o pagamento passou.</p>
        <p className="text-sm text-gray-700">A operadora não respondeu. A equipa IAgroMoz vai confirmar com a M-Pesa e o plano activa-se se o dinheiro tiver saído. <b>Não pague outra vez.</b></p>
      </section>
    )
  } else if (method === 'proof' || mpesaUnavailable || usedProof) {
    body = (
      <>
        {order.rejection_reason && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-800" role="alert">
            <p className="font-bold">O comprovativo anterior foi rejeitado.</p>
            <p>Motivo: {order.rejection_reason}</p>
            <p className="mt-1">Pode enviar outro comprovativo abaixo.</p>
          </div>
        )}
        <ProofPanel order={order} onSent={(o) => { setOrder(o); setPayment(o.latest_payment || null) }}
          unavailableNote={mpesaUnavailable ? 'O pagamento automático por M-Pesa não está disponível neste momento. Pode pagar por transferência e enviar o comprovativo.' : ''} />
        {!mpesaUnavailable && !usedProof && (
          <button onClick={() => setMethod('mpesa')} className="w-full text-sm font-semibold text-green-700 py-2">Prefiro pagar por M-Pesa no telemóvel</button>
        )}
      </>
    )
  } else if (method === 'mpesa' || mpesaFailed) {
    body = <MpesaForm order={order} onPaid={onPaid} onUnavailable={() => setMpesaUnavailable(true)}
      onUseProof={() => setMethod('proof')} previousFailure={mpesaFailed ? paymentFailureText(payment) : ''} />
  } else {
    body = (
      <section className="space-y-3">
        <p className="font-bold text-gray-900 px-1">Como quer pagar?</p>
        <button onClick={() => setMethod('mpesa')} className="w-full rounded-2xl bg-white border-2 border-gray-100 hover:border-green-500 p-5 flex items-center gap-4 text-left">
          <i className="bi bi-phone text-3xl text-red-600"></i>
          <span className="flex-1"><span className="block font-bold text-gray-900">M-Pesa</span><span className="block text-sm text-gray-600">Confirma no telemóvel. O plano activa na hora.</span></span>
          <i className="bi bi-chevron-right text-gray-400"></i>
        </button>
        <button onClick={() => setMethod('proof')} className="w-full rounded-2xl bg-white border-2 border-gray-100 hover:border-green-500 p-5 flex items-center gap-4 text-left">
          <i className="bi bi-receipt text-3xl text-green-700"></i>
          <span className="flex-1"><span className="block font-bold text-gray-900">e-Mola, banco ou outro: enviar comprovativo</span><span className="block text-sm text-gray-600">Paga por transferência e envia a foto. Confirmamos em até 24 horas úteis.</span></span>
          <i className="bi bi-chevron-right text-gray-400"></i>
        </button>
      </section>
    )
  }

  return (
    <BillingLayout title={`Plano ${order.plan_name}`} subtitle={`Pedido ${order.reference}`}>
      <CancelOrderModal open={cancelOpen} loading={cancelling} onConfirm={cancel} onClose={() => setCancelOpen(false)} />

      <section className="rounded-2xl bg-white border border-gray-100 p-4 flex items-center justify-between gap-3">
        <div>
          <p className="font-bold text-gray-900">{order.plan_name} · {PERIOD_LABEL[order.period]}</p>
          <p className="text-2xl font-black text-green-700">{formatMoney(order.amount_expected)}</p>
        </div>
        <StatusChip status={order.status} />
      </section>

      {offline && !mpesaInProgress && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900" role="status">Sem internet. O estado pode estar desactualizado; vamos verificar quando a rede voltar.</div>
      )}
      {cancelError && <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-sm text-red-800" role="alert">{cancelError}</div>}

      {body}

      {canCancel && (
        <button onClick={() => setCancelOpen(true)} className="w-full text-sm font-semibold text-gray-500 py-3">Cancelar pedido</button>
      )}
    </BillingLayout>
  )
}

export default OrderPage
