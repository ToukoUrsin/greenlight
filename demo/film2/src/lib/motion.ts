import { Easing, interpolate } from 'remotion';

// Easing vocabulary for the whole film. Pick one family per brand and stay in it.
export const ease = {
  out: Easing.bezier(0.16, 1, 0.3, 1),        // expo out: entrances
  inOut: Easing.bezier(0.76, 0, 0.24, 1),      // quart in-out: moves between two holds
  in: Easing.bezier(0.7, 0, 0.84, 0),          // exits, short
  soft: Easing.bezier(0.25, 0.1, 0.25, 1),
};

/** 0..1 between frames a and b, clamped, eased. */
export const prog = (frame: number, a: number, b: number, e: (t: number) => number = ease.out) =>
  interpolate(frame, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A slow constant drift for holds (camera never fully stops): returns a scale around 1. */
export const drift = (frame: number, from: number, perFrame = 0.00035) => 1 + Math.max(0, frame - from) * perFrame;
