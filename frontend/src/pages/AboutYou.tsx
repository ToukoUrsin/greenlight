import { useState, type FormEvent } from 'react';
import type { Business } from '../types';
import { COPY, type Lang } from '../copy';
import { hostOf } from '../data/facts';
import { sendEdits, type Edit, type EditResult, type Line, type SheetRecord } from '../data/sheet';

interface AboutYouProps {
  business: Business;
  lang: Lang;
  record: SheetRecord | null;
  onEdited: (result: EditResult, ownWords: string) => void;
  /** The service's reason for refusing an edit, in the owner's language. */
  why: (reason: string) => string;
}

type RowKey = 'company' | 'pushing' | 'proposition' | 'proof' | 'offer' | 'closing';

/**
 * What we know about this business, in sentences, each with where it came from, each correctable.
 * It is the owner's sheet shown to its owner: a correction here is kept with the business, so it is
 * the one edit that reaches further than this ad. A line we could not find becomes a question.
 */
export function AboutYou({ business: b, lang, record, onEdited, why }: AboutYouProps) {
  const a = COPY[lang].owner.about;
  const [open, setOpen] = useState<RowKey | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ key: RowKey; line: string } | null>(null);

  const ownHost = hostOf(b.url);

  /** Their own published words, as the snapshot holds them: the headline and what was quoted from their site. */
  const ownWords = [b.headline, ...(b.evidence || []).filter((e) => hostOf(e.source_url) === ownHost).map((e) => e.quote)]
    .filter(Boolean)
    .map((s) => s.toLowerCase());

  /** Where a line came from, as a few plain words. */
  const from = (line: Line | null): string => {
    if (!line) return '';
    if (line.source.by === 'owner') return a.fromYou;
    if (line.source.by === 'studio') {
      // A line that is word for word theirs is theirs, whoever chose it.
      const said = line.text.trim().toLowerCase();
      return said && ownWords.some((w) => w.includes(said)) ? a.fromSite(ownHost) : a.fromUs;
    }
    const places: string[] = [];
    for (const id of line.source.ids) {
      const review = /^r(\d+)$/.exec(id);
      if (review) {
        const r = (b.reviews || [])[Number(review[1]) - 1];
        if (!r) continue;
        // 'Customer' is the hunter's placeholder for a review with no name on it.
        const who = [/^customer$/i.test(r.author || '') ? '' : r.author, r.source].filter(Boolean).join(', ');
        places.push(line.verbatim ? a.fromReview(who) : r.source);
        continue;
      }
      const e = (b.evidence || []).find((row) => row.id === id);
      if (!e) continue;
      const host = hostOf(e.source_url) || e.source;
      places.push(line.verbatim && host === ownHost ? a.fromSite(host) : host);
    }
    const unique = [...new Set(places.filter(Boolean))];
    if (unique.length === 0) return '';
    return line.verbatim ? unique.join('; ') : a.based(unique.join(', '));
  };

  const start = (key: RowKey) => {
    setOpen(key);
    setText('');
    setSaid(null);
  };

  const send = async (e: FormEvent, key: RowKey, label: string) => {
    e.preventDefault();
    const words = text.trim();
    if (!words || busy) return;
    // The three lines an owner may rewrite are rewritten. The rest are kept as their words for us to act on.
    const edit: Edit =
      key === 'proposition' || key === 'offer' || key === 'closing'
        ? { op: 'write', field: key, text: words }
        : { op: 'note', text: a.correction(label, words) };
    setBusy(true);
    const out = await sendEdits(b.slug, { edits: [edit] });
    setBusy(false);
    if (!out) {
      setSaid({ key, line: a.failed });
      return;
    }
    onEdited(out, words);
    setOpen(null);
    setText('');
    if (out.refused.length > 0) setSaid({ key, line: a.refused(why(out.refused[0].why)) });
    else setSaid({ key, line: edit.op === 'write' ? a.saved : a.savedNote });
  };

  // `ask` is the words on the link that opens the line for correcting; null where there is nothing to rewrite.
  const row = (key: RowKey, label: string, body: React.ReactNode, source: string, ask: string | null = a.correct) => (
    <div className="ab-row" key={key}>
      <dt>{label}</dt>
      <dd>
        <div className="ab-text">{body}</div>
        {source && <p className="ab-from">{source}</p>}
        {open === key ? (
          <form onSubmit={(e) => send(e, key, label)}>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={a.placeholder}
              aria-label={`${ask ?? a.correct}: ${label}`}
              maxLength={200}
              autoFocus
            />
            <span className="ab-actions">
              <button type="submit" className="link" disabled={busy || !text.trim()}>
                {busy ? a.saving : a.save}
              </button>
              <button type="button" className="link" onClick={() => setOpen(null)}>
                {a.cancel}
              </button>
            </span>
          </form>
        ) : (
          record &&
          ask && (
            <button type="button" className="link ab-fix" onClick={() => start(key)}>
              {ask}
            </button>
          )
        )}
        {said?.key === key && (
          <p className="ab-said" role="status">
            {said.line}
          </p>
        )}
      </dd>
    </div>
  );

  const sheet = record?.sheet ?? null;
  const company = [b.name, b.address, ownHost, b.founded ? a.since(b.founded) : ''].filter(Boolean);
  const quote = (s: string) => (lang === 'fi' ? `”${s}”` : `“${s}”`);

  return (
    <div className="about">
      <p className="aside">{a.intro}</p>
      {!record && <p className="aside">{a.offline}</p>}
      <dl>
        {row(
          'company',
          a.company,
          company.map((line) => <span key={line}>{line}</span>),
          ''
        )}
        {sheet &&
          (sheet.pushing
            ? row('pushing', a.pushing, quote(sheet.pushing.text), from(sheet.pushing))
            : row('pushing', a.pushing, <span className="ab-ask">{a.noPushing}</span>, '', a.tell))}
        {/* What their customers say: true of the business whatever the film shows. The sheet's own
            lines for the film (message, quote, last line) are not listed here as facts about the ad:
            the first sheets were inferred after the films were made and do not yet describe them. */}
        {(b.reviews || []).length > 0 &&
          row(
            'proof',
            a.reviews,
            (b.reviews || []).slice(0, 4).map((r, i) => (
              <span className="ab-quote" key={r.quote + i}>
                {quote(r.quote)}
                <small>{[/^(customer|asiakas)$/i.test(r.author || '') ? '' : r.author, r.source].filter(Boolean).join(', ')}</small>
              </span>
            )),
            ''
          )}
      </dl>
    </div>
  );
}
