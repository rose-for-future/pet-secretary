import { describe, expect, it } from 'vitest'
import { PET_SKINS } from './pet-skins'

describe('PET_SKINS', () => {
  it('dog uses the transparent head-wag gif asset', () => {
    expect(PET_SKINS.dog.kind).toBe('gif')
    if (PET_SKINS.dog.kind !== 'gif') throw new Error('dog skin must be a gif')
    expect(PET_SKINS.dog.src).toBe('./pet/dog_generated/head_wag_cutout.gif')
  })
})
