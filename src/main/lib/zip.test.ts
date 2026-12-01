import { describe, expect, it } from 'vitest'
import { crc32, createZip, readZip } from './zip'

describe('zip', () => {
  it('round-trips text and binary entries', () => {
    const binary = Buffer.from([0, 1, 2, 253, 254, 255, 128, 64, 32, 16])
    const zip = createZip([
      { name: 'manifest.json', data: Buffer.from('{"a":1}', 'utf8') },
      { name: 'files/abc123', data: binary },
    ])

    const entries = readZip(zip)
    expect(entries.get('manifest.json')!.toString('utf8')).toBe('{"a":1}')
    expect(Buffer.from(entries.get('files/abc123')!)).toEqual(binary)
  })

  it('round-trips an empty archive', () => {
    const entries = readZip(createZip([]))
    expect(entries.size).toBe(0)
  })

  it('computes a stable CRC32', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
  })
})
