// Error tracking centralizado.
// Com VITE_SENTRY_DSN definido, os erros vão também para o Sentry. O SDK só é
// descarregado nesse caso (import dinâmico): sem DSN, a app não fica maior.
// Nunca se envia email, nome ou telefone: só o id e o perfil.

const isDev = import.meta.env.DEV
const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN
let sentry = null

function getSessionContext() {
  return {
    userId:   localStorage.getItem('userId')   || 'anonymous',
    userRole: localStorage.getItem('userRole') || 'unknown',
    url:      window.location.href,
    ts:       new Date().toISOString(),
  }
}

export function captureError(error, context = {}) {
  const ctx = { ...getSessionContext(), ...context }

  if (isDev) {
    console.error('[ErrorTracking]', error, ctx)
    return
  }

  if (sentry) sentry.captureException(error, { extra: ctx })
  // Log estruturado no console (visível em painéis como Vercel Logs)
  console.error(JSON.stringify({
    message: error?.message || String(error),
    stack:   error?.stack?.split('\n').slice(0, 5).join(' | '),
    ...ctx,
  }))
}

export function captureMessage(message, level = 'info', context = {}) {
  const ctx = { ...getSessionContext(), ...context }

  if (isDev) {
    console.info('[ErrorTracking]', level, message, ctx)
    return
  }

  if (sentry) sentry.captureMessage(message, { level, extra: ctx })
  if (level === 'error' || level === 'warning') {
    console.warn(JSON.stringify({ message, level, ...ctx }))
  }
}

async function initSentry() {
  if (!SENTRY_DSN || isDev) return
  try {
    const Sentry = await import('@sentry/react')
    Sentry.init({
      dsn: SENTRY_DSN,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || 'production',
      sendDefaultPii: false,
      tracesSampleRate: 0,
      // Os handlers globais abaixo já tratam os erros não capturados.
      integrations: (defaults) => defaults.filter(i => i.name !== 'GlobalHandlers'),
    })
    sentry = Sentry
  } catch (_) {
    // Sem rede para descarregar o SDK: fica só o log na consola.
  }
}

// Regista handlers globais para erros não capturados
export function initErrorTracking() {
  initSentry()
  window.addEventListener('error', (event) => {
    captureError(event.error || new Error(event.message), {
      source:  event.filename,
      lineno:  event.lineno,
      colno:   event.colno,
      type:    'uncaught_error',
    })
  })

  window.addEventListener('unhandledrejection', (event) => {
    const error = event.reason instanceof Error
      ? event.reason
      : new Error(String(event.reason))
    captureError(error, { type: 'unhandled_promise_rejection' })
  })
}
