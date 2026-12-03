import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Business, UnlockInfo } from '../types';
import { fetchUnlock } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { clock, dayClock, filmSeconds, foundAt, methodOf, placeOf, tradeOf } from '../data/facts';
import { LIST_PRICE_EUR, STUDIO } from '../copy';
import { Film } from '../components/Film';
import { briefOfSheet, getSheet, takeUrl, type Change, type SheetRecord } from '../data/sheet';
import '../styles/trail.css';

interface TrailProps {
  business: Business;
  onHome: () => void;
  onOpenLetter: (slug: string) => void;
}

/** public/data/briefs.json, keyed by slug. A missing file or slug means the section is not shown. */
interface Brief {
  confidence: 'inferred' | 'weak';
  pushing_now?: { what: string; evidence_ids?: string[] };
  proposition?: string;
  proof?: { text: string; evidence_id?: string }[];
  opening_fi?: string;
  opening_en?: string;
}

/** What the letter page stores in localStorage under gl.direct.<slug> when the owner asks for changes. */
interface DirectRecord {
  at?: string;
  language?: string;
  quoteIndex?: number | null;
  endCard?: string;
  note?: string;
}

const HELSINKI = 'Europe/Helsinki';

function valid(iso?: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** '12:19:18', Helsinki time. Used where several lines share a minute. */
function clockSeconds(iso?: string | null): string {
  const d = valid(iso);
  if (!d) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: HELSINKI });
}

/** '3 December 2026', Helsinki time. */
function dayLong(iso?: string | null): string {
  const d = valid(iso);
  if (!d) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: HELSINKI });
}

/** 'kaffaroastery.fi/pages/tarina': the host and path, as a reader would say it. */
function shortUrl(url: string): string {
  const s = (url || '')
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/[?#].*$/, '')
    .replace(/\/$/, '');
  return s.length > 52 ? `${s.slice(0, 50)}…` : s;
}

/** ['fetch-schema', 'time-machine', 'search'] -> 'fetch with a schema, the time machine and search'. */
function methodsInWords(features: string[] | undefined): string {
  const words: Record<string, string> = {
    'fetch-schema': 'fetch with a schema',
    'time-machine': 'the time machine',
    search: 'search',
    fetch: 'fetch',
    select: 'select',
    monitor: 'a monitor',
  };
  const list = Array.from(new Set((features || []).map((f) => words[f] || f.replace(/-/g, ' '))));
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

async function loadBrief(slug: string): Promise<Brief | null> {
  try {
    const res = await fetch('/data/briefs.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const all: unknown = await res.json();
    const one = all && typeof all === 'object' ? (all as Record<string, Brief>)[slug] : null;
    return one && typeof one === 'object' ? one : null;
  } catch {
    // No file yet: the dev server answers with index.html, which is not JSON.
    return null;
  }
}

function readDirect(slug: string): DirectRecord | null {
  try {
    const raw = window.localStorage.getItem(`gl.direct.${slug}`);
    if (!raw) return null;
    const rec: unknown = JSON.parse(raw);
    return rec && typeof rec === 'object' ? (rec as DirectRecord) : null;
  } catch {
    return null;
  }
}

/**
 * The paper trail: how one ad came to be, as a dated list taken straight from the
 * record. This is where Keenable (what was read) and CREEM (what was paid) show,
 * as the record they actually produce. In English, for judges.
 *
 * Every line comes from snapshot.json, briefs.json, the payment record, or (for the
 * owner's change request) this browser's own storage. Nothing is filled in.
 */
export function Trail({ business: b, onHome, onOpenLetter }: TrailProps) {
  const [muted, setMuted] = useState(true);
  const [unlock, setUnlock] = useState<UnlockInfo | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [direct, setDirect] = useState<DirectRecord | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // The sheet service, when it answers: the sheet stands in for briefs.json and its
  // revisions stand in for the change request kept in this browser.
  const [record, setRecord] = useState<SheetRecord | null>(null);
  // A take from the revisions, playing in the film's place until we go back to the first cut.
  const [playing, setPlaying] = useState<{ rev: number; url: string } | null>(null);

  useEffect(() => {
    let live = true;
    setUnlock(null);
    setBrief(null);
    setRecord(null);
    setPlaying(null);
    const loadSheet = () => getSheet(b.slug).then((r) => live && r && setRecord(r));
    loadSheet();
    window.addEventListener('focus', loadSheet);
    setMuted(true);
    setFlash(null);
    setDirect(readDirect(b.slug));
    fetchUnlock(b.slug).then((u) => live && setUnlock(u));
    loadBrief(b.slug).then((x) => live && setBrief(x));
    const onStorage = () => setDirect(readDirect(b.slug));
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onStorage);
    return () => {
      live = false;
      window.removeEventListener('focus', loadSheet);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onStorage);
    };
  }, [b.slug]);

  // A link like /studio/<slug>#take-2 opens the file with that take playing.
  useEffect(() => {
    const wanted = /^#take-(\d+)$/.exec(window.location.hash)?.[1];
    if (!wanted || !record) return;
    const hit = record.takes.find((t) => String(t.rev) === wanted && t.take?.status === 'ready');
    if (hit && hit.take.status === 'ready') setPlaying({ rev: hit.rev, url: takeUrl(hit.take.url) });
  }, [record]);

  const reads = [...(b.evidence || [])].sort((x, y) => (x.fetched_at || '').localeCompare(y.fetched_at || ''));
  const readIds = new Set(reads.map((e) => e.id));
  const found = foundAt(b);
  const seconds = filmSeconds(b);
  const k = b.keenable;
  const reasons = (b.signals?.why || []).filter((w) => !/^fresh trigger:/i.test(w));
  const quotes = (b.reviews || []).slice(0, 3);
  const paidAt = unlock?.paid_at || b.paid?.at || null;
  const licenceKey = unlock?.license_key || b.paid?.license_key;
  const orderId = unlock?.order_id || b.paid?.order_id;
  const isTest = unlock?.test ?? b.paid?.test ?? false;

  // A line that shares its minute with a neighbour shows seconds; one that repeats the
  // exact second of the line above shows no time at all.
  const minuteCount = new Map<string, number>();
  for (const e of reads) {
    const m = clock(e.fetched_at);
    minuteCount.set(m, (minuteCount.get(m) || 0) + 1);
  }
  const readTimes: string[] = [];
  let lastStamp = '';
  for (const e of reads) {
    const stamp = (minuteCount.get(clock(e.fetched_at)) || 0) > 1 ? clockSeconds(e.fetched_at) : clock(e.fetched_at);
    readTimes.push(stamp === lastStamp ? '' : stamp);
    lastStamp = stamp;
  }

  const goToRead = (id: string) => (ev: React.MouseEvent) => {
    ev.preventDefault();
    const node = document.getElementById(`ev-${id}`);
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash(id);
    window.setTimeout(() => setFlash((cur) => (cur === id ? null : cur)), 2400);
  };

  /** An evidence id as a link to the line it names. An id the record does not hold stays plain text. */
  const Ref = ({ id }: { id: string }) =>
    readIds.has(id) ? (
      <a className="tr-ref" href={`#ev-${id}`} onClick={goToRead(id)}>
        {id}
      </a>
    ) : (
      <span className="tr-ref">{id}</span>
    );

  const lookups: string[] = [];
  if (k?.calls) lookups.push(`${k.calls} lookups`);
  else if (reads.length) lookups.push(`${reads.length} lookups on record`);
  if (k?.seconds) lookups.push(`over ${Math.round(k.seconds)} seconds`);
  if (k?.cost_usd) lookups.push(`costing USD ${k.cost_usd.toFixed(2)}`);
  const methods = methodsInWords(k?.features);
  const lookupSentence = lookups.length ? `${lookups.join(', ')}${methods ? `, using ${methods}` : ''}.` : '';

  // The list in the order it happened. The date is printed once, and again only if it changes.
  const rows: { key: string; at: string | null; node: ReactNode }[] = [];

  rows.push({
    key: 'found',
    at: found,
    node: (
      <Row time={clock(found)}>
        <h2 className="tr-what">Found</h2>
        {b.signals?.trigger_en && <p>{b.signals.trigger_en}.</p>}
        {reasons.length > 0 && (
          <ul>
            {reasons.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {b.own_ads?.source_url && (
          <p className="tr-src">
            <a href={b.own_ads.source_url} target="_blank" rel="noopener">
              Meta Ad Library: {b.own_ads.running} {b.own_ads.running === 1 ? 'ad' : 'ads'} running
            </a>
          </p>
        )}
      </Row>
    ),
  });

  if (reads.length > 0) {
    rows.push({
      key: 'read',
      at: reads[0].fetched_at,
      node: (
        <Row time={clock(reads[0].fetched_at)}>
          <h2 className="tr-what">Read with Keenable</h2>
          {lookupSentence && <p>{lookupSentence.charAt(0).toUpperCase() + lookupSentence.slice(1)}</p>}
        </Row>
      ),
    });
    reads.forEach((e, i) => {
      rows.push({
        key: `ev-${e.id}`,
        at: e.fetched_at,
        node: (
          <Row time={readTimes[i]} sub id={`ev-${e.id}`} flash={flash === e.id}>
            <p className="tr-fact">{e.claim}</p>
            <p className="tr-src">
              <a href={e.source_url || b.url} target="_blank" rel="noopener">
                {shortUrl(e.source_url || b.url) || e.source}
              </a>
              , by {methodOf(e.via)} <span className="tr-id">{e.id}</span>
            </p>
          </Row>
        ),
      });
    });
  }

  if (quotes.length > 0) {
    rows.push({
      key: 'quotes',
      at: null,
      node: (
        <Row time="">
          <h2 className="tr-what">Noted what customers say</h2>
          <p>
            {b.reviews.length} public {b.reviews.length === 1 ? 'review' : 'reviews'} the ad can quote
            {b.reviews.length > quotes.length ? `. The first ${quotes.length}:` : ':'}
          </p>
          {quotes.map((q) => (
            <blockquote className="tr-quote" key={q.author + q.quote.slice(0, 24)}>
              “{q.quote}”
              <cite>
                {q.author}
                {q.source_url && (
                  <>
                    ,{' '}
                    <a href={q.source_url} target="_blank" rel="noopener">
                      {shortUrl(q.source_url) || q.source}
                    </a>
                  </>
                )}
              </cite>
            </blockquote>
          ))}
        </Row>
      ),
    });
  }

  const sheet = record?.sheet ?? null;
  const shownBrief: Brief | null = sheet ? briefOfSheet(sheet) : brief;
  // The sheet's opening line: the first sentence of the message and of the owner's page. Only a sheet
  // that rests on the owner's own current line has one.
  const sure = shownBrief?.confidence === 'inferred';
  const opening = !shownBrief || !sure
    ? ''
    : (b.language === 'fi' ? shownBrief.opening_fi || shownBrief.opening_en : shownBrief.opening_en || shownBrief.opening_fi) || '';
  const gloss = sure && b.language === 'fi' && shownBrief?.opening_fi && shownBrief?.opening_en ? shownBrief.opening_en : '';
  const quoted = (text: string) => (/[“”]/.test(text) ? text : `“${text}”`);
  if (shownBrief) {
    const brief = shownBrief;
    rows.push({
      key: 'brief',
      at: null,
      node: (
        <Row time="">
          <h2 className="tr-what">The brief</h2>
          <p>
            {brief.confidence === 'weak'
              ? 'Weak: the record supports this only thinly, and the owner has not confirmed it.'
              : 'Inferred from what was read. The owner has not confirmed it.'}
          </p>
          <dl className="tr-brief">
            {brief.pushing_now?.what && (
              <>
                <dt>What the owner is pushing now</dt>
                <dd>
                  {brief.pushing_now.what}{' '}
                  {(brief.pushing_now.evidence_ids || []).map((id) => (
                    <Ref key={id} id={id} />
                  ))}
                </dd>
              </>
            )}
            {brief.proposition && (
              <>
                <dt>The one proposition</dt>
                <dd>{brief.proposition}</dd>
              </>
            )}
            {brief.proof && brief.proof.length > 0 && (
              <>
                <dt>The proof</dt>
                <dd>
                  <ul>
                    {brief.proof.map((p) => (
                      <li key={p.text}>
                        {p.text} {p.evidence_id && <Ref id={p.evidence_id} />}
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
            {sheet?.offer && (
              <>
                <dt>The offer{sheet.offer.valid_until ? `, valid until ${sheet.offer.valid_until}` : ''}</dt>
                <dd>{sheet.offer.text}</dd>
              </>
            )}
            {sheet && (
              <>
                <dt>The last line on the end card</dt>
                <dd>
                  {sheet.closing.text}
                  {sheet.closing.source.by === 'owner' && <span className="tr-gloss"> Written by the owner.</span>}
                </dd>
              </>
            )}
          </dl>
        </Row>
      ),
    });
  }

  const filmAt = b.status?.updated_at || null;
  // The record can put the film after the payment: a test payment made while a newer cut was still rendering.
  const filmAfterPayment = Boolean(b.paid && filmAt && paidAt && filmAt > paidAt);
  if (b.has_preview) {
    rows.push({
      key: 'film',
      at: filmAt,
      node: (
        <Row time={clock(filmAt)}>
          <h2 className="tr-what">Film finished{seconds ? `, ${seconds} seconds` : ''}</h2>
          {b.storyboard?.concept && <p>{b.storyboard.concept}</p>}
          {filmAfterPayment && <p>The film's record was last updated after the payment above.</p>}
        </Row>
      ),
    });
  }

  rows.push({
    key: 'message',
    at: null,
    node: (
      <Row time="">
        <h2 className="tr-what">
          The message we would send <span className="tag">not sent</span>
        </h2>
        {opening ? (
          <>
            <p>Its first sentence is the sheet's opening line, the same one that opens the owner's page:</p>
            <blockquote className="tr-quote">
              {quoted(opening)}
              {gloss && <cite>In English: {quoted(gloss)}</cite>}
            </blockquote>
          </>
        ) : (
          <p>
            {shownBrief
              ? 'The sheet holds no current line of the owner\'s own, so the message has no first sentence from it yet.'
              : 'There is no sheet for this business yet, so the message has no first sentence from one.'}
          </p>
        )}
        <p>
          The full message is written on the team's machine and is not in this data. Nothing has been sent to {b.name}:
          not this message, and no other.
        </p>
      </Row>
    ),
  });

  rows.push({
    key: 'offered',
    at: null,
    node: (
      <Row time="">
        <h2 className="tr-what">Offered to the owner</h2>
        <p>
          A private page with the film, a price of EUR {LIST_PRICE_EUR} and one button.{' '}
          <button type="button" className="link" onClick={() => onOpenLetter(b.slug)}>
            Open it
          </button>
        </p>
      </Row>
    ),
  });

  // The service lists the first cut as revision 1 with no changes; the owner's requests are the rest.
  const revisions = (record?.takes ?? []).filter((r) => r.changes.length > 0);
  if (record && revisions.length > 0) {
    const fields: Record<string, string> = {
      language: 'Language',
      pushing: 'What they are pushing',
      proposition: 'The proposition',
      proof: 'The proof',
      offer: 'The offer',
      closing: 'The last line',
      note: 'Their note',
    };
    const languages: Record<string, string> = { fi: 'Finnish', en: 'English', sv: 'Swedish' };
    const word = (c: Change, v: string | null) =>
      v === null ? 'removed' : c.field === 'language' ? languages[v] || v : `“${v}”`;
    const say = (c: Change) =>
      c.field === 'note' || c.from === null
        ? `${fields[c.field] || c.field}: ${word(c, c.to)}`
        : `${fields[c.field] || c.field}: ${word(c, c.from)} became ${word(c, c.to)}`;
    rows.push({
      key: 'direct',
      at: revisions[0].at || null,
      node: (
        <Row time={clock(revisions[0].at)}>
          <h2 className="tr-what">The owner changed the sheet</h2>
          <p>
            {revisions.length === 1 ? 'One request' : `${revisions.length} requests`} from the owner's page, each checked
            against the record before it was kept. The sheet is now at revision {record.sheet.rev}.
          </p>
          {revisions.map((r, i) => (
            <div className="tr-rev" key={`${r.rev}-${r.at}-${i}`}>
              <p className="tr-fact">
                <span className="tr-id">{clockSeconds(r.at)}</span> Revision {r.rev}
              </p>
              <ul>
                {r.changes.map((c, j) => (
                  <li key={c.field + j}>{say(c)}</li>
                ))}
                {r.changes.length === 0 && <li>Nothing changed.</li>}
              </ul>
              <p className="tr-src">
                {r.take?.status === 'ready' ? (
                  <>
                    The film was re-cut in {Math.round(r.take.seconds * 10) / 10} seconds
                    {r.recut === 'tail' ? ', the end card only' : r.recut === 'full' ? ', the whole film' : ''}.{' '}
                    {(() => {
                      const url = takeUrl(r.take.url);
                      const on = playing?.url === url;
                      return (
                        <a
                          className="link"
                          href={`#take-${r.rev}`}
                          onClick={(ev) => {
                            ev.preventDefault();
                            setPlaying(on ? null : { rev: r.rev, url });
                            window.history.replaceState({}, '', on ? window.location.pathname : `#take-${r.rev}`);
                            if (!on) window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          {on ? 'Playing now. Back to the first cut' : 'Play this take'}
                        </a>
                      );
                    })()}
                  </>
                ) : r.take?.status === 'failed' ? (
                  <>Kept on the sheet. The re-cut failed: {r.take.why}</>
                ) : (
                  <>
                    Kept on the sheet. The film has not been re-cut.
                    {r.take?.why ? ` The service's reason: ${r.take.why}` : ''}
                  </>
                )}
              </p>
            </div>
          ))}
        </Row>
      ),
    });
  } else if (!record && direct) {
    const asked = typeof direct.quoteIndex === 'number' ? b.reviews?.[direct.quoteIndex] : undefined;
    const language = direct.language === 'fi' ? 'Finnish' : direct.language === 'en' ? 'English' : direct.language;
    rows.push({
      key: 'direct',
      at: direct.at || null,
      node: (
        <Row time={clock(direct.at)}>
          <h2 className="tr-what">The owner asked for changes</h2>
          <ul>
            {language && <li>Language: {language}</li>}
            {asked && (
              <li>
                Close on this review: “{asked.quote}”{asked.author ? ` (${asked.author})` : ''}
              </li>
            )}
            {direct.endCard && <li>End card: “{direct.endCard}”</li>}
            {direct.note && <li>Their note: “{direct.note}”</li>}
          </ul>
          <p>Recorded in this browser. The film has not been re-cut yet.</p>
        </Row>
      ),
    });
  }

  rows.push({
    key: 'payment',
    at: b.paid ? paidAt : null,
    node: b.paid ? (
      <Row time={clock(paidAt)}>
        <h2 className="tr-what">Paid through CREEM{isTest ? ', as a test payment' : ''}</h2>
        <p>
          CREEM took the payment and told the page, which swapped the preview for the clean film and issued the
          licence.
        </p>
        <table className="tr-receipt">
          <caption>Receipt{isTest ? ' for a test payment' : ''}</caption>
          <tbody>
            <tr>
              <th scope="row">Ad film for {b.name}: the clean file and full rights, at list price</th>
              <td>EUR {LIST_PRICE_EUR}</td>
            </tr>
            {paidAt && (
              <tr>
                <th scope="row">Paid</th>
                <td>{dayClock(paidAt, 'en')}</td>
              </tr>
            )}
            {orderId && (
              <tr>
                <th scope="row">Order</th>
                <td className="tr-key">{orderId}</td>
              </tr>
            )}
            <tr>
              <th scope="row">Licence key</th>
              <td className={licenceKey ? 'tr-key' : undefined}>{licenceKey || 'none on the payment record'}</td>
            </tr>
          </tbody>
        </table>
        <p className="tr-src">
          The key{orderId ? ', the order' : ''} and the time are from the payment record. The record holds no amount,
          so the amount is the list price.
        </p>
      </Row>
    ) : (
      <Row time="">
        <h2 className="tr-what">Not bought</h2>
        <p>Nobody has been charged and the ad has not been published anywhere.</p>
      </Row>
    ),
  });

  const late = (key: string, at: string | null | undefined) =>
    Boolean(b.paid && paidAt && at && at > paidAt) && rows.some((r) => r.key === key);
  const afterPayment = [
    ...(late('film', filmAt) ? ['film'] : []),
    ...(late('direct', record ? revisions[0]?.at : direct?.at) ? ['direct'] : []),
  ].sort((x, y) => (rows.find((r) => r.key === x)?.at || '').localeCompare(rows.find((r) => r.key === y)?.at || ''));
  const ordered = [
    ...rows.filter((r) => !afterPayment.includes(r.key)),
    ...afterPayment.map((key) => rows.find((r) => r.key === key)!),
  ];

  let printedDay = '';
  const list: ReactNode[] = [];
  for (const row of ordered) {
    const day = dayLong(row.at);
    if (day && day !== printedDay) {
      list.push(
        <div className="tr-day" key={`day-${day}`}>
          {day}
          {!printedDay && <span>Helsinki time</span>}
        </div>
      );
      printedDay = day;
    }
    list.push(<div key={row.key}>{row.node}</div>);
  }

  return (
    <div className="page trail" lang="en">
      <header className="top">
        <button type="button" className="mark" onClick={onHome}>
          <i />
          {STUDIO.name}
        </button>
        <span className="top-r">
          <button type="button" className="link" onClick={onHome}>
            The studio list
          </button>
          <button type="button" className="link" onClick={() => onOpenLetter(b.slug)}>
            Open the owner's page
          </button>
        </span>
      </header>

      <main className="trail-main">
        <section className="trail-film">
          {playing ? (
            <>
              <div className="film-wrap">
                <div className="film-frame on-paper">
                  <video key={playing.url} src={playing.url} autoPlay loop playsInline controls />
                </div>
              </div>
              <p className="tr-playing">
                The take from revision {playing.rev}.{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setPlaying(null);
                    window.history.replaceState({}, '', window.location.pathname);
                  }}
                >
                  Back to the first cut
                </button>
              </p>
            </>
          ) : (
            <div className="film-wrap">
              <Film
                slug={b.slug}
                muted={muted}
                onToggleSound={() => setMuted((m) => !m)}
                cleanSrc={unlock?.stream || localMediaUrl(b.slug, 'final.mp4') || undefined}
                paid={Boolean(b.paid)}
                onPaper
              />
              {muted && <span className="film-hint">Tap for sound</span>}
            </div>
          )}
        </section>

        <section>
          <h1>How the ad for {b.name} came to be</h1>
          <p className="lede">
            {[placeOf(b), tradeOf(b, 'en')].filter(Boolean).join(', ')}. Nobody at {b.name} asked for it. A case note:
            every line is from the record and links to its source.
          </p>

          <div className="tr-list">{list}</div>
        </section>
      </main>
    </div>
  );
}

function Row({
  time,
  sub = false,
  id,
  flash = false,
  children,
}: {
  time: string;
  sub?: boolean;
  id?: string;
  flash?: boolean;
  children: ReactNode;
}) {
  return (
    <div id={id} className={`tr-row${sub ? ' tr-sub' : ''}${flash ? ' is-flash' : ''}`}>
      <time className="tr-time">{time}</time>
      <div className="tr-body">{children}</div>
    </div>
  );
}
