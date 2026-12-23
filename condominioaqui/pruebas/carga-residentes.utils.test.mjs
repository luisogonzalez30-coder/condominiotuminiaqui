// Pruebas de la carga masiva de teléfonos (lógica pura).
//   node --test pruebas/carga-residentes.utils.test.mjs
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { armarPlantilla, detectarSeparador, interpretarCarga, interpretarTelefono, MAX_FILAS, parsearTabla } from '../src/utils/cargaResidentes.js'
import { armarCsv } from '../src/utils/gastosComunes.js'

const u = (codigo, torre, unidad, extra = {}) => ({ codigo, torre, unidad, etiqueta: `${torre} · ${unidad}`, activa: true, ...extra })
const UNIDADES = [
  u('AAA111', 'Torre A', '101'),
  u('AAA112', 'Torre A', '102', { contacto_whatsapp: '+56911112222' }),
  u('BBB101', 'Torre B', '101'),
  u('CCC001', 'Casas', 'Casa 1'),
  u('AAA201', 'Torre A', '201', { activa: false }), // desactivada
  u('DDD777', 'Torre A', '777'),
]
const cargar = (texto, unidades = UNIDADES) => interpretarCarga(texto, unidades)
const estados = (r) => r.filas.map((f) => f.estado)

describe('parsearTabla', () => {
  test('separa por ; , o tabulación según lo que más aparece', () => {
    assert.deepEqual(parsearTabla('a;b;c\r\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']])
    assert.deepEqual(parsearTabla('a,b,c\n1,2,3'), [['a', 'b', 'c'], ['1', '2', '3']])
    assert.deepEqual(parsearTabla('a\tb\tc\n1\t2\t3'), [['a', 'b', 'c'], ['1', '2', '3']])
    assert.equal(detectarSeparador('x;y;z'), ';')
  })
  test('comillas: separador, comilla doble y salto de línea dentro de una celda', () => {
    assert.deepEqual(parsearTabla('a;"b;c";d'), [['a', 'b;c', 'd']])
    assert.deepEqual(parsearTabla('"di ""hola""";x'), [['di "hola"', 'x']])
    assert.deepEqual(parsearTabla('"uno\ndos";x'), [['uno\ndos', 'x']])
  })
  test('ignora el BOM, líneas vacías y espacios de los bordes', () => {
    assert.deepEqual(parsearTabla('\uFEFFa;b\n\n  1 ; 2 \n;;\n'), [['a', 'b'], ['1', '2']])
    assert.deepEqual(parsearTabla(''), [])
    assert.deepEqual(parsearTabla(undefined), [])
  })
  test('quita el apóstrofe que armarCsv pone delante de un "+"', () => {
    assert.deepEqual(parsearTabla("Torre A;101;'+56912345678"), [['Torre A', '101', '+56912345678']])
  })
})

describe('interpretarTelefono', () => {
  test('acepta lo que la gente escribe y lo deja en +569XXXXXXXX', () => {
    for (const t of ['912345678', '9 1234 5678', '+56 9 1234 5678', '56912345678', ' 9-1234-5678 ', '(9) 1234 5678']) {
      assert.equal(interpretarTelefono(t).telefono, '+56912345678', t)
    }
  })
  test('rechaza lo que no es un celular chileno', () => {
    for (const t of ['12345', '812345678', '5691234567', '+1 415 555 2671', 'sin teléfono', '9123456789012']) {
      assert.ok(interpretarTelefono(t).error, t)
    }
  })
  test('vacío no es un error; "borrar" es una orden', () => {
    assert.deepEqual(interpretarTelefono('  '), { vacio: true })
    assert.deepEqual(interpretarTelefono('Borrar'), { borrar: true })
  })
  test('dos teléfonos en una celda: error claro, no se elige uno', () => {
    assert.match(interpretarTelefono('912345678 / 987654321').error, /más de un teléfono/)
  })
})

describe('interpretarCarga: columnas', () => {
  test('con encabezado, en cualquier orden y con otros nombres', () => {
    const r = cargar('Celular;Departamento;Edificio\n9 1234 5678;101;Torre A')
    assert.equal(r.resumen.errores, 0)
    assert.deepEqual(r.cambios.map((c) => [c.codigo, c.contacto_whatsapp]), [['AAA111', '+56912345678']])
  })
  test('sin encabezado: torre, unidad, teléfono (3 columnas) o unidad, teléfono (2)', () => {
    assert.equal(cargar('Torre A;101;912345678').cambios[0].codigo, 'AAA111')
    assert.equal(cargar('777;912345678', [u('DDD777', 'Única', '777')]).cambios[0].codigo, 'DDD777')
  })
  test('columna "etiqueta" ("Torre A · 101")', () => {
    const r = cargar('Etiqueta;Teléfono\nTorre A · 101;912345678\nTorre B - 101;922223333')
    assert.deepEqual(r.cambios.map((c) => c.codigo), ['AAA111', 'BBB101'])
  })
  test('no reconoce un archivo de una sola columna, ni uno vacío, ni uno con solo encabezado', () => {
    assert.match(cargar('hola\nmundo').error, /columnas/)
    assert.match(cargar('').error, /vac/)
    assert.match(cargar('Torre;Unidad;Teléfono').error, /encabezado/)
  })
  test('demasiadas filas', () => {
    const filas = Array.from({ length: MAX_FILAS + 1 }, () => 'Torre A;101;912345678').join('\n')
    assert.match(cargar(`Torre;Unidad;Teléfono\n${filas}`).error, /demasiadas/)
  })
})

describe('interpretarCarga: encontrar la unidad', () => {
  const una = (torre, unidad) => cargar(`Torre;Unidad;Teléfono\n${torre};${unidad};912345678`)

  test('sin tildes, mayúsculas, ni prefijos: "A" por "Torre A", "Depto 101" por "101"', () => {
    for (const [t, n] of [['Torre A', '101'], ['torre a', '101'], ['A', '101'], ['TORRE  A', 'Depto 101'], ['a', 'dpto. 101'], ['Torre A', 'N° 101']]) {
      assert.equal(una(t, n).cambios[0]?.codigo, 'AAA111', `${t} / ${n}`)
    }
  })
  test('casas: "Casa 1" y también "1"', () => {
    assert.equal(una('Casas', 'Casa 1').cambios[0].codigo, 'CCC001')
    assert.equal(una('Casas', '1').cambios[0].codigo, 'CCC001')
  })
  test('sin columna torre: sirve si el número es único; es error si se repite entre torres', () => {
    assert.equal(cargar('Unidad;Teléfono\n777;912345678').cambios[0].codigo, 'DDD777')
    const dudosa = cargar('Unidad;Teléfono\n101;912345678')
    assert.equal(dudosa.resumen.errores, 1)
    assert.match(dudosa.filas[0].motivo, /varias torres/)
  })
  test('una unidad que no existe es error de esa fila, con su línea', () => {
    const r = cargar('Torre;Unidad;Teléfono\nTorre A;101;912345678\nTorre A;999;912345678')
    assert.equal(r.filas[1].estado, 'error')
    assert.equal(r.filas[1].linea, 3)
    assert.match(r.filas[1].motivo, /No existe/)
    assert.equal(r.cambios.length, 1)
  })
  test('una unidad con el código desactivado se explica y no se carga', () => {
    const r = una('Torre A', '201')
    assert.equal(r.cambios.length, 0)
    assert.match(r.filas[0].motivo, /código activo/)
  })
})

describe('interpretarCarga: estados frente a lo guardado', () => {
  test('nuevo, cambia, igual, sin teléfono y error en un mismo archivo', () => {
    const r = cargar([
      'Torre;Unidad;Teléfono',
      'Torre A;101;912345678', // nuevo
      'Torre A;102;922223333', // cambia (tenía +56911112222)
      'Torre B;101;',          // sin teléfono
      'Casas;Casa 1;abc',      // error
      'Torre A;777;911112222', // nuevo
      'Torre A;777;911112222', // repetida con el mismo teléfono
    ].join('\n'))
    assert.deepEqual(estados(r), ['nuevo', 'cambia', 'sin_telefono', 'error', 'nuevo', 'igual'])
    assert.deepEqual(r.resumen, { total: 6, nuevos: 2, cambian: 1, borran: 0, iguales: 1, sinTelefono: 1, errores: 1 })
    assert.equal(r.cambios.find((c) => c.codigo === 'AAA112').anterior, '+56911112222')
  })
  test('el mismo teléfono que ya está guardado no genera escritura', () => {
    const r = cargar('Torre;Unidad;Teléfono\nTorre A;102;9 1111 2222')
    assert.equal(r.filas[0].estado, 'igual')
    assert.equal(r.cambios.length, 0)
  })
  test('"borrar" limpia el teléfono guardado; borrar donde no hay nada no escribe', () => {
    const r = cargar('Torre;Unidad;Teléfono\nTorre A;102;borrar\nTorre A;101;borrar')
    assert.deepEqual(estados(r), ['borra', 'igual'])
    assert.deepEqual(r.cambios, [{ codigo: 'AAA112', etiqueta: 'Torre A · 102', contacto_whatsapp: '', anterior: '+56911112222' }])
  })
  test('la misma unidad con dos teléfonos distintos: ambas filas en error y no se escribe ninguna', () => {
    const r = cargar('Torre;Unidad;Teléfono\nTorre A;101;911111111\nTorre A;101;922222222')
    assert.deepEqual(estados(r), ['error', 'error'])
    assert.match(r.filas[0].motivo, /líneas 2, 3/)
    assert.equal(r.cambios.length, 0)
  })
  test('avisa (sin bloquear) si un teléfono se repite en demasiadas unidades', () => {
    const muchas = Array.from({ length: 7 }, (_, i) => u(`X${i}`, 'Torre Z', String(i + 1)))
    const texto = ['Torre;Unidad;Teléfono', ...muchas.map((m) => `Torre Z;${m.unidad};912345678`)].join('\n')
    const r = cargar(texto, muchas)
    assert.equal(r.cambios.length, 7)
    assert.equal(r.avisos.length, 1)
    assert.match(r.avisos[0], /7 unidades/)
  })
})

describe('plantilla de ida y vuelta', () => {
  test('la planilla trae todas las unidades activas, ordenadas, con el teléfono actual', () => {
    const { encabezados, filas } = armarPlantilla(UNIDADES)
    assert.deepEqual(encabezados, ['Torre', 'Unidad', 'Teléfono'])
    assert.equal(filas.length, 5) // sin la desactivada
    assert.deepEqual(filas.find((f) => f[1] === '102'), ['Torre A', '102', '9 1111 2222'])
  })
  test('descargada tal cual y vuelta a subir, no cambia nada (Excel incluido: ";", BOM, CRLF)', () => {
    const { encabezados, filas } = armarPlantilla(UNIDADES)
    const r = cargar(armarCsv(encabezados, filas))
    assert.equal(r.resumen.errores, 0)
    assert.equal(r.cambios.length, 0)
  })
  test('completada en Excel con teléfonos, carga uno por unidad', () => {
    const { encabezados, filas } = armarPlantilla(UNIDADES)
    const completada = filas.map((f, i) => [f[0], f[1], `9 ${String(1000 + i).padStart(4, '0')} 0000`])
    const r = cargar(armarCsv(encabezados, completada))
    assert.equal(r.resumen.errores, 0)
    assert.equal(r.cambios.length, 5)
    assert.equal(new Set(r.cambios.map((c) => c.codigo)).size, 5)
  })
})
