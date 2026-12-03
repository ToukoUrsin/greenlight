import { COPY, STUDIO, type Lang } from '../copy';
import { clock } from '../data/facts';
import { FrameStill } from '../components/FilmStrip';
import type { Revision } from '../data/sheet';

/**
 * What to tell the owner when a request did not come back as a film. The service's own reason is
 * written for us; the two an owner can act on or should understand are said in their words.
 */
export function takeSays(lang: Lang, take: Revision['take'], onlyNotes: boolean): string {
  const d = COPY[lang].offer.direct;
  const o = COPY[lang].owner;
  if (take.status === 'failed') return d.takeFailed;
  if (onlyNotes) return o.noted;
  const why = take.status === 'recorded' ? take.why : '';
  if (/too long for this end card/i.test(why)) return o.thread.tooLong;
  if (/needs the film project/i.test(why)) return o.thread.inFilm;
  return d.takeRecorded;
}

interface ThreadProps {
  lang: Lang;
  /** Every revision the service holds for this business, oldest first. */
  revisions: Revision[];
  /** The number a revision's film carries on this page ('Version 2'), or 0 when it has no film. */
  numberOf: (rev: number) => number;
  /** The film file of a revision, when one was cut. */
  filmOf: (rev: number) => string | null;
  onPlay: (rev: number) => void;
  onSeek: (seconds: number) => void;
}

/**
 * What the owner has asked for and what came back, in order, as a conversation: their words with the
 * time they were sent and the moment of the film they point at, then our answer, which is a new version
 * to play or a plain statement that the change is recorded and not cut yet. Nothing here is written for
 * the page: every line is a revision the sheet service holds.
 */
export function Thread({ lang, revisions, numberOf, filmOf, onPlay, onSeek }: ThreadProps) {
  const d = COPY[lang].offer.direct;
  const o = COPY[lang].owner;
  const asked = revisions.filter((r) => r.changes.length > 0);
  if (asked.length === 0) return <p className="th-empty">{o.thread.empty}</p>;

  const q = (s: string) => (lang === 'fi' ? `”${s}”` : `“${s}”`);

  return (
    <ol className="thread">
      {asked.map((r) => {
        const film = filmOf(r.rev);
        const n = numberOf(r.rev);
        const onlyNotes = r.changes.every((c) => c.field === 'note');
        return (
          <li key={r.rev}>
            <div className="th-msg th-you">
              <p className="th-who">
                <b>{o.thread.you}</b>
                <time>{clock(r.at)}</time>
              </p>
              {r.changes.map((c, i) => {
                if (c.field === 'note') {
                  const m = /^(\d+):(\d\d)\s+(.*)$/s.exec(c.to || '');
                  return (
                    <p key={i} className="th-text">
                      {m && (
                        <button type="button" className="th-at" onClick={() => onSeek(Number(m[1]) * 60 + Number(m[2]))}>
                          {m[1]}:{m[2]}
                        </button>
                      )}
                      {m ? m[3] : c.to}
                    </p>
                  );
                }
                const label = d.fields[c.field as keyof typeof d.fields] || c.field;
                const value =
                  c.to === null ? d.removed : c.field === 'language' ? d.languages[c.to as Lang] || c.to : q(c.to);
                return (
                  <p key={i} className="th-text">
                    <span className="th-field">{label}</span>
                    {value}
                  </p>
                );
              })}
            </div>
            <div className="th-msg th-us">
              <p className="th-who">
                <b>{STUDIO.name}</b>
              </p>
              {film && r.take.status === 'ready' ? (
                <button type="button" className="th-take" onClick={() => onPlay(r.rev)}>
                  <FrameStill src={film} />
                  <span>
                    <b>{o.thread.ready(d.version(n))}</b>
                    <span>{o.thread.took(String(Math.round(r.take.seconds * 10) / 10).replace('.', lang === 'fi' ? ',' : '.'))}</span>
                    <span className="th-play">{o.thread.play}</span>
                  </span>
                </button>
              ) : (
                <p className="th-text">{takeSays(lang, r.take, onlyNotes)}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
