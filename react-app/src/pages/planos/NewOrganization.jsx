import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import { BillingLayout, LoadingBlock, ErrorBlock, friendlyError } from './BillingLayout'
import { profileFromRole } from '../../utils/billing'

// Pedir conta Empresa: o tipo vem do servidor (só os do perfil da pessoa, de
// categoria Empresa). Os documentos ainda são pedidos pela equipa fora da app.
function NewOrganization() {
  const navigate = useNavigate()
  const { userRole } = useAuth()
  const profile = profileFromRole(userRole)
  const [types, setTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ org_type: '', name: '', nuit: '' })
  const [touched, setTouched] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const list = await api.getUserTypes(profile)
      const company = (list || []).filter(t => t.suggested_category === 'COMPANY')
      setTypes(company)
      if (company.length === 1) setForm(f => ({ ...f, org_type: company[0].code }))
    } catch (err) {
      setError(friendlyError(err, 'Não foi possível carregar os tipos de organização.'))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [profile])

  const selected = types.find(t => t.code === form.org_type)
  const nuit = form.nuit.trim()
  const nuitOk = !nuit || /^\d{9}$/.test(nuit)

  const submit = async (e) => {
    e.preventDefault()
    setTouched(true)
    if (!form.org_type || !form.name.trim() || !nuitOk) return
    setSending(true)
    setSendError('')
    try {
      const org = await api.createOrganization({ org_type: form.org_type, name: form.name.trim(), ...(nuit ? { nuit } : {}) })
      window.dispatchEvent(new Event('entitlements-changed'))
      navigate(`/planos?conta=org-${org.id}`, { replace: true })
    } catch (err) {
      setSendError(friendlyError(err, 'Não foi possível criar a conta Empresa.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <BillingLayout title="Conta Empresa" subtitle="Para cooperativas, associações, lojas e empresas">
      {loading ? <LoadingBlock />
        : error ? <ErrorBlock text={error} onRetry={load} />
        : types.length === 0 ? (
          <div className="rounded-2xl bg-white border border-gray-100 p-6 text-sm text-gray-700">Ainda não há contas Empresa para o seu perfil.</div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 text-sm text-blue-900">
              A conta Empresa é uma conta à parte, com plano próprio. A sua conta pessoal continua igual. Quem aparece nos produtos e reservas da Empresa é a organização.
            </div>

            <fieldset className="space-y-2">
              <legend className="font-bold text-gray-900 mb-2 px-1">Que tipo de organização é?</legend>
              {types.map(t => (
                <label key={t.code} className={`block rounded-2xl border-2 p-4 cursor-pointer bg-white ${form.org_type === t.code ? 'border-green-600' : 'border-gray-100'}`}>
                  <input type="radio" name="org_type" value={t.code} checked={form.org_type === t.code}
                    onChange={() => setForm(f => ({ ...f, org_type: t.code }))} className="sr-only" />
                  <span className="flex items-start gap-3">
                    <i className={`bi ${form.org_type === t.code ? 'bi-check-circle-fill text-green-600' : 'bi-circle text-gray-300'} text-xl`}></i>
                    <span>
                      <span className="block font-bold text-gray-900">{t.name}</span>
                      {t.examples && <span className="block text-sm text-gray-600">{t.examples}</span>}
                    </span>
                  </span>
                </label>
              ))}
              {touched && !form.org_type && <p className="text-sm text-red-700 font-semibold">Escolha o tipo de organização.</p>}
            </fieldset>

            {selected?.required_documents?.length > 0 && (
              <div className="rounded-2xl bg-white border border-gray-100 p-4 text-sm text-gray-700">
                <p className="font-bold text-gray-900 mb-1">Vai precisar de:</p>
                <ul className="list-disc pl-5 space-y-0.5">{selected.required_documents.map(d => <li key={d}>{d}</li>)}</ul>
                <p className="mt-2 text-gray-600">A equipa IAgroMoz entra em contacto para receber estes documentos.</p>
              </div>
            )}

            <div className="rounded-2xl bg-white border border-gray-100 p-4 space-y-4">
              <div>
                <label htmlFor="org-name" className="block font-semibold text-gray-800 mb-1.5">Nome da organização</label>
                <input id="org-name" value={form.name} maxLength={200} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="Ex.: Cooperativa Agrícola de Chókwè" aria-invalid={touched && !form.name.trim()} className="form-input w-full" />
                {touched && !form.name.trim() && <p className="text-sm text-red-700 font-semibold mt-1">Escreva o nome da organização.</p>}
              </div>
              <div>
                <label htmlFor="org-nuit" className="block font-semibold text-gray-800 mb-1.5">NUIT</label>
                <input id="org-nuit" value={form.nuit} inputMode="numeric" maxLength={9} onChange={e => setForm(f => ({ ...f, nuit: e.target.value }))}
                  placeholder="9 dígitos" aria-invalid={touched && !nuitOk} className="form-input w-full" />
                {touched && !nuitOk && <p className="text-sm text-red-700 font-semibold mt-1">O NUIT tem 9 dígitos.</p>}
              </div>
            </div>

            {sendError && <p className="text-sm text-red-700" role="alert">{sendError}</p>}
            <button type="submit" disabled={sending} className="btn-primary text-white w-full py-4 rounded-xl font-bold text-lg disabled:opacity-60">
              {sending ? 'A criar…' : 'Criar conta Empresa'}
            </button>
            <p className="text-xs text-gray-500 text-center">A organização fica por verificar. Pode escolher e pagar o plano já.</p>
          </form>
        )}
    </BillingLayout>
  )
}

export default NewOrganization
