import { useEffect, useState, type FormEvent } from 'react';
import type { Business } from '../types';
import { COPY, STUDIO, type Lang } from '../copy';
import { DEMO_OWNERS, ownerCode, slugOfCode } from '../data/demo';
import '../styles/owner.css';

interface SignInProps {
  businesses: Business[];
  lang: Lang;
  onLang: (lang: Lang) => void;
  onOpen: (slug: string) => void;
  onHome: () => void;
}

/**
 * The door for an owner who comes back without the link: the code from our message opens their page.
 * No account and no password. When this build is shown, the code arrives filled in for a demo owner
 * and the page says so.
 */
export function SignIn({ businesses, lang, onLang, onOpen, onHome }: SignInProps) {
  const t = COPY[lang].signin;
  const demo = DEMO_OWNERS.map((slug) => businesses.find((b) => b.slug === slug)).filter(
    (b): b is Business => !!b && b.has_preview
  );
  const [code, setCode] = useState(() => (demo[0] ? ownerCode(demo[0].slug) : ''));
  const [bad, setBad] = useState(false);

  useEffect(() => {
    document.title = `${t.title} · ${STUDIO.name}`;
  }, [t.title]);

  const filmed = businesses.filter((b) => b.has_preview && !b.standin).map((b) => b.slug);
  const filledFor = demo.find((b) => ownerCode(b.slug) === code.replace(/\s+/g, '').toUpperCase());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const slug = slugOfCode(code, filmed);
    if (!slug) return setBad(true);
    onOpen(slug);
  };

  return (
    <div className="page signin" lang={lang}>
      <header className="top">
        <button type="button" className="mark" onClick={onHome}>
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </button>
        <span className="top-r">
          <button type="button" className="link" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
            {COPY[lang].switchTo}
          </button>
        </span>
      </header>

      <main className="si-main">
        <h1>{t.title}</h1>
        <p className="si-line">{t.line}</p>

        <form onSubmit={submit} noValidate>
          <label>
            <span>{t.code}</span>
            <input
              type="text"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setBad(false);
              }}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={bad || undefined}
            />
            {bad && <em role="alert">{t.bad}</em>}
          </label>
          <button type="submit" className="ink-btn">
            {t.open}
          </button>
        </form>

        {demo.length > 0 && (
          <div className="si-demo">
            <p>
              <span className="tag">{t.demo}</span> {filledFor ? t.demoLine(filledFor.name) : t.demoNone}
            </p>
            <p className="si-pick">
              {t.demoPick}{' '}
              {demo.map((b) => (
                <button
                  type="button"
                  key={b.slug}
                  className={`opt ${filledFor?.slug === b.slug ? 'on' : ''}`}
                  aria-pressed={filledFor?.slug === b.slug}
                  onClick={() => {
                    setCode(ownerCode(b.slug));
                    setBad(false);
                  }}
                >
                  {b.name}, {b.paid ? t.bought : t.notBought}
                </button>
              ))}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

/** A private link that leads nowhere: say so plainly, in a letter's voice, with the way home. */
export function NoSuchPage({ lang, onHome, onSignIn }: { lang: Lang; onHome: () => void; onSignIn: () => void }) {
  const t = COPY[lang].signin;
  useEffect(() => {
    document.title = `${t.missingTitle} · ${STUDIO.name}`;
  }, [t.missingTitle]);
  return (
    <div className="page signin" lang={lang}>
      <header className="top">
        <button type="button" className="mark" onClick={onHome}>
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </button>
      </header>
      <main className="si-main">
        <h1>{t.missingTitle}</h1>
        <p className="si-line">{t.missingLine}</p>
        <p className="si-ways">
          <button type="button" className="link" onClick={onSignIn}>
            {t.missingCode}
          </button>
          <button type="button" className="link" onClick={onHome}>
            {t.home}
          </button>
        </p>
      </main>
    </div>
  );
}
