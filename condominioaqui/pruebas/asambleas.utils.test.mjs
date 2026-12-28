import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  claveUnidad, idVoto, leerPlanillaAlicuotas, pesosDeUnidades, presentesDe, quorumConstitucion,
  resultadoMateria, resumenAlCerrar, textoCitacion, validarAsamblea, votosUnicos, fechaLarga, siguienteIdMateria,
} from '../src/utils/asambleas.js'

// El bot (bot/src/comunidad.js) usa la misma función: bot/test/asambleas.test.js fija estos mismos valores.
test('la clave de la unidad es estable y coincide con la del bot', () => {
  assert.equal(claveUnidad('Torre A · 101'), '03e838c18e33b5')
  assert.equal(claveUnidad('Casa 12'), '0272c4e36230fe')
  assert.equal(claveUnidad('  Casa 12 '), '0272c4e36230fe')
  assert.equal(idVoto('abc', 'm1', 'Casa 12'), 'abc__m1__0272c4e36230fe')
})

test('lee la planilla de alícuotas en los dos formatos', () => {
  const edificio = ['Torre A · 101', 'Torre A · 102', 'Casa 3']
  const { valores, errores, desconocidas } = leerPlanillaAlicuotas('Torre A; 101; 1,25\nTorre A · 102\t2.5%\nCasa 3; 0\nTorre Z; 9; 1\n\nsolo', edificio)
  assert.deepEqual(valores, { 'Torre A · 101': 1.25, 'Torre A · 102': 2.5 })
  assert.equal(errores.length, 2)
  assert.deepEqual(desconocidas, ['Torre Z · 9'])
})

test('sin alícuotas cada unidad pesa lo mismo; con ellas se escalan a 100', () => {
  const iguales = pesosDeUnidades(['A', 'B', 'C', 'D'])
  assert.equal(iguales.porAlicuota, false)
  assert.equal(iguales.pesos.A, 25)
  const conPlanilla = pesosDeUnidades(['A', 'B', 'C'], { A: 2, B: 1 })
  assert.equal(conPlanilla.porAlicuota, true)
  assert.ok(Math.abs(conPlanilla.pesos.A - 66.6667) < 0.001)
  assert.equal(conPlanilla.pesos.C, 0)
  assert.deepEqual(conPlanilla.sinAlicuota, ['C'])
})

test('asistir a distancia es votar: los presentes suman la sala y la web una vez', () => {
  const presentes = presentesDe({ asistentes: ['A', 'B'] }, [{ unidad_etiqueta: 'B' }, { unidad_etiqueta: 'C' }])
  assert.deepEqual(presentes.sort(), ['A', 'B', 'C'])
})

test('quórum de constitución en primera y segunda citación', () => {
  const { pesos } = pesosDeUnidades(['A', 'B', 'C'])
  assert.equal(quorumConstitucion({ pesos, presentes: ['A'], citacion: 1, quorumPrimera: 50 }).alcanza, false)
  const r = quorumConstitucion({ pesos, presentes: ['A', 'B'], citacion: 1, quorumPrimera: 50 })
  assert.equal(r.alcanza, true)
  assert.equal(r.pct, 66.67)
  // Segunda citación "con los que asistan" (0%), pero alguien tiene que estar.
  assert.equal(quorumConstitucion({ pesos, presentes: ['A'], citacion: 2, quorumSegunda: 0 }).alcanza, true)
  assert.equal(quorumConstitucion({ pesos, presentes: [], citacion: 2, quorumSegunda: 0 }).alcanza, false)
  // Una unidad que no es del edificio no suma.
  assert.equal(quorumConstitucion({ pesos, presentes: ['X'], citacion: 2, quorumSegunda: 0 }).alcanza, false)
})

test('un voto por unidad: vale el primero registrado', () => {
  const votos = [
    { materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'no', creado_ms: 2 },
    { materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'si', creado_ms: 1 },
    { materia_id: 'm2', unidad_etiqueta: 'A', opcion: 'si', creado_ms: 1 },
  ]
  const unicos = votosUnicos(votos, 'm1')
  assert.equal(unicos.length, 1)
  assert.equal(unicos[0].opcion, 'si')
})

test('mayoría absoluta: más de la mitad de los derechos presentes, no la mitad justa', () => {
  const { pesos } = pesosDeUnidades(['A', 'B', 'C', 'D'])
  const materia = { id: 'm1', texto: 'Pintar', regla: 'mayoria_asistentes' }
  const empate = resultadoMateria({
    materia, pesos, presentes: ['A', 'B', 'C', 'D'],
    votos: [{ materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'B', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'C', opcion: 'no' }],
  })
  assert.equal(empate.pctSi, 50)
  assert.equal(empate.aprobada, false)
  const gana = resultadoMateria({
    materia, pesos, presentes: ['A', 'B', 'C'],
    votos: [{ materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'B', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'C', opcion: 'abstencion' }],
  })
  assert.equal(gana.aprobada, true)
  assert.equal(gana.unidades.abstencion, 1)
})

test('porcentaje del total cuenta a los ausentes en contra; el de asistentes no', () => {
  const { pesos } = pesosDeUnidades(['A', 'B', 'C', 'D'])
  const votos = [{ materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'B', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'C', opcion: 'si' }]
  const total = resultadoMateria({ materia: { id: 'm1', regla: 'pct_total', pct: 80 }, votos, pesos, presentes: ['A', 'B', 'C'] })
  assert.equal(total.pctSi, 75)
  assert.equal(total.aprobada, false)
  const asist = resultadoMateria({ materia: { id: 'm1', regla: 'pct_asistentes', pct: 66 }, votos, pesos, presentes: ['A', 'B', 'C'] })
  assert.equal(asist.pctSi, 100)
  assert.equal(asist.aprobada, true)
  // Con alícuotas, pesa más quien tiene más derechos.
  const conAlicuota = pesosDeUnidades(['A', 'B'], { A: 70, B: 30 }).pesos
  const r = resultadoMateria({ materia: { id: 'm1', regla: 'pct_total', pct: 66 }, pesos: conAlicuota, presentes: ['A', 'B'], votos: [{ materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'si' }, { materia_id: 'm1', unidad_etiqueta: 'B', opcion: 'no' }] })
  assert.equal(r.aprobada, true)
})

test('sin quórum de constitución nada queda aprobado al cerrar', () => {
  const { pesos } = pesosDeUnidades(['A', 'B', 'C', 'D'])
  const asamblea = { asistentes: ['A'], citacion_usada: 1, quorum_primera: 50, quorum_segunda: 0, materias: [{ id: 'm1', texto: 'X', regla: 'mayoria_asistentes' }] }
  const votos = [{ materia_id: 'm1', unidad_etiqueta: 'A', opcion: 'si' }]
  assert.equal(resumenAlCerrar({ asamblea, votos, pesos }).resultados[0].aprobada, false)
  const segunda = resumenAlCerrar({ asamblea: { ...asamblea, citacion_usada: 2 }, votos, pesos })
  assert.equal(segunda.constitucion.alcanza, true)
  assert.equal(segunda.resultados[0].aprobada, true)
})

const base = {
  tipo: 'ordinaria', titulo: 'Asamblea anual', fecha: '2027-03-10', horaPrimera: '19:00', horaSegunda: '19:30',
  modalidad: 'presencial', lugar: 'Sala multiuso', enlace: '', citadaPor: 'administrador', quorumPrimera: 33, quorumSegunda: 0,
  materias: [{ id: 'm1', texto: 'Cuenta de la administración', regla: 'mayoria_asistentes' }],
}

test('valida el formulario de la asamblea', () => {
  assert.deepEqual(validarAsamblea(base, '2027-01-01'), [])
  assert.ok(validarAsamblea({ ...base, fecha: '2026-12-01' }, '2027-01-01').some((e) => e.includes('pasó')))
  assert.ok(validarAsamblea({ ...base, horaSegunda: '18:00' }).some((e) => e.includes('después')))
  assert.ok(validarAsamblea({ ...base, modalidad: 'mixta' }).some((e) => e.includes('enlace')))
  assert.deepEqual(validarAsamblea({ ...base, modalidad: 'remota', lugar: '', enlace: 'https://meet.example.com/abc' }), [])
  assert.ok(validarAsamblea({ ...base, materias: [] }).some((e) => e.includes('materia')))
  assert.ok(validarAsamblea({ ...base, materias: [{ id: 'm1', texto: 'Cambio de destino', regla: 'pct_total', pct: 0 }] }).some((e) => e.includes('porcentaje')))
  assert.ok(validarAsamblea({ ...base, quorumPrimera: 120 }).some((e) => e.includes('quórum')))
})

test('la citación trae fecha, las dos citaciones, el lugar y la tabla', () => {
  const texto = textoCitacion({
    tipo: 'extraordinaria', citada_por: 'presidente_comite', fecha: '2027-03-10', hora_primera: '19:00', hora_segunda: '19:30',
    modalidad: 'mixta', lugar: 'Sala multiuso', enlace: 'https://meet.example.com/x', votacion_remota: true,
    materias: [{ texto: 'Cambio de administrador' }, { texto: 'Reparación de techumbre' }],
  }, 'Edificio Las Rosas')
  assert.match(texto, /ASAMBLEA EXTRAORDINARIA/)
  assert.match(texto, /presidente del comité/)
  assert.match(texto, /miércoles 10 de marzo de 2027/)
  assert.match(texto, /Primera citación: 19:00 h\. Segunda citación: 19:30 h\./)
  assert.match(texto, /Lugar: Sala multiuso/)
  assert.match(texto, /https:\/\/meet\.example\.com\/x/)
  assert.match(texto, /2\. Reparación de techumbre/)
  assert.match(texto, /votar desde tu celular/)
})

test('fecha larga y ids de materia', () => {
  assert.equal(fechaLarga('2027-01-01'), 'viernes 1 de enero de 2027')
  assert.equal(fechaLarga('mal'), '')
  assert.equal(siguienteIdMateria([{ id: 'm1' }, { id: 'm3' }]), 'm2')
})

test('el contenido del acta: asistencia, quórum, resultado y voto de cada unidad', async () => {
  const { contenidoActa } = await import('../src/utils/actaAsamblea.js')
  const { pesos } = pesosDeUnidades(['Torre A · 1', 'Torre A · 2', 'Torre A · 10', 'Torre A · 3'])
  const asamblea = {
    tipo: 'ordinaria', titulo: 'Anual', citada_por: 'administrador', fecha: '2027-03-10', hora_primera: '19:00', hora_segunda: '19:30',
    modalidad: 'presencial', lugar: 'Sala', citacion_usada: 1, quorum_primera: 50, quorum_segunda: 0,
    asistentes: ['Torre A · 10', 'Torre A · 1', 'Unidad fantasma'],
    materias: [{ id: 'm1', texto: 'Cuenta', regla: 'mayoria_asistentes' }],
  }
  const votos = [
    { materia_id: 'm1', unidad_etiqueta: 'Torre A · 1', opcion: 'si', origen: 'presencial' },
    { materia_id: 'm1', unidad_etiqueta: 'Torre A · 2', opcion: 'si', origen: 'remoto' },
  ]
  const c = contenidoActa({ asamblea, votos, pesos, porAlicuota: false })
  assert.deepEqual(c.presentes.map((p) => p[0]), ['Torre A · 1', 'Torre A · 2', 'Torre A · 10'], 'orden natural y sin unidades que no existen')
  assert.equal(c.constitucion.alcanza, true)
  assert.match(c.quorumTexto, /3 unidades.*75%/)
  assert.match(c.baseTexto, /mismo peso/)
  assert.equal(c.materias[0].aprobada, true)
  assert.deepEqual(c.materias[0].detalle.map((d) => d.slice(0, 3)), [['Torre A · 1', 'A favor', 'En la sala'], ['Torre A · 2', 'A favor', 'A distancia']])
  assert.match(c.citacionTexto, /primera citación/)
})
