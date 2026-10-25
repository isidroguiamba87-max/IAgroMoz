// ─── Interruptores de funcionalidades ────────────────────────────────────────
// Desligado no build → as rotas e componentes novos nem são registados.
// Ligado no build → o servidor ainda manda: /api/billing/* devolve 404
// enquanto NIVEIS_ATIVOS=off, e nesse caso a app comporta-se como hoje.

export const FEATURE_PLANOS = import.meta.env.VITE_FEATURE_PLANOS === 'true'
