import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import api from '../services/api'
import { FEATURE_PLANOS } from '../config/features'
import { useAuth } from './AuthContext'
import { daysUntil } from '../utils/billing'

// O único sítio da app que responde a "o que é que esta pessoa pode fazer?".
// Tudo vem de GET /api/billing/me/subscription/ e fica SÓ em memória —
// nunca em localStorage — para a app não mostrar um plano que já não é verdade.
// Para pedir uma actualização: window.dispatchEvent(new Event('entitlements-changed')).

const EntitlementsContext = createContext(null)

const OPEN_ORDER_POLL_MS = 60_000
const EXPIRY_WARNING_DAYS = 5

const OFF = { status: 'off', data: null, stale: false }

export function EntitlementsProvider({ children }) {
  const { isLoggedIn } = useAuth()
  const [state, setState] = useState(FEATURE_PLANOS && isLoggedIn ? { status: 'loading', data: null, stale: false } : OFF)
  const inflight = useRef(null)

  const refresh = useCallback(() => {
    if (!FEATURE_PLANOS) return Promise.resolve()
    if (!localStorage.getItem('access_token')) {
      setState(OFF)
      return Promise.resolve()
    }
    if (inflight.current) return inflight.current
    inflight.current = api.getBillingSubscription()
      .then(data => setState({ status: 'ready', data, stale: false }))
      .catch(err => {
        // 404 = funcionalidade desligada no servidor (NIVEIS_ATIVOS=off)
        if (err?.status === 404 || err?.status === 401) setState(OFF)
        // Sem rede: mantém o que o servidor disse nesta sessão, marcado como antigo
        else setState(prev => ({ ...prev, status: prev.data ? 'ready' : 'error', stale: true }))
      })
      .finally(() => { inflight.current = null })
    return inflight.current
  }, [])

  useEffect(() => {
    if (!FEATURE_PLANOS) return
    if (isLoggedIn) refresh()
    else setState(OFF)
  }, [isLoggedIn, refresh])

  useEffect(() => {
    if (!FEATURE_PLANOS) return
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    window.addEventListener('entitlements-changed', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('entitlements-changed', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  // Com um pedido em aberto (ex.: comprovativo em análise), vai perguntando,
  // para os direitos mudarem sem a pessoa ter de sair e voltar a entrar.
  const hasOpenOrder = !!state.data?.individual?.open_order
    || (state.data?.organizations || []).some(o => o.open_order)
  useEffect(() => {
    if (!hasOpenOrder) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, OPEN_ORDER_POLL_MS)
    return () => clearInterval(id)
  }, [hasOpenOrder, refresh])

  const value = useMemo(() => {
    const data = state.data
    const enabled = FEATURE_PLANOS && state.status === 'ready' && !!data
    const individual = data?.individual || null

    const accounts = enabled ? [
      { key: 'individual', label: 'A minha conta', organization: null, isOwner: true, memberStatus: 'ACTIVE', state: individual },
      ...(data.organizations || []).map(o => ({
        key: `org-${o.organization?.id}`,
        label: o.organization?.name || 'Organização',
        organization: o.organization,
        isOwner: o.member_role === 'OWNER',
        memberRole: o.member_role,
        memberStatus: o.member_status,
        state: o,
      })),
    ] : []

    const subscription = individual?.subscription || null
    const daysLeft = subscription?.status === 'ACTIVE' ? daysUntil(subscription.current_period_end) : null

    // "observe" = o servidor só regista; nada fica bloqueado na app.
    const enforced = enabled && data.mode === 'enforce'
    const entitlements = individual?.entitlements || {}

    const valueOf = (key) => entitlements[key]?.value
    const has = (key) => {
      if (!enforced || individual?.effective_plan == null) return true
      const v = valueOf(key)
      if (v === undefined || v === null) return true
      if (typeof v === 'number') return v > 0
      return !!v
    }

    return {
      enabled,
      loading: FEATURE_PLANOS && state.status === 'loading',
      stale: state.stale,
      mode: data?.mode || null,
      enforced,
      individual,
      accounts,
      plan: individual?.effective_plan || null,
      subscription,
      openOrder: individual?.open_order || null,
      trialAvailable: !!individual?.trial_available,
      daysLeft,
      expiringSoon: daysLeft !== null && daysLeft >= 0 && daysLeft <= EXPIRY_WARNING_DAYS,
      valueOf,
      has,
      refresh,
    }
  }, [state, refresh])

  return <EntitlementsContext.Provider value={value}>{children}</EntitlementsContext.Provider>
}

const DISABLED = {
  enabled: false, loading: false, stale: false, mode: null, enforced: false, individual: null,
  accounts: [], plan: null, subscription: null, openOrder: null, trialAvailable: false,
  daysLeft: null, expiringSoon: false, valueOf: () => undefined, has: () => true, refresh: () => Promise.resolve(),
}

export const useEntitlements = () => useContext(EntitlementsContext) || DISABLED
