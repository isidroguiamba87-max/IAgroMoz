// Localização do telemóvel para o tempo real no Chat IA.
// Arredonda para 2 casas decimais (~1 km): chega para a previsão do tempo e
// não revela a casa exata da pessoa.

export function roundCoords(lat, lon) {
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 }
}

// Resolve { lat, lon } ou rejeita com { code: 'denied' | 'unavailable' | 'unsupported' }.
export function getPosition({ timeout = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 'unsupported' })
      return
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve(roundCoords(pos.coords.latitude, pos.coords.longitude)),
      err => reject({ code: err && err.code === 1 ? 'denied' : 'unavailable' }),
      // Precisão baixa: mais rápido e gasta menos bateria; a previsão não precisa de mais.
      { enableHighAccuracy: false, timeout, maximumAge: 10 * 60 * 1000 },
    )
  })
}

// Pergunta que depende do tempo? (para pedir a localização antes de enviar)
const WEATHER = /\b(tempo|chuva|chuvas|chover|chove|clima|previs\w*|temperatura|calor|frio|vento|ventos|sol|humidade|seca|ciclone|trovoada|cheia|cheias|regar|rega)\b/

export function isWeatherQuestion(text) {
  const t = (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return WEATHER.test(t)
}
