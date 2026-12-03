// The way back to an owner's page without the link: the short code from our message.
// There are no accounts and no passwords. A code names one page, exactly as the link does.
//
// DEMO_OWNERS are the two pages the sign-in page offers ready-filled when this build is shown.
// The first is the business the live demo is about (Stick With Me Sweets, New York; world/public/data/show.json
// heroAd), whose ad is not bought; the second is one whose ad is bought. They are real businesses that have
// not seen their ads, so this is for the stage build only. Before anything public, put owners here who have
// agreed to be shown, or leave the list empty and the sign-in page offers none.

export const DEMO_OWNERS: string[] = ['swmsweets', 'kaffaroastery'];

/** 'kaffaroastery' -> 'KAFFA-7Q2M'. The same slug always gives the same code. */
export function ownerCode(slug: string): string {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const tail = (h >>> 0).toString(36).toUpperCase().padStart(4, '0').slice(-4);
  const head = slug.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase();
  return `${head}-${tail}`;
}

/** The page a code opens, or null when no page has that code. Spaces and letter case do not matter. */
export function slugOfCode(code: string, slugs: string[]): string | null {
  const wanted = code.replace(/\s+/g, '').toUpperCase();
  if (!wanted) return null;
  return slugs.find((s) => ownerCode(s) === wanted) ?? null;
}

const MINE = 'gl.mine';

/** The page this browser last opened as its owner, so the landing page can offer the way back. */
export function readMine(): string | null {
  try {
    return window.localStorage.getItem(MINE);
  } catch {
    return null;
  }
}

export function rememberMine(slug: string): void {
  try {
    window.localStorage.setItem(MINE, slug);
  } catch {
    // Private mode: the way back is simply not offered.
  }
}
