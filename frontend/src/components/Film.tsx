import { useEffect, useRef } from 'react';
import { posterImageUrl, previewVideoUrl, widePreviewUrl } from '../data/live';

interface FilmProps {
  slug: string;
  wide?: boolean;
  muted: boolean;
  onToggleSound?: () => void;
  showTapHint?: boolean;
  cleanSrc?: string;
  paid?: boolean;
  wiping?: boolean;
  onPaper?: boolean;
  className?: string;
}

export function Film({
  slug,
  wide = false,
  muted,
  onToggleSound,
  showTapHint = false,
  cleanSrc,
  paid = false,
  wiping = false,
  onPaper = false,
  className = '',
}: FilmProps) {
  const wmRef = useRef<HTMLVideoElement | null>(null);
  const cleanRef = useRef<HTMLVideoElement | null>(null);

  const previewSrc = wide ? widePreviewUrl(slug) : previewVideoUrl(slug);
  const resolvedClean = cleanSrc || previewSrc;
  // The clean film sits underneath from the moment its address is known, already loaded and on
  // the same frame, so the wipe reveals a playing film and not an empty frame.
  const showPreview = !paid || wiping;
  const showClean = Boolean(cleanSrc) || wiping || paid;

  // One soundtrack at a time: the preview carries it while it is on top.
  useEffect(() => {
    if (wmRef.current) wmRef.current.muted = muted;
    if (cleanRef.current) cleanRef.current.muted = muted || showPreview;
  }, [muted, showPreview, showClean]);

  // Keeping the clean layer on the preview's frame.
  // A seek takes a moment and the preview keeps playing through it, so a plain
  // "clean.currentTime = preview.currentTime" lands a few frames late (measured: 85 ms).
  // Each seek therefore aims ahead by what the last one cost, and the result is checked
  // when it lands. The two files have the same length and frame count, so once they
  // agree they stay agreed and nothing needs to seek while the wipe is on screen.
  const seekCost = useRef(0.08);
  const seekStarted = useRef(0);
  const corrections = useRef(0);

  const syncClean = (tolerance = 0.04) => {
    const wm = wmRef.current;
    const clean = cleanRef.current;
    if (!wm || !clean || clean.seeking || clean.readyState < 1 || wm.readyState < 2) return;
    clean.play().catch(() => {});
    if (Math.abs(wm.currentTime - clean.currentTime) <= tolerance || corrections.current >= 3) return;
    corrections.current += 1;
    seekStarted.current = performance.now();
    const target = wm.currentTime + seekCost.current;
    try {
      clean.currentTime = clean.duration ? target % clean.duration : target;
    } catch {
      // not seekable yet; the next check tries again
    }
  };

  const onCleanSeeked = () => {
    if (!seekStarted.current) return;
    seekCost.current = Math.min(0.4, Math.max(0, (performance.now() - seekStarted.current) / 1000));
    seekStarted.current = 0;
    window.setTimeout(() => syncClean(), 60);
  };

  // While the preview is on top and the clean film waits underneath, hold them together.
  useEffect(() => {
    if (!showPreview || !showClean || wiping) return;
    const check = () => {
      corrections.current = 0;
      syncClean();
    };
    check();
    const id = window.setInterval(check, 700);
    return () => window.clearInterval(id);
  }, [showPreview, showClean, wiping, slug, wide, resolvedClean]);

  // As the wipe starts they already agree. Seek only if something is badly off:
  // a late frame is better than a visible freeze under the hairline.
  useEffect(() => {
    if (!wiping) return;
    corrections.current = 0;
    syncClean(0.15);
  }, [wiping]);

  const handleClick = () => {
    if (!onToggleSound) return;
    onToggleSound();
    if (wmRef.current) wmRef.current.play().catch(() => {});
    if (cleanRef.current) cleanRef.current.play().catch(() => {});
  };

  return (
    <div
      onClick={handleClick}
      className={`film-frame ${wide ? 'wide' : ''} ${onPaper ? 'on-paper' : ''} ${
        onToggleSound ? 'cursor-pointer' : ''
      } ${className}`}
    >
      {/* Underlying clean master (visible behind wipe or once paid) */}
      {showClean && (
        <video
          ref={cleanRef}
          key={`${slug}-clean-${wide ? 'w' : 'v'}`}
          src={resolvedClean}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          onLoadedData={() => syncClean()}
          onSeeked={onCleanSeeked}
          style={{ zIndex: 1 }}
        />
      )}

      {/* Top watermarked preview layer (clips away left-to-right during wipe) */}
      {showPreview && (
        <video
          ref={wmRef}
          key={`${slug}-wm-${wide ? 'w' : 'v'}`}
          src={previewSrc}
          poster={posterImageUrl(slug)}
          autoPlay
          loop
          muted={muted || (paid && !wiping)}
          playsInline
          className={wiping ? 'wm-video-clearing' : ''}
          style={{ zIndex: 2 }}
        />
      )}

      {/* Quiet mobile tap-for-sound hint */}
      {showTapHint && muted && (
        <span
          className="t-data pointer-events-none"
          style={{
            position: 'absolute',
            left: 16,
            bottom: 16,
            zIndex: 5,
            color: 'var(--paper)',
            textShadow: '0 1px 8px rgba(0,0,0,0.85)',
          }}
        >
          Tap for sound
        </span>
      )}
    </div>
  );
}
