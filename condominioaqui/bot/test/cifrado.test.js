const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { leerClave, cifrar, descifrar } = require('../src/cifrado')

const CLAVE = crypto.randomBytes(32)

describe('cifrado de tokens', () => {
  it('cifra y descifra, y el texto guardado no contiene el secreto', () => {
    const guardado = cifrar('APP_USR-123-secreto', CLAVE, 'mp:alerces:access')
    assert.ok(!guardado.includes('APP_USR'))
    assert.match(guardado, /^v1\./)
    assert.equal(descifrar(guardado, CLAVE, 'mp:alerces:access'), 'APP_USR-123-secreto')
  })

  it('cada cifrado usa un IV distinto', () => {
    assert.notEqual(cifrar('x', CLAVE, 'c'), cifrar('x', CLAVE, 'c'))
  })

  it('no se puede mover un secreto a otro edificio o campo, ni con otra clave, ni manipulado', () => {
    const g = cifrar('secreto', CLAVE, 'mp:alerces:access')
    assert.throws(() => descifrar(g, CLAVE, 'mp:otro:access'))
    assert.throws(() => descifrar(g, CLAVE, 'mp:alerces:refresh'))
    assert.throws(() => descifrar(g, crypto.randomBytes(32), 'mp:alerces:access'))
    const partes = g.split('.')
    partes[3] = Buffer.from('otro').toString('base64url')
    assert.throws(() => descifrar(partes.join('.'), CLAVE, 'mp:alerces:access'))
    assert.throws(() => descifrar('basura', CLAVE, 'mp:alerces:access'))
  })

  it('acepta clave de 32 bytes en hex o base64 y rechaza claves cortas o vacías', () => {
    assert.equal(leerClave(CLAVE.toString('hex')).length, 32)
    assert.equal(leerClave(CLAVE.toString('base64')).length, 32)
    for (const mala of [undefined, '', 'corta', crypto.randomBytes(16).toString('hex'), crypto.randomBytes(16).toString('base64')]) {
      assert.throws(() => leerClave(mala), /32 bytes/)
    }
  })
})
