import { useState } from 'react'
import api from '../services/api'

// Passa a conta de Normal a Produtor na hora (POST /users/upgrade-role/),
// o mesmo fluxo do Perfil. Substitui o antigo pedido à espera do admin.
// Depois do sucesso recarrega a app em `redirectTo`, para o menu, as rotas
// e as permissões lerem o novo perfil desde o início.
function BecomeProducerModal({ onClose, reason = 'publicar', redirectTo }) {
  const [contact, setContact] = useState(localStorage.getItem('userContact') || '')
  const [farmAddress, setFarmAddress] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await api.upgradeRole({ role: 'PRODUCER', contact: contact.trim(), farm_address: farmAddress.trim() })
      localStorage.setItem('userRole', 'producer')
      window.location.href = redirectTo || window.location.pathname
    } catch (err) {
      const msg = err?.data
        ? Object.values(err.data).map(v => (Array.isArray(v) ? v.join(', ') : v)).join(' | ')
        : (err?.message || 'Não foi possível mudar o perfil.')
      setError(msg)
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Passar a Produtor</h3>
            <p className="text-xs text-gray-500">Para {reason}</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="tap text-gray-400 hover:text-gray-600">
            <i className="bi bi-x-lg text-xl"></i>
          </button>
        </div>
        <div className="bg-green-50 border border-green-200 rounded-xl px-3 py-2 mb-4 flex items-start gap-2">
          <i className="bi bi-info-circle text-green-700 mt-0.5"></i>
          <p className="text-green-800 text-xs">
            A mudança é imediata. Depois pode publicar produtos e técnicas.
            Para vender como loja ou empresa, use "Mudar de perfil" no Perfil.
          </p>
        </div>
        {error && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl mb-3 text-sm">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-gray-700 font-medium mb-1 text-sm">Contacto (telefone) *</label>
            <input type="tel" value={contact} onChange={e => setContact(e.target.value)}
              className="form-input w-full px-3 py-2.5 rounded-xl text-sm" placeholder="+258 84 XXX XXXX" required />
          </div>
          <div>
            <label className="block text-gray-700 font-medium mb-1 text-sm">Endereço da exploração *</label>
            <textarea value={farmAddress} onChange={e => setFarmAddress(e.target.value)}
              className="form-input w-full px-3 py-2.5 rounded-xl text-sm resize-none" rows={3}
              placeholder="Ex: Bairro Central, Manica..." required minLength={5} />
          </div>
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border-2 border-gray-200 text-gray-700 font-semibold text-sm hover:bg-gray-50">Cancelar</button>
            <button type="submit" disabled={loading}
              className="flex-1 py-2.5 rounded-xl btn-primary text-white font-semibold text-sm disabled:opacity-50">
              {loading ? 'A mudar...' : 'Passar a Produtor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default BecomeProducerModal
