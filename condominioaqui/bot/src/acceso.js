// A qué edificios tiene acceso un perfil de usuarios_condominio.
//
// Un perfil normal tiene UNO (`condominio_id`). Un administrador de varias comunidades además
// trae `condominios_ids`. Es la misma regla que `condominiosDelUsuario()` en firestore.rules: si
// una cambia, cambia la otra (hay pruebas de las dos).
//
// `condominio_id` siempre cuenta aunque falte en la lista: es el edificio "de origen" del perfil,
// y un perfil mal armado no debe quedarse sin acceso a él.

function edificiosDe(perfil) {
  const lista = Array.isArray(perfil?.condominios_ids) ? perfil.condominios_ids.filter((x) => typeof x === 'string' && x) : []
  const propio = typeof perfil?.condominio_id === 'string' && perfil.condominio_id ? [perfil.condominio_id] : []
  return [...new Set([...propio, ...lista])]
}

const tieneAcceso = (perfil, condominioId) => typeof condominioId === 'string' && edificiosDe(perfil).includes(condominioId)

module.exports = { edificiosDe, tieneAcceso }
