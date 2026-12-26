const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { crearReservas, fechaReservable, leerEspacio, hoyEn, huellaUnidad, idReserva } = require('../src/reservas')
const { origenesPermitidos } = require('../src/rutas-ia')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('reservas')
// 2026-12-22 a las 12:00 en Santiago (UTC-3).
const AHORA = Date.parse('2026-12-22T15:00:00Z')
const HOY = '2026-12-22'
const manejar = crearReservas({ db, permitidos: origenesPermitidos('https://edificia.web.app'), registro: silencio, ahora: () => AHORA })

const COD_A = 'AAAAAAAAAAAA'
const COD_B = 'BBBBBBBBBBBB'
const COD_OTRO = 'CCCCCCCCCCCC'
const COD_INACTIVO = 'DDDDDDDDDDDD'

let ip = 0
function pedir(cuerpo, { metodo = 'POST' } = {}) {
  ip++ // una IP por llamada: estas pruebas no prueban el cupo por IP
  const headers = { origin: 'https://edificia.web.app' }
  return manejar({ method: metodo, path: '/api/reservas', query: {}, body: cuerpo, ip: `10.0.0.${ip}`, headers, get: (h) => headers[h.toLowerCase()] })
}
const crear = (extra = {}) => pedir({ accion: 'crear', condominio: 'alerces', codigo: COD_A, espacio: 'quincho', fecha: '2026-12-24', bloque: 0, ...extra })

beforeEach(async () => {
  await limpiar(projectId)
  await db.doc('condominios/alerces').set({ nombre: 'Los Alerces' })
  await db.doc('condominios/alerces/espacios_reservables/quincho').set({
    nombre: 'Quincho', activo: true, dias_anticipacion: 14, max_por_unidad: 2,
    bloques: [{ inicio: '12:00', fin: '16:00' }, { inicio: '18:00', fin: '23:00' }, { inicio: '25:00', fin: '26:00' }],
  })
  await db.doc('condominios/alerces/espacios_reservables/sala').set({ nombre: 'Sala', activo: false, bloques: [{ inicio: '10:00', fin: '12:00' }] })
  await db.doc(`cuentas_unidad/${COD_A}`).set({ condominio_id: 'alerces', etiqueta: 'Torre A · 101', activa: true })
  await db.doc(`cuentas_unidad/${COD_B}`).set({ condominio_id: 'alerces', etiqueta: 'Torre A · 102', activa: true })
  await db.doc(`cuentas_unidad/${COD_OTRO}`).set({ condominio_id: 'otro', etiqueta: 'Torre Z · 9', activa: true })
  await db.doc(`cuentas_unidad/${COD_INACTIVO}`).set({ condominio_id: 'alerces', etiqueta: 'Torre A · 103', activa: false })
})

describe('reservas: funciones puras', () => {
  it('"hoy" es el día de Santiago, no el de UTC', () => {
    // 01:30 UTC del 23 = 22:30 del 22 en Santiago.
    assert.equal(hoyEn(Date.parse('2026-12-23T01:30:00Z')), '2026-12-22')
  })
  it('una fecha reservable es real y está dentro de la ventana', () => {
    assert.equal(fechaReservable(HOY, HOY, 14), true)
    assert.equal(fechaReservable('2027-01-05', HOY, 14), true)
    assert.equal(fechaReservable('2027-01-06', HOY, 14), false)
    assert.equal(fechaReservable('2026-12-21', HOY, 14), false)
    assert.equal(fechaReservable('2027-02-31', '2027-02-01', 60), false)
    assert.equal(fechaReservable('mañana', HOY, 14), false)
  })
  it('leerEspacio descarta lo inactivo y los bloques mal formados', () => {
    assert.equal(leerEspacio('x', { nombre: 'X', activo: false, bloques: [{ inicio: '10:00', fin: '11:00' }] }), null)
    assert.equal(leerEspacio('x', { nombre: 'X', activo: true, bloques: [{ inicio: '12:00', fin: '11:00' }] }), null)
    const e = leerEspacio('x', { nombre: 'X', activo: true, bloques: [{ inicio: '10:00', fin: '11:00' }], dias_anticipacion: 999 })
    assert.equal(e.diasAnticipacion, 30, 'un valor fuera de rango cae al por defecto')
    assert.equal(e.maxPorUnidad, 2)
  })
})

describe('reservas: endpoint', () => {
  it('solo POST, con CORS para el sitio', async () => {
    const r = await pedir({}, { metodo: 'GET' })
    assert.equal(r.codigo, 405)
    assert.equal(r.cabeceras['Access-Control-Allow-Origin'], 'https://edificia.web.app')
    assert.equal((await pedir({ accion: 'borrar_todo', condominio: 'alerces' })).codigo, 400)
    assert.equal((await pedir({ accion: 'mias', condominio: '../x' })).codigo, 400)
  })

  it('la disponibilidad muestra los bloques válidos y cuáles están tomados', async () => {
    await crear()
    const r = await pedir({ accion: 'disponibilidad', condominio: 'alerces', espacio: 'quincho', fecha: '2026-12-24' })
    assert.equal(r.codigo, 200)
    assert.deepEqual(r.cuerpo.bloques.map((b) => [b.inicio, b.libre]), [['12:00', false], ['18:00', true]])
    assert.equal(JSON.stringify(r.cuerpo).includes('101'), false, 'no dice qué unidad reservó')
  })

  it('crea una reserva sin guardar el código de la unidad', async () => {
    const r = await crear()
    assert.equal(r.codigo, 201)
    const doc = (await db.doc(`reservas/${idReserva('alerces', 'quincho', '2026-12-24', 0)}`).get()).data()
    assert.equal(doc.estado, 'Confirmada')
    assert.equal(doc.unidad_etiqueta, 'Torre A · 101')
    assert.equal(doc.unidad_huella, huellaUnidad(COD_A))
    assert.equal(doc.mes, '2026-12')
    assert.equal(JSON.stringify(doc).includes(COD_A), false)
  })

  it('no deja reservar dos veces el mismo bloque', async () => {
    assert.equal((await crear()).codigo, 201)
    const r = await crear({ codigo: COD_B })
    assert.equal(r.codigo, 409)
  })

  it('rechaza códigos inexistentes, inactivos o de otro edificio con el mismo mensaje', async () => {
    for (const codigo of ['ZZZZZZZZZZZZ', COD_INACTIVO, COD_OTRO, 'corto']) {
      const r = await crear({ codigo })
      assert.equal(r.codigo, 404, codigo)
      assert.equal(r.cuerpo.error, 'No encontramos ese código de unidad')
    }
  })

  it('rechaza espacios inactivos, fechas fuera de la ventana y bloques inexistentes', async () => {
    assert.equal((await crear({ espacio: 'sala' })).codigo, 404)
    assert.equal((await crear({ fecha: '2026-12-21' })).codigo, 400)
    assert.equal((await crear({ fecha: '2027-01-30' })).codigo, 400)
    assert.equal((await crear({ bloque: 2 })).codigo, 400, 'el bloque 25:00 era inválido y se descartó')
    assert.equal((await crear({ bloque: '0' })).codigo, 400)
  })

  it('respeta el máximo de reservas vigentes por unidad y espacio', async () => {
    assert.equal((await crear({ fecha: '2026-12-24' })).codigo, 201)
    assert.equal((await crear({ fecha: '2026-12-25' })).codigo, 201)
    const r = await crear({ fecha: '2026-12-26' })
    assert.equal(r.codigo, 422)
    // Otra unidad sí puede.
    assert.equal((await crear({ fecha: '2026-12-26', codigo: COD_B })).codigo, 201)
  })

  it('"mias" lista solo las de la unidad, ordenadas', async () => {
    await crear({ fecha: '2026-12-25', bloque: 1 })
    await crear({ fecha: '2026-12-24', bloque: 0 })
    await crear({ fecha: '2026-12-27', codigo: COD_B })
    const r = await pedir({ accion: 'mias', condominio: 'alerces', codigo: COD_A })
    assert.equal(r.codigo, 200)
    assert.deepEqual(r.cuerpo.reservas.map((x) => x.fecha), ['2026-12-24', '2026-12-25'])
    assert.equal('unidad_huella' in r.cuerpo.reservas[0], false)
  })

  it('cancela solo una reserva propia y futura, y el bloque vuelve a quedar libre', async () => {
    const { cuerpo } = await crear()
    const id = cuerpo.reserva.id
    assert.equal((await pedir({ accion: 'cancelar', condominio: 'alerces', codigo: COD_B, reserva: id })).codigo, 404, 'ajena')
    assert.equal((await pedir({ accion: 'cancelar', condominio: 'otro', codigo: COD_OTRO, reserva: id })).codigo, 404, 'otro edificio')
    const r = await pedir({ accion: 'cancelar', condominio: 'alerces', codigo: COD_A, reserva: id })
    assert.equal(r.codigo, 200)
    assert.equal(r.cuerpo.reserva.estado, 'Cancelada')
    assert.equal(r.cuerpo.reserva.cancelada_por, 'residente')
    assert.equal((await pedir({ accion: 'cancelar', condominio: 'alerces', codigo: COD_A, reserva: id })).codigo, 409)
    assert.equal((await crear({ codigo: COD_B })).codigo, 201, 'el bloque cancelado se puede volver a tomar')
  })

  it('no cancela una reserva que ya pasó', async () => {
    await db.doc(`reservas/${idReserva('alerces', 'quincho', '2026-12-20', 0)}`).set({
      condominio_id: 'alerces', espacio_id: 'quincho', fecha: '2026-12-20', estado: 'Confirmada', unidad_huella: huellaUnidad(COD_A),
    })
    const r = await pedir({ accion: 'cancelar', condominio: 'alerces', codigo: COD_A, reserva: idReserva('alerces', 'quincho', '2026-12-20', 0) })
    assert.equal(r.codigo, 409)
  })
})
