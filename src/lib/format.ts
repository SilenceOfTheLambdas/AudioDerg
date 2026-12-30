export const RATE = 48_000;

export const seconds = (frames: number) => `${(frames / RATE).toFixed(3)} s`;

export function timecode(secs: number) {
  return new Date(Math.round(secs * 1000)).toISOString().slice(11, 23);
}
