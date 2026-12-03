// The contract between the four lanes of the pitch screen. Owner: the director of this build (the thread that started the lanes).
// Lanes import from here and from store.ts and beats.ts, and edit only their own folders. A lane that needs a new field adds it
// at the end of the type as OPTIONAL, with its lane name in a comment. Never rename or remove what is here.
import type { FC } from 'react'

export type CityId = 'helsinki' | 'new-york' | 'boston'
export type SceneId = 'city' | 'dossier' | 'studio' | 'finale'

/** One step of the pitch. The presenter moves with ArrowRight / Space; every beat is a URL (?beat=<id>). */
export interface Beat {
  id: string
  /** the scene that implements this beat */
  scene: SceneId
  /** when set, this beat is an overlay drawn over that scene, which stays visible and alive underneath */
  over?: SceneId
  /** start time in the 3:00 pitch, m:ss */
  at: string
  /** what the presenter says during this beat (the screen must make this sentence true and visible) */
  say: string
  /** what must be on screen */
  screen: string
}

export interface SceneProps {
  /** the current beat when this scene is on screen (as the scene itself or as the stage under an overlay), else null */
  beat: Beat | null
  /** false: off screen. Stop render loops, video and sound; keep everything loaded so coming back is instant */
  active: boolean
}

/** default export of src/scenes/<id>/index.tsx */
export interface SceneModule {
  id: SceneId
  Component: FC<SceneProps>
  /** called once at load, before the pitch starts: fetch data, warm tiles, decode video, so no beat ever waits */
  preload?: () => Promise<void>
}

/** public/data/show.json: which businesses the pitch opens. Owner: the director of this build. */
export interface Show {
  /** the city the pitch flies to after Startup Sauna; keys N and B switch between new-york and boston live */
  city: CityId
  /** the business opened in the dossier beats (a slug in that city) */
  biz: Record<CityId, string>
  /** the film played at the end, and the page whose payment is taken live */
  heroAd: string
  site: string
}

/** One business the system found. public/data/city/businesses.json is Biz[]. Owner: lane city. Read by every lane. Real data only. */
export interface Biz {
  slug: string
  name: string
  city: CityId
  lat: number
  lon: number
  segment: string
  url: string
  /** a real picture of the business or its product, path under public/ */
  image: string | null
  /** ISO time the system found it (from the hunt files), drives the timeline in the last beat */
  foundAt: string
  /** how far the system has got with it */
  status: 'found' | 'researched' | 'planned' | 'filming' | 'filmed' | 'paid'
  /** one short line: what an agent is doing for it now or did last ("reading 214 reviews", "shot 3 of 5 rendering") */
  working: string | null
  /** the ads the business runs itself (Meta Ad Library), null when not checked */
  ownAds: { running: number; hasVideo: boolean; source: string } | null
  /** our film for it, paths under public/ */
  film: { poster: string; preview: string; seconds: number } | null
}

/** window.world, set by lane city. Lets overlays stick to buildings and ask for camera moves. */
export interface WorldBridge {
  ready: boolean
  /** screen position of a place; null before ready */
  project(lat: number, lon: number, altMetres?: number): { x: number; y: number; visible: boolean } | null
  /** named camera views: 'globe', 'sauna', 'city:<cityId>', 'biz:<slug>', 'orbit' */
  flyTo(view: string, ms?: number): Promise<void>
  /** called after every rendered frame; returns the unsubscribe */
  onFrame(cb: () => void): () => void
}
declare global { interface Window { world?: WorldBridge } }
