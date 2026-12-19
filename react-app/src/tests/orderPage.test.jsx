import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../components/DesktopSidebar', () => ({ default: () => null }))
vi.mock('../components/MobileNav', () => ({ default: () => null }))
vi.mock('../services/api', () => ({
  default: {
    getOrder: vi.fn(),
    getPaymentStatus: vi.fn(),
    getManualInstructions: vi.fn(),
    payOrderMpesa: vi.fn(),
  },
}))

import api from '../services/api'
import OrderPage from '../pages/planos/OrderPage'

const baseOrder = {
  reference: 'IAG-TEST1234', status: 'AWAITING_PAYMENT', plan: 'PLUS', plan_name: 'Plus',
  period: 'MONTHLY', amount_expected: '99.00', organization: null, latest_payment: null,
}

const renderAt = () => render(
  <MemoryRouter initialEntries={['/planos/pedido/IAG-TEST1234']}>
    <Routes><Route path="/planos/pedido/:reference" element={<OrderPage />} /></Routes>
  </MemoryRouter>
)

describe('OrderPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mostra a escolha do método e o botão com o valor exacto', async () => {
    api.getOrder.mockResolvedValue(baseOrder)
    renderAt()
    expect(await screen.findByText('Como quer pagar?')).toBeInTheDocument()
    fireEvent.click(screen.getByText('M-Pesa'))
    expect(screen.getByRole('button', { name: 'Pagar 99 MT' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/PIN/i)).toBeNull()
  })

  it('pagamento recusado: mostra o motivo e deixa tentar outra vez ou usar comprovativo', async () => {
    api.getOrder.mockResolvedValue({ ...baseOrder, latest_payment: { reference: 'u1', method: 'MPESA', status: 'DECLINED', failure_reason: 'Saldo insuficiente.' } })
    renderAt()
    expect(await screen.findByText('Saldo insuficiente.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pagar 99 MT' })).toBeInTheDocument()
    expect(screen.getByText('Prefiro pagar e enviar comprovativo')).toBeInTheDocument()
  })

  it('M-Pesa indisponível (503): passa para o comprovativo com explicação', async () => {
    api.getOrder.mockResolvedValue(baseOrder)
    api.payOrderMpesa.mockRejectedValue({ status: 503, message: 'Indisponível' })
    api.getManualInstructions.mockResolvedValue({ reference: 'IAG-TEST1234', amount: '99.00', destinations: [] })
    renderAt()
    fireEvent.click(await screen.findByText('M-Pesa'))
    fireEvent.change(screen.getByLabelText('Número M-Pesa'), { target: { value: '841234567' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pagar 99 MT' }))
    expect(await screen.findByText(/M-Pesa não está disponível neste momento/)).toBeInTheDocument()
    expect(await screen.findByText('Enviar comprovativo')).toBeInTheDocument()
  })

  it('estado UNKNOWN: não deixa pagar outra vez', async () => {
    api.getOrder.mockResolvedValue({ ...baseOrder, latest_payment: { reference: 'u1', method: 'MPESA', status: 'UNKNOWN' } })
    renderAt()
    expect(await screen.findByText(/Não pague outra vez/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pagar/ })).toBeNull()
  })

  it('pedido activado mostra a confirmação', async () => {
    api.getOrder.mockResolvedValue({ ...baseOrder, status: 'ACTIVATED' })
    renderAt()
    expect(await screen.findByText(/O seu plano Plus está activo/)).toBeInTheDocument()
  })
})
