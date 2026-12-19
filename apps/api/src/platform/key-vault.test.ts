import { randomBytes, randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { createKeyVault } from './key-vault.js'

it('keeps encryption optional and rejects malformed master keys', () => {
  expect(createKeyVault()).toBeUndefined()
  expect(createKeyVault(' ')).toBeUndefined()
  const encoded = randomBytes(32).toString('base64')
  for (const value of [encoded + '!', randomBytes(31).toString('base64'), 'invalid']) {
    expect(() => createKeyVault(value)).toThrow('OPENAI_KEY_ENCRYPTION_KEY')
  }
})

it('authenticates the key, row, nonce and ciphertext with a fresh nonce on every write', () => {
  const master = randomBytes(32).toString('base64')
  const vault = createKeyVault(master)!
  const id = randomUUID()
  const secret = 'sk-test-credential'
  const encrypted = vault.encrypt(id, secret)
  expect(encrypted).not.toContain(secret)
  expect(vault.encrypt(id, secret)).not.toBe(encrypted)
  expect(createKeyVault(master)!.decrypt(id, encrypted)).toBe(secret)
  expect(() => vault.decrypt(randomUUID(), encrypted)).toThrow()
  expect(() => vault.decrypt(id, encrypted.replace('v1.', 'v2.'))).toThrow()
  const other = createKeyVault(randomBytes(32).toString('base64'))!
  expect(() => other.decrypt(id, encrypted)).toThrow()
  const bytes = Buffer.from(encrypted.slice(3), 'base64url')
  for (const offset of [0, 12, bytes.length - 1]) {
    const tampered = Buffer.from(bytes)
    tampered[offset] ^= 1
    expect(() => vault.decrypt(id, 'v1.' + tampered.toString('base64url'))).toThrow()
  }
})
