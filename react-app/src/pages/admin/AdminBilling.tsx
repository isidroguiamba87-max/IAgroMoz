import { useEffect, useState } from 'react'
import api from '../../services/api'
import { SectionHeader, Table } from './AdminComponents'
import { formatDateTime, formatMoney, ORDER_STATUS, TONE_CLASSES } from '../../utils/billing'

// Planos e pagamentos: fila de comprovativos, pagamentos M-Pesa por esclarecer,
// organizações por verificar, procura de pedidos e reconciliação.

const TABS = [
  { id: 'proofs', label: 'Comprovativos', icon: 'bi-receipt' },
  { id: 'payments', label: 'M-Pesa por esclarecer', icon: 'bi-phone' },
  { id: 'organizations', label: 'Organizações', icon: 'bi-building' },
  { id: 'orders', label: 'Pedidos', icon: 'bi-search' },
  { id: 'reconciliation', label: 'Reconciliação', icon: 'bi-clipboard-check' },
]

const STATUS_TONE: Record<string, string> = {
  SUBMITTED: 'amber', APPROVED: 'green', REJECTED: 'red', PENDING_REVIEW: 'amber', SUSPENDED: 'gray',
  UNKNOWN: 'amber', IN_REVIEW: 'blue', PENDING: 'gray', PROCESSING: 'blue', CONFIRMED: 'green',
  DECLINED: 'red', EXPIRED: 'gray', REFUNDED: 'gray',
}

function Chip({ status }: { status: string }) {
  const tone = ORDER_STATUS[status]?.tone || STATUS_TONE[status] || 'gray'
  const label = ORDER_STATUS[status]?.label || status
  return <span className={`inline-flex px-2.5 py-1 rounded-full text-[11px] font-semibold ${TONE_CLASSES[tone]}`}>{label}</span>
}

function errText(err: any, fallback: string) {
  return err?.fields ? Object.values(err.fields).flat().join(' ') : err?.message || fallback
}

function Pager({ data, page, onPage }: any) {
  if (!data?.next && !data?.previous) return null
  return (
    <div className="flex items-center justify-end gap-2 text-sm">
      <button disabled={!data.previous} onClick={() => onPage(page - 1)} className="px-3 py-1.5 rounded-xl border disabled:opacity-40">Anterior</button>
      <span className="text-gray-500">Página {page}</span>
      <button disabled={!data.next} onClick={() => onPage(page + 1)} className="px-3 py-1.5 rounded-xl border disabled:opacity-40">Seguinte</button>
    </div>
  )
}

function Modal({ title, children, onClose }: any) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <h3 className="text-lg font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} aria-label="Fechar" className="text-gray-500 hover:text-gray-800"><i className="bi bi-x-lg" /></button>
        </div>
        <div className="p-6 space-y-4">{children}</div>
      </div>
    </div>
  )
}

// ─── Comprovativos ────────────────────────────────────────────────────────────
function ProofDetail({ id, onClose, onDone }: any) {
  const [proof, setProof] = useState<any>(null)
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [fileError, setFileError] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let url: string | null = null
    api.getAdminProof(id).then((p: any) => { setProof(p); setAmount(p.order?.amount_expected || '') }).catch((e: any) => setError(errText(e, 'Erro ao carregar.')))
    api.getAdminProofFile(id).then((blob: Blob) => { url = URL.createObjectURL(blob); setFileUrl(url) }).catch((e: any) => setFileError(errText(e, 'Não foi possível abrir o ficheiro.')))
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [id])

  const act = async (fn: () => Promise<any>) => {
    setBusy(true)
    setError('')
    try { await fn(); onDone() } catch (e: any) { setError(errText(e, 'A acção falhou.')) } finally { setBusy(false) }
  }

  if (!proof) return <Modal title="Comprovativo" onClose={onClose}>{error || 'A carregar…'}</Modal>
  const o = proof.order || {}
  const isPdf = String(proof.content_type).includes('pdf')

  return (
    <Modal title={`Comprovativo — ${o.reference}`} onClose={onClose}>
      <div className="grid md:grid-cols-2 gap-6">
        <div className="rounded-2xl border bg-gray-50 min-h-[320px] flex items-center justify-center overflow-hidden">
          {fileError ? <p className="text-sm text-red-700 p-4">{fileError}</p>
            : !fileUrl ? <p className="text-sm text-gray-500">A carregar o ficheiro…</p>
            : isPdf ? <iframe src={fileUrl} title="Comprovativo PDF" className="w-full h-[480px]" />
            : <img src={fileUrl} alt="Comprovativo" className="max-h-[480px] object-contain" />}
        </div>
        <dl className="text-sm space-y-2">
          <div><dt className="text-gray-500">Estado</dt><dd><Chip status={proof.status} /></dd></div>
          <div><dt className="text-gray-500">Pedido</dt><dd className="font-semibold">{o.reference} · {o.plan} · {o.category} · {o.period}</dd></div>
          {o.organization && <div><dt className="text-gray-500">Organização</dt><dd>{o.organization}</dd></div>}
          <div><dt className="text-gray-500">Valor esperado</dt><dd className="font-black text-lg">{formatMoney(o.amount_expected)}</dd></div>
          <div><dt className="text-gray-500">Valor declarado</dt><dd>{proof.declared_amount ? formatMoney(proof.declared_amount) : '—'}</dd></div>
          <div><dt className="text-gray-500">ID da transacção declarado</dt><dd className="font-mono">{proof.declared_transaction_id || '—'}</dd></div>
          <div><dt className="text-gray-500">Telefone do pagador</dt><dd>{proof.payer_msisdn_masked || '—'}</dd></div>
          <div><dt className="text-gray-500">Enviado por</dt><dd>{proof.submitted_by?.name} · {proof.submitted_by?.email}</dd></div>
          <div><dt className="text-gray-500">Recebido</dt><dd>{formatDateTime(proof.created_at)}</dd></div>
          {proof.reviewed_by && <div><dt className="text-gray-500">Revisto por</dt><dd>{proof.reviewed_by.name} · {formatDateTime(proof.reviewed_at)} {proof.review_reason && `— ${proof.review_reason}`}</dd></div>}
        </dl>
      </div>

      {proof.status === 'SUBMITTED' && (
        <div className="grid md:grid-cols-2 gap-4 border-t pt-4">
          <div className="space-y-2">
            <label className="block text-sm font-semibold">Valor recebido (tem de ser igual ao esperado)</label>
            <input value={amount} onChange={e => setAmount(e.target.value)} className="form-input w-full" inputMode="decimal" />
            <button disabled={busy || !amount} onClick={() => act(() => api.approveProof(id, amount))}
              className="w-full py-2.5 rounded-2xl bg-green-600 text-white font-bold disabled:opacity-50">Aprovar e activar o plano</button>
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-semibold">Motivo da rejeição (obrigatório, o cliente vê)</label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={2} className="form-input w-full" />
            <button disabled={busy || !reason.trim()} onClick={() => act(() => api.rejectProof(id, reason.trim()))}
              className="w-full py-2.5 rounded-2xl bg-red-600 text-white font-bold disabled:opacity-50">Rejeitar</button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </Modal>
  )
}

function ProofsTab() {
  const [status, setStatus] = useState('SUBMITTED')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await api.getAdminProofs({ status, page })) } catch (e: any) { setError(errText(e, 'Erro ao carregar.')) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [status, page])

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">
        {['SUBMITTED', 'APPROVED', 'REJECTED', 'ALL'].map(s => (
          <button key={s} onClick={() => { setStatus(s); setPage(1) }}
            className={`px-4 py-2 rounded-2xl text-sm font-semibold ${status === s ? 'bg-green-950 text-white' : 'bg-white border'}`}>
            {{ SUBMITTED: 'Por analisar', APPROVED: 'Aprovados', REJECTED: 'Rejeitados', ALL: 'Todos' }[s]}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Table loading={loading} rows={data?.results} empty="Sem comprovativos nesta fila."
        cols={[
          { key: 'ref', label: 'Pedido', render: (r: any) => <span className="font-semibold">{r.order?.reference}</span> },
          { key: 'plan', label: 'Plano', render: (r: any) => `${r.order?.plan} · ${r.order?.category}` },
          { key: 'amount', label: 'Valor', render: (r: any) => formatMoney(r.order?.amount_expected) },
          { key: 'who', label: 'Cliente', render: (r: any) => r.submitted_by?.email },
          { key: 'at', label: 'Recebido', render: (r: any) => formatDateTime(r.created_at) },
          { key: 'status', label: 'Estado', render: (r: any) => <Chip status={r.status} /> },
          { key: 'open', label: '', render: (r: any) => <button onClick={() => setOpenId(r.id)} className="text-green-700 font-semibold">Abrir</button> },
        ]} />
      <Pager data={data} page={page} onPage={setPage} />
      {openId && <ProofDetail id={openId} onClose={() => setOpenId(null)} onDone={() => { setOpenId(null); load() }} />}
    </div>
  )
}

// ─── Pagamentos M-Pesa ────────────────────────────────────────────────────────
function ResolveModal({ payment, onClose, onDone }: any) {
  const [outcome, setOutcome] = useState('CONFIRMED')
  const [txId, setTxId] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = outcome === 'CONFIRMED' ? !!txId.trim() : !!reason.trim()

  const submit = async () => {
    setBusy(true); setError('')
    try {
      await api.resolveAdminPayment(payment.reference, outcome === 'CONFIRMED'
        ? { outcome, provider_transaction_id: txId.trim(), ...(reason.trim() ? { reason: reason.trim() } : {}) }
        : { outcome, reason: reason.trim() })
      onDone()
    } catch (e: any) { setError(errText(e, 'Não foi possível resolver.')) } finally { setBusy(false) }
  }

  return (
    <Modal title={`Resolver pagamento ${payment.order_reference}`} onClose={onClose}>
      <p className="text-sm text-gray-600">Verifique primeiro a transacção no portal M-Pesa. {formatMoney(payment.amount_expected)} · {payment.msisdn_masked} · {payment.customer?.email}</p>
      <div className="flex gap-2">
        {[['CONFIRMED', 'O dinheiro entrou'], ['DECLINED', 'Não houve pagamento']].map(([v, l]) => (
          <button key={v} onClick={() => setOutcome(v)} className={`flex-1 py-2.5 rounded-2xl text-sm font-semibold ${outcome === v ? 'bg-green-950 text-white' : 'border'}`}>{l}</button>
        ))}
      </div>
      {outcome === 'CONFIRMED' && (
        <div><label className="block text-sm font-semibold mb-1">ID da transacção M-Pesa (obrigatório)</label>
          <input value={txId} onChange={e => setTxId(e.target.value)} maxLength={100} className="form-input w-full font-mono" /></div>
      )}
      <div><label className="block text-sm font-semibold mb-1">Justificação {outcome === 'DECLINED' ? '(obrigatória)' : '(opcional)'}</label>
        <textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={2} className="form-input w-full" /></div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button disabled={busy || !valid} onClick={submit} className="w-full py-3 rounded-2xl bg-green-600 text-white font-bold disabled:opacity-50">Registar resultado</button>
    </Modal>
  )
}

function PaymentsTab() {
  const [status, setStatus] = useState('UNKNOWN')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [target, setTarget] = useState<any>(null)

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await api.getAdminBillingPayments({ status, page })) } catch (e: any) { setError(errText(e, 'Erro ao carregar.')) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [status, page])

  return (
    <div className="space-y-4">
      <select value={status} onChange={e => { setStatus(e.target.value); setPage(1) }} className="form-input max-w-xs">
        {['UNKNOWN', 'IN_REVIEW', 'PENDING', 'PROCESSING', 'CONFIRMED', 'DECLINED', 'EXPIRED', 'REFUNDED', 'ALL'].map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Table loading={loading} rows={data?.results} empty="Nada por esclarecer."
        cols={[
          { key: 'order', label: 'Pedido', render: (r: any) => <span className="font-semibold">{r.order_reference}</span> },
          { key: 'method', label: 'Método', render: (r: any) => `${r.method} · ${r.provider}` },
          { key: 'amount', label: 'Valor', render: (r: any) => formatMoney(r.amount_expected) },
          { key: 'who', label: 'Cliente', render: (r: any) => r.customer?.email },
          { key: 'phone', label: 'Número', render: (r: any) => r.msisdn_masked || '—' },
          { key: 'at', label: 'Criado', render: (r: any) => formatDateTime(r.created_at) },
          { key: 'status', label: 'Estado', render: (r: any) => <Chip status={r.status} /> },
          { key: 'act', label: '', render: (r: any) => r.status === 'UNKNOWN' && <button onClick={() => setTarget(r)} className="text-green-700 font-semibold">Resolver</button> },
        ]} />
      <Pager data={data} page={page} onPage={setPage} />
      {target && <ResolveModal payment={target} onClose={() => setTarget(null)} onDone={() => { setTarget(null); load() }} />}
    </div>
  )
}

// ─── Organizações ─────────────────────────────────────────────────────────────
function OrganizationsTab() {
  const [status, setStatus] = useState('PENDING_REVIEW')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rejecting, setRejecting] = useState<any>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await api.getAdminOrganizations({ status, page })) } catch (e: any) { setError(errText(e, 'Erro ao carregar.')) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [status, page])

  const act = async (fn: () => Promise<any>) => {
    setBusy(true); setError('')
    try { await fn(); setRejecting(null); setReason(''); load() } catch (e: any) { setError(errText(e, 'A acção falhou.')) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">
        {['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED', 'ALL'].map(s => (
          <button key={s} onClick={() => { setStatus(s); setPage(1) }} className={`px-4 py-2 rounded-2xl text-sm font-semibold ${status === s ? 'bg-green-950 text-white' : 'bg-white border'}`}>
            {{ PENDING_REVIEW: 'Por verificar', APPROVED: 'Aprovadas', REJECTED: 'Rejeitadas', SUSPENDED: 'Suspensas', ALL: 'Todas' }[s]}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Table loading={loading} rows={data?.results} empty="Sem organizações neste estado."
        cols={[
          { key: 'name', label: 'Organização', render: (r: any) => <span className="font-semibold">{r.name}</span> },
          { key: 'type', label: 'Tipo', render: (r: any) => r.org_type_name || r.org_type },
          { key: 'nuit', label: 'NUIT', render: (r: any) => r.nuit || '—' },
          { key: 'owner', label: 'Dono', render: (r: any) => r.owner?.email },
          { key: 'docs', label: 'Documentos pedidos', render: (r: any) => (r.required_documents || []).join(', ') || '—' },
          { key: 'paid', label: 'Pagos à espera', render: (r: any) => (r.paid_orders_waiting || []).join(', ') || '—' },
          { key: 'status', label: 'Estado', render: (r: any) => <Chip status={r.approval_status} /> },
          { key: 'act', label: '', render: (r: any) => r.approval_status === 'PENDING_REVIEW' && (
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => act(() => api.approveOrganization(r.id))} className="text-green-700 font-semibold">Aprovar</button>
              <button disabled={busy} onClick={() => setRejecting(r)} className="text-red-700 font-semibold">Rejeitar</button>
            </div>
          ) },
        ]} />
      <Pager data={data} page={page} onPage={setPage} />
      {rejecting && (
        <Modal title={`Rejeitar ${rejecting.name}`} onClose={() => setRejecting(null)}>
          {(rejecting.paid_orders_waiting || []).length > 0 && <p className="text-sm text-amber-800 bg-amber-50 rounded-2xl p-3">Esta organização tem pedidos pagos. Ao rejeitar, ficam rejeitados e é preciso tratar do reembolso.</p>}
          <label className="block text-sm font-semibold">Motivo (obrigatório)</label>
          <textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={3} className="form-input w-full" />
          <button disabled={busy || !reason.trim()} onClick={() => act(() => api.rejectOrganization(rejecting.id, reason.trim()))} className="w-full py-3 rounded-2xl bg-red-600 text-white font-bold disabled:opacity-50">Rejeitar organização</button>
        </Modal>
      )}
    </div>
  )
}

// ─── Pedidos ──────────────────────────────────────────────────────────────────
function OrdersTab() {
  const [filters, setFilters] = useState({ status: '', reference: '', email: '' })
  const [applied, setApplied] = useState(filters)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true); setError('')
    api.getAdminBillingOrders({ ...applied, page }).then(setData).catch((e: any) => setError(errText(e, 'Erro ao carregar.'))).finally(() => setLoading(false))
  }, [applied, page])

  return (
    <div className="space-y-4">
      <form onSubmit={e => { e.preventDefault(); setPage(1); setApplied(filters) }} className="flex flex-wrap gap-2">
        <input placeholder="Referência (IAG-…)" value={filters.reference} onChange={e => setFilters(f => ({ ...f, reference: e.target.value.trim() }))} className="form-input w-48" />
        <input placeholder="Email do cliente" type="email" value={filters.email} onChange={e => setFilters(f => ({ ...f, email: e.target.value.trim() }))} className="form-input w-60" />
        <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))} className="form-input w-56">
          <option value="">Todos os estados</option>
          {Object.entries(ORDER_STATUS).map(([k, v]: any) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <button className="px-5 py-2 rounded-2xl bg-green-950 text-white font-semibold">Procurar</button>
      </form>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Table loading={loading} rows={data?.results} empty="Nenhum pedido encontrado."
        cols={[
          { key: 'reference', label: 'Referência', render: (r: any) => <span className="font-semibold">{r.reference}</span> },
          { key: 'who', label: 'Cliente', render: (r: any) => r.customer?.email },
          { key: 'plan', label: 'Plano', render: (r: any) => `${r.plan_name} · ${r.category} · ${r.period}` },
          { key: 'kind', label: 'Tipo', render: (r: any) => r.kind },
          { key: 'amount', label: 'Valor', render: (r: any) => formatMoney(r.amount_expected) },
          { key: 'pay', label: 'Pagamento', render: (r: any) => r.latest_payment ? `${r.latest_payment.method} · ${r.latest_payment.status}` : '—' },
          { key: 'at', label: 'Criado', render: (r: any) => formatDateTime(r.created_at) },
          { key: 'status', label: 'Estado', render: (r: any) => <Chip status={r.status} /> },
        ]} />
      <Pager data={data} page={page} onPage={setPage} />
    </div>
  )
}

// ─── Reconciliação ────────────────────────────────────────────────────────────
const RECON_LABELS: Record<string, string> = {
  confirmed_not_activated: 'Confirmados sem plano activo',
  activated_now: 'Activados agora',
  activation_failures: 'Falhas de activação',
  active_without_coverage: 'Subscrições activas sem pagamento',
  duplicate_confirmations: 'Confirmações duplicadas',
  amount_divergences: 'Valores diferentes do esperado',
  stale_pending: 'Pendentes há demasiado tempo',
  stuck_processing: 'Presos em processamento',
  unknown_pending_query: 'Desconhecidos por consultar',
  resolved_by_query: 'Resolvidos por consulta',
  stale_manual_reviews: 'Comprovativos parados',
}

function ReconciliationTab() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (apply = false) => {
    apply ? setBusy(true) : setLoading(true)
    setError('')
    try { setData(apply ? await api.applyReconciliation() : await api.getReconciliation()) } catch (e: any) { setError(errText(e, 'Erro na reconciliação.')) } finally { setLoading(false); setBusy(false) }
  }
  useEffect(() => { run() }, [])

  if (loading) return <p className="text-sm text-gray-500">A gerar o relatório…</p>
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 flex-wrap">
        <p className="text-lg font-bold">{data?.issues ?? 0} problema(s) por resolver</p>
        <button onClick={() => run()} className="px-4 py-2 rounded-2xl border font-semibold">Actualizar</button>
        <button disabled={busy} onClick={() => run(true)} className="px-4 py-2 rounded-2xl bg-green-950 text-white font-semibold disabled:opacity-50">
          {busy ? 'A aplicar…' : 'Aplicar correcções seguras'}
        </button>
      </div>
      <p className="text-xs text-gray-500">As correcções seguras activam planos já confirmados e passam tentativas presas para "por esclarecer". Não cobram nem reembolsam ninguém.</p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="grid md:grid-cols-2 gap-3">
        {Object.entries(data?.report || {}).map(([k, list]: any) => (
          <div key={k} className={`rounded-2xl border p-4 bg-white ${list.length ? 'border-amber-300' : ''}`}>
            <p className="font-semibold text-gray-900">{RECON_LABELS[k] || k} <span className="text-gray-500">({list.length})</span></p>
            {list.length > 0 && <p className="text-xs font-mono text-gray-600 mt-1 break-all">{list.join(', ')}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}

function AdminBilling() {
  const [tab, setTab] = useState('proofs')
  return (
    <div className="space-y-6">
      <SectionHeader title="Planos e pagamentos" subtitle="Aprovar comprovativos, esclarecer pagamentos M-Pesa e verificar organizações. Os planos activam-se sozinhos quando aprova." />
      <div className="flex gap-2 flex-wrap">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-3xl text-sm font-semibold ${tab === t.id ? 'bg-green-950 text-white shadow' : 'bg-white border text-gray-700'}`}>
            <i className={`bi ${t.icon}`} /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'proofs' && <ProofsTab />}
      {tab === 'payments' && <PaymentsTab />}
      {tab === 'organizations' && <OrganizationsTab />}
      {tab === 'orders' && <OrdersTab />}
      {tab === 'reconciliation' && <ReconciliationTab />}
    </div>
  )
}

export default AdminBilling
