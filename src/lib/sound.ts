import type { UserSettings } from '@shared/types';

const defaults = { move: 'Move', capture: 'Capture', check: 'Move', end: 'GenericNotify', 'low-time': 'LowTime', notify: 'GenericNotify' } as const;
type Sound = keyof typeof defaults;
export interface SoundPack {
  id: string;
  name: string;
  author: string;
  source: string;
  license: string;
  files: Sound[];
}

let manifest: Promise<SoundPack[]> | undefined;
export function soundPacks() {
  manifest ??= fetch('/sounds/packs/index.json')
    .then(async (response) => {
      if (!response.ok) throw new Error('Missing sound packs');
      const packs: SoundPack[] = await response.json();
      return packs.filter((pack) => typeof pack?.id === 'string' && typeof pack.name === 'string' && Array.isArray(pack.files));
    })
    .catch((error) => { manifest = undefined; throw error; });
  return manifest;
}

// The promise is kept, so a sound asked for again while it downloads is fetched once.
const buffers = new Map<string, Promise<AudioBuffer | null>>();
let context: AudioContext | null = null;
let master: GainNode | null = null;

function ensureContext(): AudioContext | null {
  if (context) return context;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context = new Ctor();
  master = context.createGain();
  master.connect(context.destination);
  return context;
}

function load(path: string): Promise<AudioBuffer | null> {
  const ctx = ensureContext();
  if (!ctx) return Promise.resolve(null);
  const cached = buffers.get(path);
  if (cached) return cached;
  const loading = fetch(`/sounds/${path}.mp3`)
    .then((response) => {
      if (!response.ok) throw new Error('Missing sound');
      return response.arrayBuffer();
    })
    .then((data) => ctx.decodeAudioData(data))
    .catch(() => { buffers.delete(path); return null; });
  buffers.set(path, loading);
  return loading;
}

/** Browsers only allow audio after a gesture: resume the context and preload on the first one. */
export function unlockAudio() {
  const ctx = ensureContext();
  if (!ctx) return;
  void ctx.resume();
  for (const name of Object.values(defaults)) void load(name);
}

export function playMove(san: string, settings: UserSettings) {
  const move = san.includes('x') ? 'capture' : 'move';
  return play(/[+#]$/.test(san) ? 'check' : move, settings, move);
}

export async function play(sound: Sound, { sound: enabled, volume, soundPack }: UserSettings, fallback: Sound = sound) {
  if (!enabled || !volume) return false;
  const ctx = ensureContext();
  if (!ctx || !master) return false;
  // Phones suspend the audio when the page goes to the background.
  if (ctx.state !== 'running') void ctx.resume();
  let buffer: AudioBuffer | null = null;
  if (soundPack !== 'default') {
    const pack = (await soundPacks().catch(() => [])).find(({ id }) => id === soundPack);
    if (pack) {
      // Keep time warnings distinct from moves even when the pack is incomplete.
      const candidates: Sound[] = [sound, fallback];
      if (sound === 'end') candidates.push('notify');
      if (sound === 'capture' || sound === 'check') candidates.push('move');
      const file = candidates.find((name) => pack.files.includes(name));
      if (file) buffer = await load(`packs/${encodeURIComponent(pack.id)}/${file}`);
    }
  }
  buffer ??= await load(defaults[fallback]);
  if (!buffer) return false;
  master.gain.value = Math.min(1, Math.max(0, volume));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(master);
  source.start();
  return true;
}
