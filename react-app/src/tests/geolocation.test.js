import { describe, it, expect, vi, afterEach } from 'vitest'
import { roundCoords, getPosition, isWeatherQuestion } from '../utils/geolocation'

describe('roundCoords', () => {
  it('arredonda para ~1 km', () => {
    expect(roundCoords(-25.96631, 32.58321)).toEqual({ lat: -25.97, lon: 32.58 })
  })
})

describe('isWeatherQuestion', () => {
  it('reconhece perguntas sobre o tempo, com ou sem acentos', () => {
    expect(isWeatherQuestion('Vai chover esta semana?')).toBe(true)
    expect(isWeatherQuestion('Previsão para Chókwè')).toBe(true)
    expect(isWeatherQuestion('O calor faz mal às galinhas?')).toBe(true)
    expect(isWeatherQuestion('Qual é a temperatura boa para o milho?')).toBe(true)
  })
  it('ignora perguntas que não dependem do tempo', () => {
    expect(isWeatherQuestion('Como fazer composto?')).toBe(false)
    expect(isWeatherQuestion('Que adubo para o solo arenoso?')).toBe(false)
  })
})

describe('getPosition', () => {
  const original = global.navigator.geolocation
  afterEach(() => {
    Object.defineProperty(global.navigator, 'geolocation', { value: original, configurable: true })
  })
  const mockGeo = impl => Object.defineProperty(global.navigator, 'geolocation', {
    value: { getCurrentPosition: vi.fn(impl) }, configurable: true,
  })

  it('devolve as coordenadas arredondadas', async () => {
    mockGeo(ok => ok({ coords: { latitude: -24.5341, longitude: 33.0012 } }))
    await expect(getPosition()).resolves.toEqual({ lat: -24.53, lon: 33 })
  })
  it('distingue a recusa da pessoa', async () => {
    mockGeo((_, fail) => fail({ code: 1 }))
    await expect(getPosition()).rejects.toEqual({ code: 'denied' })
  })
  it('sem GPS no aparelho', async () => {
    mockGeo((_, fail) => fail({ code: 2 }))
    await expect(getPosition()).rejects.toEqual({ code: 'unavailable' })
  })
})
