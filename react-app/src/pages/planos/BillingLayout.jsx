import { useNavigate } from 'react-router-dom'
import DesktopSidebar from '../../components/DesktopSidebar'
import MobileNav from '../../components/MobileNav'

// Moldura comum das páginas de planos e pagamentos (mesmo padrão de Minhas Reservas)
export function BillingLayout({ title, subtitle, onBack, action, children }) {
  const navigate = useNavigate()
  return (
    <div className="min-h-screen bg-[#F8FAF8] flex pb-20 lg:pb-0">
      <DesktopSidebar />
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white sticky top-0 z-40 border-b border-gray-100">
          <div className="px-4 py-4 flex items-center gap-3">
            <button onClick={onBack || (() => navigate(-1))} aria-label="Voltar"
              className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-600">
              <i className="bi bi-arrow-left text-lg"></i>
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-black text-gray-900 truncate">{title}</h1>
              {subtitle && <p className="text-xs text-gray-500 truncate">{subtitle}</p>}
            </div>
            {action}
          </div>
        </header>
        <main className="flex-1 px-4 py-4 max-w-2xl mx-auto w-full space-y-4">{children}</main>
      </div>
      <MobileNav />
    </div>
  )
}

export function LoadingBlock({ text = 'A carregar…' }) {
  return (
    <div className="rounded-2xl bg-white border border-gray-100 p-8 text-center text-gray-600 text-sm" role="status">
      <i className="bi bi-arrow-repeat animate-spin text-2xl text-green-600 block mb-2"></i>
      {text}
    </div>
  )
}

export function ErrorBlock({ text, onRetry }) {
  return (
    <div className="rounded-2xl bg-red-50 border border-red-200 p-5 text-sm text-red-800" role="alert">
      <p>{text}</p>
      {onRetry && <button onClick={onRetry} className="mt-3 font-bold underline">Tentar outra vez</button>}
    </div>
  )
}

export function friendlyError(err, fallback = 'Não foi possível concluir. Tente outra vez.') {
  if (!err) return fallback
  const msg = String(err.message || '')
  if (err.status === 408 || msg.startsWith('Erro de rede')) {
    return 'Sem ligação à internet. Verifique a rede e tente outra vez.'
  }
  if (err.status === 404) return 'Isto ainda não está disponível.'
  if (err.status === 429) return 'Muitas tentativas seguidas. Espere um minuto e tente outra vez.'
  if (err.status >= 500) return 'O servidor está com problemas. Tente daqui a pouco.'
  if (err.fields) {
    const msgs = Object.values(err.fields).flat().filter(Boolean)
    if (msgs.length) return msgs.join(' ')
  }
  return msg && !/^Erro \d+$/.test(msg) ? msg : fallback
}

export function isNetworkError(err) {
  return err?.status === 408 || String(err?.message || '').startsWith('Erro de rede')
}
