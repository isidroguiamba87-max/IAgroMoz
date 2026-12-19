import { useCallback, useEffect, useState } from 'react'
import api from '../../services/api'
import { Badge, SectionHeader, Table } from './AdminComponents'

// Pedidos para passar a Produtor feitos no Mercado e nas Técnicas
// (POST /users/upgrade-to-producer/). Antes só existiam no Dashboard.jsx
// antigo, onde o botão Aprovar nunca funcionou (faltava o utilizador).
function AdminUpgrades() {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('PENDING')
  const [actionLoading, setActionLoading] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.getUpgradeRequests({ status: statusFilter })
      setRequests(Array.isArray(data) ? data : data.results || [])
    } catch (err) {
      setRequests([])
      setMessage(err?.message || 'Não foi possível carregar os pedidos.')
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => { load() }, [load])

  const decide = async (row, decision) => {
    const verb = decision === 'APPROVED' ? 'Aprovar' : 'Rejeitar'
    if (!window.confirm(`${verb} o pedido de ${row.user_name || row.user_email}?`)) return
    setActionLoading(`${row.id}-${decision}`)
    setMessage('')
    try {
      await api.approveUpgrade(row.user_id, decision)
      setMessage(decision === 'APPROVED' ? 'Pedido aprovado: o utilizador passou a Produtor.' : 'Pedido rejeitado.')
      load()
    } catch (err) {
      setMessage(err?.message || 'Erro ao decidir o pedido.')
    } finally {
      setActionLoading('')
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeader title="Pedidos para Produtor" subtitle="Pedidos feitos no Mercado e nas Técnicas para passar a Produtor." />

      <div className="grid gap-3 sm:grid-cols-3">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="rounded-3xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
          <option value="PENDING">Pendentes</option>
          <option value="APPROVED">Aprovados</option>
          <option value="REJECTED">Rejeitados</option>
        </select>
        <button onClick={load} className="rounded-3xl bg-green-950 px-4 py-3 text-sm font-semibold text-white hover:bg-green-800">Atualizar pedidos</button>
      </div>

      {message && <div className="rounded-3xl border border-green-100 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}

      <div className="rounded-3xl overflow-hidden border border-gray-200 bg-white shadow-sm">
        <Table
          loading={loading}
          empty="Nenhum pedido encontrado."
          cols={[
            { key: 'user_name', label: 'Utilizador', render: row => (
              <div>
                <p className="font-semibold text-gray-800">{row.user_name || '—'}</p>
                <p className="text-xs text-gray-500">{row.user_email}</p>
              </div>
            ) },
            { key: 'contact', label: 'Contacto' },
            { key: 'farm_address', label: 'Exploração / motivo' },
            { key: 'status', label: 'Estado', render: row => <Badge status={row.status} /> },
            { key: 'created_at', label: 'Data', render: row => row.created_at ? new Date(row.created_at).toLocaleDateString('pt-PT') : '—' },
            { key: 'actions', label: 'Ações', render: row => row.status === 'PENDING' ? (
              <div className="flex gap-2">
                <button disabled={!!actionLoading} onClick={() => decide(row, 'APPROVED')} className="rounded-2xl border border-green-200 bg-green-50 px-3 py-1 text-xs font-semibold text-green-700 hover:bg-green-100 disabled:opacity-50">Aprovar</button>
                <button disabled={!!actionLoading} onClick={() => decide(row, 'REJECTED')} className="rounded-2xl border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">Rejeitar</button>
              </div>
            ) : '—' },
          ]}
          rows={requests}
        />
      </div>
    </div>
  )
}

export default AdminUpgrades
