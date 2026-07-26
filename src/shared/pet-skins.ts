import type { PetSkin } from './types'

export type PetSkinAsset =
  | { kind: 'frames'; base: string; frameCount: number; fps: number; lookBase?: string; lookFrameCount?: number }
  | { kind: 'gif'; src: string }

export const PET_SKINS: Record<PetSkin, PetSkinAsset> = {
  cat: {
    kind: 'frames',
    base: './pet/cat_british/idle/',
    frameCount: 121,
    fps: 24,
    lookBase: './pet/cat_british/head360/',
    lookFrameCount: 192
  },
  dog: {
    kind: 'gif',
    src: './pet/dog_generated/head_wag_cutout.gif'
  }
}
