// Regras de cache do service worker para pedidos à API.
// ⚠️ Estas funções são serializadas para dentro do sw.js pelo Workbox:
// não podem usar variáveis de fora do próprio corpo.

// Tudo o que é plano, direitos, pedidos, pagamentos e organizações vive em
// /api/billing/ e NUNCA pode vir da cache — a app não pode mostrar um estado
// de pagamento ou de plano antigo, nem com rede lenta.
export function isCacheableApiRequest({ url }) {
  return url.hostname === 'api.iagromoz.com'
    && url.pathname.startsWith('/api/')
    && !url.pathname.startsWith('/api/billing/')
}
