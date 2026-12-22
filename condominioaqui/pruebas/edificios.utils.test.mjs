// Pruebas de la lógica pura de varios edificios por administrador.
//   node --test pruebas/edificios.utils.test.mjs
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { armarAlta, edificiosDe, elegirEdificioActivo, slugDesdeNombre, totalUnidades, IDS_RESERVADOS } from '../src/utils/edificios.js'

describe('edificiosDe', () => {
  test('un perfil sin lista tiene su edificio; con lista, la lista más el suyo, sin repetir', () => {
    assert.deepEqual(edificiosDe({ condominio_id: 'a' }), ['a'])
    assert.deepEqual(edificiosDe({ condominio_id: 'a', condominios_ids: ['a', 'b'] }), ['a', 'b'])
    assert.deepEqual(edificiosDe({ condominio_id: 'a', condominios_ids: ['b', 'c'] }).sort(), ['a', 'b', 'c'])
  })
  test('ignora basura y perfiles vacíos', () => {
    assert.deepEqual(edificiosDe({ condominio_id: 'a', condominios_ids: [5, null, '', 'b'] }), ['a', 'b'])
    assert.deepEqual(edificiosDe(null), [])
    assert.deepEqual(edificiosDe({ condominios_ids: 'x' }), [])
  })
})

describe('elegirEdificioActivo', () => {
  const ids = ['a', 'b', 'c']
  test('respeta lo guardado solo si sigue siendo suyo', () => {
    assert.equal(elegirEdificioActivo(ids, 'b', 'a'), 'b')
    assert.equal(elegirEdificioActivo(ids, 'ajeno', 'a'), 'a')
  })
  test('cae al de origen, luego al primero, luego a null', () => {
    assert.equal(elegirEdificioActivo(ids, null, 'c'), 'c')
    assert.equal(elegirEdificioActivo(ids, null, 'zzz'), 'a')
    assert.equal(elegirEdificioActivo([], 'a', 'a'), null)
  })
})

describe('slugDesdeNombre', () => {
  test('quita tildes, símbolos y espacios', () => {
    assert.equal(slugDesdeNombre('Condominio Los Álamos 2'), 'condominio-los-alamos-2')
    assert.equal(slugDesdeNombre('  ¡Edificio  Ñuñoa!  '), 'edificio-nunoa')
  })
  test('acota a 40 sin dejar guion al final y tolera vacíos', () => {
    const s = slugDesdeNombre('a'.repeat(39) + ' bbbbbb')
    assert.ok(s.length <= 40 && !s.endsWith('-'))
    assert.equal(slugDesdeNombre(''), '')
    assert.equal(slugDesdeNombre(undefined), '')
  })
})

describe('armarAlta', () => {
  const base = { nombre: 'Los Alerces', id: 'los-alerces', torres: [{ nombre: 'Torre A', pisos: '12', unidades_por_piso: '4' }] }

  test('arma el cuerpo con números reales, e instalaciones solo si valen true', () => {
    const r = armarAlta({ ...base, instalaciones: { ascensores: true, gas: 'x' } })
    assert.equal(r.error, undefined)
    assert.deepEqual(r.cuerpo.torres, [{ nombre: 'Torre A', pisos: 12, unidades_por_piso: 4 }])
    assert.deepEqual(r.cuerpo.instalaciones, { ascensores: true, gas: false, piscina: false, electrogeno: false })
    assert.equal(r.unidades, 48)
  })
  test('no lleva más campos que los que el servidor espera', () => {
    const r = armarAlta({ ...base, condominios_ids: ['ajeno'], rol: 'ADMINISTRADOR' })
    assert.deepEqual(Object.keys(r.cuerpo).sort(), ['id', 'instalaciones', 'nombre', 'torres'])
  })
  test('rechaza nombre, link y torres inválidos', () => {
    assert.ok(armarAlta({ ...base, nombre: 'ab' }).error)
    for (const id of ['', 'ab', 'Los-Alerces', 'los alerces', 'x'.repeat(41)]) assert.ok(armarAlta({ ...base, id }).error, id)
    for (const id of IDS_RESERVADOS) assert.ok(armarAlta({ ...base, id }).error, id)
    for (const torres of [[], [{ nombre: '', pisos: '2', unidades_por_piso: '2' }], [{ nombre: 'A', pisos: '0', unidades_por_piso: '2' }],
      [{ nombre: 'A', pisos: 'dos', unidades_por_piso: '2' }], [{ nombre: 'A', pisos: '100', unidades_por_piso: '2' }],
      [{ nombre: 'A', pisos: '2', unidades_por_piso: '2' }, { nombre: ' a ', pisos: '2', unidades_por_piso: '2' }]]) {
      assert.ok(armarAlta({ ...base, torres }).error, JSON.stringify(torres))
    }
  })
  test('rechaza más de 3.000 unidades', () => {
    const torres = Array.from({ length: 4 }, (_, i) => ({ nombre: `T${i}`, pisos: '99', unidades_por_piso: '99' }))
    assert.match(armarAlta({ ...base, torres }).error, /demasiadas/)
  })
})

describe('totalUnidades', () => {
  test('suma pisos por unidades y tolera campos vacíos', () => {
    assert.equal(totalUnidades([{ pisos: '12', unidades_por_piso: '4' }, { pisos: '10', unidades_por_piso: '2' }]), 68)
    assert.equal(totalUnidades([{ pisos: '', unidades_por_piso: '4' }]), 0)
    assert.equal(totalUnidades(undefined), 0)
  })
})
