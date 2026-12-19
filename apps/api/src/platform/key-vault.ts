import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const nonceSize = 12
const tagSize = 16
const version = 'v1.'

export function createKeyVault(master?: string) {
  const encoded = master?.trim()
  if (!encoded) return
  const key = Buffer.from(encoded, 'base64')
  if (key.length !== 32 || key.toString('base64') !== encoded)
    throw new Error('OPENAI_KEY_ENCRYPTION_KEY must be 32 bytes encoded as base64.')

  // Bind the envelope to its row so swapping ciphertexts cannot swap credentials.
  const aad = (id: string) => Buffer.from('openai:' + version + id)
  function encrypt(id: string, apiKey: string) {
    const nonce = randomBytes(nonceSize)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(aad(id))
    const ciphertext = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()])
    return version + Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64url')
  }

  function decrypt(id: string, encrypted: string) {
    const data = Buffer.from(encrypted.slice(version.length), 'base64url')
    const start = nonceSize + tagSize
    if (data.length <= start || version + data.toString('base64url') !== encrypted)
      throw new Error('Invalid OpenAI key envelope.')
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, nonceSize), {
      authTagLength: tagSize,
    })
    decipher.setAAD(aad(id))
    decipher.setAuthTag(data.subarray(nonceSize, start))
    return Buffer.concat([decipher.update(data.subarray(start)), decipher.final()]).toString('utf8')
  }

  return { encrypt, decrypt }
}
