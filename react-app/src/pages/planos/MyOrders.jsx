import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../services/api'
import { BillingLayout, LoadingBlock, ErrorBlock, friendlyError } from './BillingLayout'
import { formatDate, formatMoney, ORDER_KIND, ORDER_STATUS, PERIOD_LABEL, TONE_CLASSES } from '../../utils/billing'

function MyOrders() {
  const [orders, setOrders] = useState([])
  const [next, setNext] = useState(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  const load = async (p = 1) => {
    p === 1 ? setLoading(true) : setLoadingMore(true)
    setError('')
    try {
      const data = await api.getOrders(p)
      const list = data?.results || []
      setOrders(prev => (p === 1 ? list : [...prev, ...list]))
      setNext(data?.next || null)
      setPage(p)
    } catch (err) {
      setError(friendlyError(err, 'Não foi possível carregar os seus pedidos.'))
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }

  useEffect(() => { load(1) }, [])

  return (
    <BillingLayout title="Os meus pedidos" subtitle="Planos que pediu e o estado de cada um"
      action={
        <button onClick={() => load(1)} aria-label="Actualizar" className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-600">
          <i className="bi bi-arrow-clockwise text-lg"></i>
        </button>
      }>
      {loading ? <LoadingBlock text="A carregar os pedidos…" />
        : error && orders.length === 0 ? <ErrorBlock text={error} onRetry={() => load(1)} />
        : orders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-gray-100 p-8 text-center space-y-3">
            <p className="text-gray-700">Ainda não fez nenhum pedido.</p>
            <Link to="/planos" className="btn-primary text-white inline-block px-6 py-3 rounded-xl font-bold">Ver planos</Link>
          </div>
        ) : (
          <ul className="space-y-3">
            {orders.map(o => {
              const s = ORDER_STATUS[o.status] || { label: o.status, tone: 'gray' }
              return (
                <li key={o.reference}>
                  <Link to={`/planos/pedido/${o.reference}`} className="block rounded-2xl bg-white border border-gray-100 p-4 hover:border-green-300">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900">{o.plan_name} · {PERIOD_LABEL[o.period]}</p>
                        <p className="text-sm text-gray-600">{ORDER_KIND[o.kind] || ''} · {formatDate(o.created_at)}</p>
                        <p className="text-xs text-gray-400 mt-0.5">{o.reference}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-black text-gray-900">{formatMoney(o.amount_expected)}</p>
                        <span className={`inline-block mt-1 rounded-full text-xs font-bold px-2.5 py-0.5 ${TONE_CLASSES[s.tone]}`}>{s.label}</span>
                      </div>
                    </div>
                    {o.status === 'AWAITING_PAYMENT' && <p className="text-sm font-semibold text-green-700 mt-2">Continuar ou cancelar →</p>}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      {error && orders.length > 0 && <ErrorBlock text={error} />}
      {next && !loading && (
        <button onClick={() => load(page + 1)} disabled={loadingMore} className="w-full py-3 rounded-xl border-2 border-gray-200 font-semibold text-gray-700 disabled:opacity-60">
          {loadingMore ? 'A carregar…' : 'Ver mais'}
        </button>
      )}
    </BillingLayout>
  )
}

export default MyOrders
