import { useEffect, useState } from 'react';
import { posterImageUrl, tileVideoUrl } from '../data/live';
import type { Biz } from '../data/portal';
import type { Sheet, SheetRow } from '../data/sheet';
import { loadLines, loadPeople, loadResearch, type Lines, type People, type Research, type Step, type World } from '../data/world';
import { ownerCode } from '../data/demo';
import { dayTime, hm, host, StageMark, usd } from './bits';

interface DetailProps {
  biz: Biz;
  world: World | null;
  row: SheetRow | null;
  sheet: Sheet | null;
  /** The moment shown when the day is being replayed; null means now. */
  replay: number | null;
  onClose: () => void;
  onOpenFile: (slug: string) => void;
  onOpenLetter: (slug: string) => void;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** One logged step as a sentence. */
function sayStep(s: Step): { what: string; more: string } {
  if (s.kind === 'keenable') return s.feature === 'search' ? { what: 'Searched', more: `“${s.query || ''}”` } : { what: 'Read a page', more: host(s.url || '') || s.url || '' };
  if (s.kind === 'review') return { what: 'Kept a customer’s words', more: `“${cut(s.quote || '', 110)}” ${[s.author, s.site].filter(Boolean).join(', ')}` };
  if (s.kind === 'storyboard') return { what: 'Storyboard written', more: cut(String(s.concept || ''), 150) };
  if (s.kind === 'shot') return { what: 'Shot rendered', more: s.shot || '' };
  if (s.kind === 'critique') return { what: `Critic scored it ${typeof s.score === 'number' ? s.score.toFixed(1) : ''}`, more: cut(String(s.note || ''), 150) };
  if (s.kind === 'film') return { what: 'Film finished', more: typeof s.seconds === 'number' ? `${s.seconds} seconds` : '' };
  return { what: s.kind, more: '' };
}

/**
 * One business's file, beside whatever is open: status, links, why it qualified, the message
 * written for its owner, the script and critic rounds, competitors' ads, the log and the evidence.
 * A part shows only when its record is on this machine.
 */
export function Detail({ biz: b, world, row, sheet, replay, onClose, onOpenFile, onOpenLetter }: DetailProps) {
  const [people, setPeople] = useState<People | null>(null);
  const [lines, setLines] = useState<Lines | null>(null);
  const [research, setResearch] = useState<Research | null>(null);
  const [allSteps, setAllSteps] = useState(false);
  const [copied, setCopied] = useState('');
  const copy = (what: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? '' : c)), 1600);
  };

  useEffect(() => {
    let live = true;
    setPeople(null);
    setLines(null);
    setResearch(null);
    setAllSteps(false);
    setCopied('');
    if (world?.files.has(`people-${b.slug}.json`)) loadPeople(b.slug).then((p) => live && setPeople(p));
    if (world?.files.has('lines.json')) loadLines(b.slug).then((l) => live && setLines(l));
    if (world?.files.has('research.json')) loadResearch(b.slug).then((r) => live && setResearch(r));
    return () => {
      live = false;
    };
  }, [b.slug, world]);

  const snap = b.snap;
  // In a replay the log is this business's making-of: only what had happened by then, the latest on top.
  const everyStep = world?.steps[b.slug] || [];
  const steps = replay === null ? everyStep : everyStep.filter((x) => new Date(x.at).getTime() <= replay).reverse();
  const pushing = row ? row.pushing : sheet?.pushing?.text ?? null;
  const confidence = row?.confidence ?? sheet?.confidence ?? null;
  const facts = [...(snap?.evidence || [])].sort((x, y) => (x.fetched_at || '').localeCompare(y.fetched_at || ''));
  const competitors = [...(research?.competitors || [])].sort((x, y) => y.days - x.days).slice(0, 5);
  const longest = Math.max(1, ...competitors.map((c) => c.days));

  return (
    <aside className="po-detail" aria-label={b.name}>
      <header>
        <div>
          <h2>{b.name}</h2>
          <p>{[b.place, b.trade, snap?.founded ? `since ${snap.founded}` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className="po-btn" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="po-detail-body">
        <div className="po-d-top">
          {snap?.has_preview ? (
            <video key={b.slug} src={tileVideoUrl(b.slug)} poster={posterImageUrl(b.slug)} autoPlay loop muted playsInline />
          ) : (
            <div className="po-nofilm" style={{ background: snap?.brand_primary || undefined }}>
              {b.stage === 'film' ? 'Film is on the team’s machine' : 'No film'}
            </div>
          )}
          <dl>
            <div>
              <dt>Stage</dt>
              <dd>
                <StageMark stage={b.stage} />
              </dd>
            </div>
            <div>
              <dt>Found</dt>
              <dd>{dayTime(b.foundAt)}</dd>
            </div>
            {b.lookups !== null && (
              <div>
                <dt>Keenable</dt>
                <dd>
                  {b.lookups} lookups
                  {snap?.keenable ? `, ${usd(snap.keenable.cost_usd)}, ${Math.round(snap.keenable.seconds)} s` : ''}
                </dd>
              </div>
            )}
            {b.ads && (
              <div>
                <dt>Their own ads</dt>
                <dd>
                  {b.ads.running > 0 ? `${b.ads.running} running${b.ads.hasVideo ? ', with video' : ', none with video'}` : 'None running'}{' '}
                  {b.ads.source && (
                    <a href={b.ads.source} target="_blank" rel="noopener">
                      Ad Library
                    </a>
                  )}
                </dd>
              </div>
            )}
            {snap?.paid && (
              <div>
                <dt>Bought</dt>
                <dd>
                  {dayTime(snap.paid.at)}
                  {snap.paid.test ? ', test payment' : ''}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <p className="po-d-actions">
          {snap && (
            <button type="button" className="po-btn" onClick={() => onOpenFile(b.slug)}>
              Full file
            </button>
          )}
          {snap?.has_preview && (
            <button type="button" className="po-btn" onClick={() => onOpenLetter(b.slug)}>
              Owner's page
            </button>
          )}
          {b.url && (
            <a className="po-btn" href={b.url} target="_blank" rel="noopener">
              {host(b.url)}
            </a>
          )}
        </p>
        {snap?.has_preview && (
          <p className="po-d-copy">
            <button type="button" className="po-link" onClick={() => copy('link', `${window.location.origin}/v/${b.slug}`)}>
              {copied === 'link' ? 'Copied' : 'Copy owner link'}
            </button>
            <button type="button" className="po-link" onClick={() => copy('code', ownerCode(b.slug))}>
              {copied === 'code' ? 'Copied' : `Copy code ${ownerCode(b.slug)}`}
            </button>
            <span className="po-quiet">{b.slug}</span>
          </p>
        )}

        {(snap?.signals?.why || []).length > 0 && (
          <>
            <h3>Qualified because</h3>
            <ul className="po-plain">
              {snap!.signals.why.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </>
        )}

        {(pushing || confidence) && (
          <>
            <h3>Current line</h3>
            <p className="po-d-line">
              {pushing ? `“${pushing}”` : <span className="po-quiet">None found on their site.</span>}
              <small>{confidence === 'inferred' ? 'Sheet: inferred from their own line' : 'Sheet: weak'}</small>
            </p>
            {row && row.edits > 0 && (
              <p className="po-d-line">
                Owner changes: {row.edits}
                <small>
                  {row.lastTake?.status === 'ready' ? `Last one re-cut in ${Math.round(row.lastTake.seconds * 10) / 10} s` : row.waiting > 0 ? `${row.waiting} waiting for a re-cut` : 'Recorded'}
                  {row.changedAt ? `, ${dayTime(row.changedAt)}` : ''}
                </small>
              </p>
            )}
          </>
        )}

        {people && (
          <>
            <h3>
              Message <span>{people.message.sent ? 'sent' : 'not sent'}</span>
            </h3>
            <p className="po-d-line">
              To {people.chosen.person}, {people.chosen.role_show || people.chosen.role}, by {people.chosen.label.toLowerCase()}
              <small>{cut(people.chosen.why, 240)}</small>
            </p>
            <blockquote className="po-message">
              {people.message.subject && <b>{people.message.subject}</b>}
              {people.message.text}
            </blockquote>
            <p className="po-d-copy">
              <button type="button" className="po-link" onClick={() => copy('msg', `${people.message.subject ? `${people.message.subject}\n\n` : ''}${people.message.text}`)}>
                {copied === 'msg' ? 'Copied' : 'Copy message'}
              </button>
              <span className="po-quiet">
                {people.people.length} people, {people.channels.length} channels found
              </span>
            </p>
          </>
        )}

        {lines && (lines.chosen || (lines.candidates || []).length > 0) && (
          <>
            <h3>Script</h3>
            {lines.chosen && (
              <p className="po-d-line">
                “{lines.chosen.text}”
                <small>
                  Chosen{lines.chosen.name ? `: ${lines.chosen.name}` : ''}
                  {lines.chosen.why ? `. ${lines.chosen.why}` : ''}
                </small>
              </p>
            )}
            {(lines.candidates || []).length > 0 && (
              <ul className="po-plain">
                {lines.candidates!.map((c) => (
                  <li key={c.key}>
                    <b>{c.name}</b>
                    {c.school ? `, ${c.school}` : ''}: {c.text}
                  </li>
                ))}
              </ul>
            )}
            {(lines.cut || []).length > 0 && (
              <p className="po-d-line">
                Lines cut
                <small>{lines.cut!.slice(0, 4).map((c) => `“${c.text}” (${c.why})`).join('; ')}</small>
              </p>
            )}
            {(lines.reviews || []).length > 0 && (
              <table className="po-table po-mini">
                <thead>
                  <tr>
                    <th>Critics</th>
                    {lines.reviews![0].seats.map((s) => (
                      <th key={s.seat} className="num">
                        {s.by}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lines.reviews!.map((r) => (
                    <tr key={r.round}>
                      <td>
                        Round {r.round}, {hm(r.at)}
                      </td>
                      {r.seats.map((s) => (
                        <td key={s.seat} className="num" title={(s.notes || []).join(' ')}>
                          {s.score}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {research && (competitors.length > 0 || (research.takeaway || []).length > 0) && (
          <>
            <h3>
              Competitors' ads <span>days running</span>
            </h3>
            <div className="po-bars wide">
              {competitors.map((c) => (
                <div className="po-bar" key={c.brand + c.days} title={`${c.brand}: ${c.days} days${c.running ? ', still running' : ''}${c.format ? `, ${c.format}` : ''}`}>
                  <span>{c.brand}</span>
                  <span className="po-track">
                    <i style={{ width: `${(c.days / longest) * 100}%` }} />
                  </span>
                  <b>{c.days}</b>
                </div>
              ))}
            </div>
            {(research.takeaway || []).slice(0, 1).map((t) => (
              <p className="po-d-line" key={t.text}>
                <small>{t.text}</small>
              </p>
            ))}
          </>
        )}

        {(steps.length > 0 || (replay !== null && everyStep.length > 0)) && (
          <>
            <h3>
              Log <span>{replay === null ? `${steps.length} steps` : `${steps.length} of ${everyStep.length} so far`}</span>
            </h3>
            <ul className="po-list tight">
              {(allSteps ? steps : steps.slice(0, 12)).map((s, i) => {
                const say = sayStep(s);
                return (
                  <li key={i}>
                    <time>{hm(s.at)}</time>
                    <span>
                      <b>{say.what}</b>
                      {say.more && <small>{say.more}</small>}
                    </span>
                  </li>
                );
              })}
            </ul>
            {steps.length > 12 && !allSteps && (
              <button type="button" className="po-link" onClick={() => setAllSteps(true)}>
                Show all {steps.length}
              </button>
            )}
          </>
        )}

        {facts.length > 0 && (
          <>
            <h3>
              Evidence <span>{facts.length}</span>
            </h3>
            <ul className="po-list tight">
              {facts.map((e) => (
                <li key={e.id}>
                  <time>{hm(e.fetched_at)}</time>
                  <span>
                    {e.claim}
                    <small>
                      <a href={e.source_url} target="_blank" rel="noopener">
                        {host(e.source_url) || e.source}
                      </a>
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
