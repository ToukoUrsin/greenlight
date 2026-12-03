import React from 'react';
import { AbsoluteFill } from 'remotion';
import { ensureFonts } from './fonts';

// Transparent 720x1280 overlay: a repeating diagonal label plus a corner mark. Clearly a preview on any picture (white fill with a dark hairline), still watchable, impossible to crop out.
export const Watermark: React.FC<{ label: string }> = ({ label }) => {
  ensureFonts(['Archivo', 'JetBrains Mono']);
  const rows = Array.from({ length: 15 }, (_, i) => i);
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: -700, top: -500, width: 2200, height: 2400, rotate: '-32deg', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        {rows.map((r) => (
          <div key={r} style={{ whiteSpace: 'nowrap', fontFamily: 'Archivo', fontWeight: 700, fontSize: 34, letterSpacing: '0.2em', color: 'rgba(255,255,255,0.24)', WebkitTextStroke: '1px rgba(0,0,0,0.26)', marginLeft: (r % 2) * 240 }}>
            {Array.from({ length: 7 }, () => label).join('      ')}
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', left: 24, top: 24, padding: '14px 22px 15px', borderRadius: 12, background: 'rgba(0,0,0,0.72)', color: '#fff', fontFamily: 'JetBrains Mono', fontWeight: 700, fontSize: 31, letterSpacing: '0.06em', display: 'flex', alignItems: 'center', gap: 14, boxShadow: '0 0 0 1.5px rgba(255,255,255,0.35)' }}>
        <span style={{ width: 18, height: 18, borderRadius: 9, background: '#35d07f', display: 'inline-block' }} />
        {label}
      </div>
    </AbsoluteFill>
  );
};
