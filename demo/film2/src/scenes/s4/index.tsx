// Scene s4: stub. Its builder replaces everything in this folder; the export name Scene and the length from PLAN.json stay.
// Frame 0 here is the first frame of the scene. Media: public/s4/ (staticFile('s4/...')), shared read-only media: public/shared/.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { scene, FPS } from '../../plan';
import { C, type, MARGIN } from '../../theme';

const ID = 's4' as const;
const tc = (f: number) => { const s = f / FPS; const m = Math.floor(s / 60); const r = s - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); };

export const Scene: React.FC = () => {
  const frame = useCurrentFrame();
  const s = scene(ID);
  const abs = s.start_frame + frame;
  const beat = [...s.beats].reverse().find((b) => b.at_frame <= abs) ?? s.beats[0];
  return (
    <AbsoluteFill style={{ background: C.ink, padding: MARGIN, justifyContent: 'space-between' }}>
      <div style={type.label}>STUB · {ID} · {tc(s.start_frame)} to {tc(s.start_frame + s.frames)} · {s.frames} frames · local frame {frame} · film {tc(abs)}</div>
      <div>
        <div style={type.h1}>{ID}. {s.title}</div>
        <div style={{ ...type.lead, marginTop: 32, maxWidth: 1500 }}>{beat.picture}</div>
        <div style={{ ...type.body, marginTop: 24, maxWidth: 1500, color: C.theirs }}>{beat.on_screen}</div>
      </div>
      <div style={type.source}>{beat.source_files_or_data}</div>
    </AbsoluteFill>
  );
};
