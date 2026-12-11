// Catálogo de categorías de CondominioAquí, para validar lo que devuelve la IA y para
// poner nombre legible a los avisos. El archivo catalogo.json NO se edita a mano: lo
// genera scripts/generar-catalogo-funciones.mjs desde src/utils/categorias.js de la app.
const catalogo = require('../catalogo.json')

const CATEGORIAS = catalogo.categorias
const AREAS = catalogo.areas
const POR_VALOR = Object.fromEntries(CATEGORIAS.map((c) => [c.valor, c]))

// "Filtracion_desde_residente" → "Filtración desde el área de arriba/al lado". Un valor
// desconocido se devuelve con guiones bajos convertidos a espacios, nunca vacío.
function etiquetaCategoria(valor) {
  return POR_VALOR[valor]?.etiqueta || String(valor || 'reporte').replace(/_/g, ' ')
}

const existeCategoria = (valor) => Object.prototype.hasOwnProperty.call(POR_VALOR, valor)

module.exports = { CATEGORIAS, AREAS, POR_VALOR, etiquetaCategoria, existeCategoria }
