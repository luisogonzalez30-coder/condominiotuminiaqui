import {
  MODALIDADES, OPCIONES_VOTO, QUIEN_CITA, TIPOS_ASAMBLEA, fechaLarga, quorumConstitucion, resultadoMateria, textoRegla, votosUnicos,
} from './asambleas.js'

// El acta de la asamblea en PDF: quién citó, quiénes asistieron, si hubo quórum, qué se votó y
// cómo votó cada unidad. Con jsPDF, como el informe de gestión, para que el archivo salga igual
// en cualquier computador. Las firmas quedan en blanco: firmar el acta es de las personas que
// indique el reglamento, no del sistema.

function colorDe(condominio) {
  const hex = (condominio?.color_primario || '#1D4ED8').replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return [29, 78, 216]
  const n = parseInt(hex, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const pct = (n) => `${(Math.round(n * 100) / 100).toLocaleString('es-CL')}%`

// Todo lo que va en el acta, sin jsPDF, para poder probarlo.
export function contenidoActa({ asamblea, votos, pesos, porAlicuota }) {
  const presentes = [...new Set([...(asamblea.asistentes || []), ...votos.map((v) => v.unidad_etiqueta)])].filter((e) => e in pesos).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  const citacion = asamblea.citacion_usada === 2 ? 2 : 1
  const constitucion = quorumConstitucion({ pesos, presentes, citacion, quorumPrimera: asamblea.quorum_primera, quorumSegunda: asamblea.quorum_segunda })
  const materias = (asamblea.materias || []).map((m) => {
    const r = resultadoMateria({ materia: m, votos, pesos, presentes })
    const detalle = votosUnicos(votos, m.id)
      .filter((v) => v.unidad_etiqueta in pesos)
      .sort((a, b) => a.unidad_etiqueta.localeCompare(b.unidad_etiqueta, 'es', { numeric: true }))
      .map((v) => [v.unidad_etiqueta, OPCIONES_VOTO[v.opcion] || v.opcion, v.origen === 'remoto' ? 'A distancia' : 'En la sala', pct(pesos[v.unidad_etiqueta] || 0)])
    return { ...r, reglaTexto: textoRegla(m), aprobada: constitucion.alcanza && r.aprobada, detalle }
  })
  return {
    encabezado: `Acta de asamblea ${(TIPOS_ASAMBLEA[asamblea.tipo] || '').toLowerCase()} de copropietarios`,
    citacionTexto: `Citada por el ${(QUIEN_CITA[asamblea.citada_por] || '').toLowerCase()} para el ${fechaLarga(asamblea.fecha)}. Primera citación ${asamblea.hora_primera} h, segunda citación ${asamblea.hora_segunda} h. Se constituyó en ${citacion === 2 ? 'segunda' : 'primera'} citación.`,
    lugarTexto: `Modalidad: ${MODALIDADES[asamblea.modalidad] || asamblea.modalidad}.${asamblea.modalidad !== 'remota' && asamblea.lugar ? ` Lugar: ${asamblea.lugar}.` : ''}`,
    quorumTexto: `Asistieron ${presentes.length} unidades, que representan el ${pct(constitucion.pct)} de los derechos. Quórum exigido: ${constitucion.requerido}%. ${constitucion.alcanza ? 'La asamblea quedó válidamente constituida.' : 'No se alcanzó el quórum: los acuerdos no son válidos.'}`,
    baseTexto: porAlicuota ? 'Los porcentajes se calculan con la alícuota de cada unidad.' : 'El edificio no cargó alícuotas: cada unidad se contó con el mismo peso. Revise si corresponde.',
    presentes: presentes.map((e) => [e, pct(pesos[e] || 0)]),
    constitucion,
    materias,
  }
}

export async function generarActaPdf({ asamblea, condominio, votos, pesos, porAlicuota }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const c = contenidoActa({ asamblea, votos, pesos, porAlicuota })
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const color = colorDe(condominio)
  const ancho = doc.internal.pageSize.getWidth()
  const alto = doc.internal.pageSize.getHeight()
  const margen = 16
  const util = ancho - margen * 2

  doc.setFillColor(...color)
  doc.rect(0, 0, ancho, 28, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text(condominio?.nombre || 'Condominio', margen, 13)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(c.encabezado, margen, 20)

  let y = 38
  const parrafo = (texto, { negrita = false, tamano = 10 } = {}) => {
    doc.setTextColor(24, 24, 27)
    doc.setFont('helvetica', negrita ? 'bold' : 'normal')
    doc.setFontSize(tamano)
    const lineas = doc.splitTextToSize(texto, util)
    if (y + lineas.length * 5 > alto - 20) { doc.addPage(); y = 20 }
    doc.text(lineas, margen, y)
    y += lineas.length * 5 + 2
  }
  const tabla = (head, body) => {
    autoTable(doc, {
      startY: y, head: [head], body, margin: { left: margen, right: margen },
      styles: { fontSize: 8.5, cellPadding: 1.6 }, headStyles: { fillColor: color },
    })
    y = doc.lastAutoTable.finalY + 6
  }

  parrafo(asamblea.titulo, { negrita: true, tamano: 12 })
  parrafo(c.citacionTexto)
  parrafo(c.lugarTexto)
  parrafo(c.quorumTexto)
  parrafo(c.baseTexto)

  parrafo('Asistencia', { negrita: true, tamano: 11 })
  tabla(['Unidad', 'Derechos'], c.presentes.length ? c.presentes : [['Sin asistentes registrados', '']])

  parrafo('Materias y acuerdos', { negrita: true, tamano: 11 })
  c.materias.forEach((m, i) => {
    parrafo(`${i + 1}. ${m.texto}`, { negrita: true })
    parrafo(`Se aprueba con: ${m.reglaTexto}. A favor ${pct(m.pctSi)} (sobre ${m.regla === 'pct_total' ? 'el total' : 'los asistentes'}), en contra ${pct(m.no)}, abstención ${pct(m.abstencion)}. ${m.votantes} unidades votaron. Resultado: ${m.aprobada ? 'APROBADA' : 'NO APROBADA'}.`)
    if (m.detalle.length) tabla(['Unidad', 'Voto', 'Cómo votó', 'Derechos'], m.detalle)
  })

  const acta = asamblea.acta || {}
  if (acta.observaciones) {
    parrafo('Observaciones', { negrita: true, tamano: 11 })
    parrafo(acta.observaciones)
  }

  if (y > alto - 50) { doc.addPage(); y = 30 }
  y += 14
  doc.setDrawColor(120, 120, 120)
  const mitad = util / 2 - 6
  doc.line(margen, y, margen + mitad, y)
  doc.line(margen + mitad + 12, y, margen + util, y)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(acta.presidente ? `${acta.presidente}\nPresidente de la asamblea` : 'Presidente de la asamblea', margen, y + 5)
  doc.text(acta.secretario ? `${acta.secretario}\nSecretario o ministro de fe` : 'Secretario o ministro de fe', margen + mitad + 12, y + 5)

  const paginas = doc.getNumberOfPages()
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p)
    doc.setFontSize(7.5)
    doc.setTextColor(120, 120, 120)
    doc.text(`Acta generada con Edificia · página ${p} de ${paginas}. Requiere las firmas que indique el reglamento de copropiedad.`, margen, alto - 8)
  }

  doc.save(`acta-${asamblea.fecha}-${(condominio?.slug || condominio?.id || 'edificio')}.pdf`)
}
