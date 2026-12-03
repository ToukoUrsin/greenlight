import { useEffect, useRef, useState, type RefObject } from 'react';
import '../styles/strip.css';

/**
 * Stills taken from a film file in the browser, at the given seconds. A time below zero counts from
 * the end (-0.6 is 0.6 s before the last frame). Resolves to as many pictures as it could take; an
 * empty list means the file could not be read here (another origin, or it did not load), and the
 * caller shows the strip without pictures.
 */
export async function captureFrames(src: string, times: number[], height = 160): Promise<{ at: number; url: string }[]> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = src;
  const once = (name: string, ms: number) =>
    new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), ms);
      video.addEventListener(
        name,
        () => {
          window.clearTimeout(timer);
          resolve(true);
        },
        { once: true }
      );
    });
  const out: { at: number; url: string }[] = [];
  try {
    if (!(await once('loadeddata', 8000)) || !video.videoWidth || !Number.isFinite(video.duration)) return out;
    const canvas = document.createElement('canvas');
    canvas.height = height;
    canvas.width = Math.round((height * video.videoWidth) / video.videoHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) return out;
    for (const t of times) {
      const at = Math.min(Math.max(t < 0 ? video.duration + t : t, 0), Math.max(video.duration - 0.05, 0));
      const landed = once('seeked', 4000);
      video.currentTime = at;
      if (!(await landed)) continue;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      out.push({ at, url: canvas.toDataURL('image/jpeg', 0.72) });
    }
  } catch {
    // A film from another origin cannot be drawn to a canvas. The strip then has no pictures.
  } finally {
    video.removeAttribute('src');
    video.load();
  }
  return out;
}

export const clockOf = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export interface StripWords {
  play: string;
  pause: string;
  /** 'Comment on this moment (0:06)' */
  comment: (at: string) => string;
  /** For a screen reader: 'Go to 0:06' */
  goTo: (at: string) => string;
  /** For a screen reader: 'Your comment at 0:06' */
  pinAt: (at: string) => string;
}

interface FilmStripProps {
  /** The element that holds the playing film. Every video inside it is moved together. */
  host: RefObject<HTMLElement | null>;
  /** The file to take the stills from: the same film that is playing. */
  src: string;
  words: StripWords;
  /** Moments the owner has commented on, in seconds. */
  pins?: number[];
  /** Asked when the owner wants to say something about the moment the film stands on. */
  onComment?: (seconds: number) => void;
  frames?: number;
}

/**
 * The film's own frames in a row under it, with a line where the film is now. Touching a frame takes
 * the film there and holds it still, so the owner can point at a moment and say what they mean. It is
 * the one instrument on the owner's page; everything around it stays sentences.
 */
export function FilmStrip({ host, src, words, pins = [], onComment, frames = 8 }: FilmStripProps) {
  const [stills, setStills] = useState<{ at: number; url: string }[]>([]);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState(0);
  const [held, setHeld] = useState(false);
  const track = useRef<HTMLDivElement | null>(null);

  const videos = () => Array.from(host.current?.querySelectorAll('video') ?? []);
  const commentRef = useRef(onComment);
  commentRef.current = onComment;

  // Where the film is, read from the film itself a few times a second.
  useEffect(() => {
    const read = () => {
      const v = videos()[0];
      if (!v) return;
      setNow(v.currentTime || 0);
      if (Number.isFinite(v.duration) && v.duration > 0) setLength(v.duration);
      setHeld(v.paused);
    };
    read();
    const id = window.setInterval(read, 120);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // The stills, taken once per film, evenly spread: the middle of each of `frames` equal parts.
  useEffect(() => {
    let live = true;
    setStills([]);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.onloadedmetadata = () => {
      const d = probe.duration;
      probe.removeAttribute('src');
      if (!live || !Number.isFinite(d) || d <= 0) return;
      setLength((l) => l || d);
      const times = Array.from({ length: frames }, (_, i) => ((i + 0.5) * d) / frames);
      captureFrames(src, times).then((got) => live && setStills(got));
    };
    probe.src = src;
    return () => {
      live = false;
      probe.removeAttribute('src');
    };
  }, [src, frames]);

  const goTo = (seconds: number, hold: boolean) => {
    for (const v of videos()) {
      try {
        v.currentTime = Math.min(Math.max(seconds, 0), Math.max((v.duration || seconds) - 0.05, 0));
      } catch {
        // not seekable yet
      }
      if (hold) v.pause();
    }
    setNow(seconds);
    if (hold) setHeld(true);
  };

  const toggle = () => {
    const all = videos();
    const paused = all[0]?.paused ?? true;
    for (const v of all) {
      if (paused) v.play().catch(() => {});
      else v.pause();
    }
    setHeld(!paused);
  };

  // The space bar plays and holds the film, as in any player, unless the owner is typing or on a control.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (el?.getAttribute('role') === 'slider') return;
      const here = videos()[0]?.currentTime || 0;
      if (e.key === ' ') {
        if (el && /^(BUTTON|A)$/.test(el.tagName)) return;
        e.preventDefault();
        toggle();
      } else if (e.key === 'ArrowLeft') goTo(here - 1, true);
      else if (e.key === 'ArrowRight') goTo(here + 1, true);
      else if (e.key.toLowerCase() === 'c' && commentRef.current) {
        e.preventDefault();
        goTo(here, true);
        commentRef.current(here);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A touch or a drag anywhere on the row takes the film to that moment and holds it.
  const fromPointer = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || !length) return;
    goTo(((clientX - box.left) / box.width) * length, true);
  };

  const at = clockOf(now);
  const share = (seconds: number) => (length ? `${Math.min(Math.max(seconds / length, 0), 1) * 100}%` : '0%');

  return (
    <div className="strip">
      <div
        className={`strip-track ${stills.length ? '' : 'is-bare'}`}
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={words.goTo(at)}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={at}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          fromPointer(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1 || e.pointerType === 'touch') fromPointer(e.clientX);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') goTo(now - 1, true);
          else if (e.key === 'ArrowRight') goTo(now + 1, true);
          else if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            toggle();
          }
        }}
      >
        {stills.map((s) => (
          <img key={s.at} src={s.url} alt="" draggable={false} />
        ))}
        {pins.map((p, i) => (
          <i key={`${p}-${i}`} className="strip-pin" style={{ left: share(p) }} title={words.pinAt(clockOf(p))} />
        ))}
        <i className="strip-now" style={{ left: share(now) }} />
      </div>
      <p className="strip-row">
        <button type="button" className="link strip-play" onClick={toggle} aria-label={held ? words.play : words.pause}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden>
            {held ? <path d="M8 5.2v13.6L19 12z" /> : <path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" />}
          </svg>
          <span>{held ? words.play : words.pause}</span>
        </button>
        <span className="strip-clock">
          {at}
          {length > 0 && <> / {clockOf(length)}</>}
        </span>
        {onComment && (
          <button
            type="button"
            className="link strip-say"
            onClick={() => {
              goTo(now, true);
              onComment(now);
            }}
          >
            {words.comment(at)}
          </button>
        )}
      </p>
    </div>
  );
}

/** One still from a film: by default its last picture, which is the end card an owner's change lands on. */
export function FrameStill({ src, at = -0.6, alt = '' }: { src: string; at?: number; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    captureFrames(src, [at], 320).then((got) => live && got[0] && setUrl(got[0].url));
    return () => {
      live = false;
    };
  }, [src, at]);
  return <span className="still">{url && <img src={url} alt={alt} />}</span>;
}
