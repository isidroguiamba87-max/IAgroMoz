// Nome virado para fora (vendedor de um produto, dono de uma reserva, cabeçalho).
// O servidor vai passar a enviar `display_name` já resolvido (pessoa ou
// organização) — quando enviar, é esta a única função que o usa.
export function getDisplayName(entity, fallback = 'Utilizador') {
  if (!entity) return fallback
  if (entity.display_name) return entity.display_name
  if (entity.store_name) return entity.store_name
  const fullName = [entity.first_name, entity.last_name].filter(Boolean).join(' ').trim()
  return fullName || entity.name || entity.username || fallback
}
