// Shared state of the pitch screen. Owner: the director of this build. Lanes read and set; they do not change this file's shape
// (add an optional field at the end with your lane name if you must).
import { create } from 'zustand'
import type { CityId, Show } from './contract'

export interface ShowState {
  /** id of the current beat */
  beat: string
  /** the city on screen */
  city: CityId
  /** the business that is open, null when none */
  biz: string | null
  /** true once the live CREEM payment for show.heroAd has landed */
  paid: boolean
  show: Show | null
  /** director, 16:58 EET: true while someone plays inside a scene (Veikka in the Times Square build). The shell then ignores arrows and Space; only PageDown / PageUp move the beat. The scene that sets it clears it. */
  hold?: boolean
  set: (p: Partial<Omit<ShowState, 'set'>>) => void
}

export const useShow = create<ShowState>((set) => ({
  beat: 'sauna', city: 'new-york', biz: null, paid: false, show: null,
  set: (p) => set(p),
}))
