import { describe, it, expect } from 'vitest'
import { isCacheableApiRequest } from '../../pwaCacheRules.js'

const check = (href) => isCacheableApiRequest({ url: new URL(href) })

describe('isCacheableApiRequest', () => {
  it('mantém a cache para conteúdo normal da API', () => {
    expect(check('https://api.iagromoz.com/api/techniques/')).toBe(true)
    expect(check('https://api.iagromoz.com/api/marketplace/products/?page=2')).toBe(true)
  })

  it('nunca guarda planos, pedidos, pagamentos nem direitos', () => {
    expect(check('https://api.iagromoz.com/api/billing/me/subscription/')).toBe(false)
    expect(check('https://api.iagromoz.com/api/billing/payments/0b1c/')).toBe(false)
    expect(check('https://api.iagromoz.com/api/billing/orders/IAG-7K2M9QXA/')).toBe(false)
    expect(check('https://api.iagromoz.com/api/billing/admin/proofs/3/file/')).toBe(false)
  })

  it('ignora outros domínios', () => {
    expect(check('https://images.unsplash.com/photo.jpg')).toBe(false)
  })
})
