export type SoundName = 'Move' | 'Capture' | 'GenericNotify' | 'LowTime' | 'Confirmation' | 'Error';

// The promise is kept, so a sound asked for again while it downloads is fetched once.
const buffers = new Map<SoundName, Promise<AudioBuffer | null>>();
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

function load(name: SoundName): Promise<AudioBuffer | null> {
  const ctx = ensureContext();
  if (!ctx) return Promise.resolve(null);
  const cached = buffers.get(name);
  if (cached) return cached;
  const loading = fetch(`/sounds/${name}.mp3`)
    .then((response) => response.arrayBuffer())
    .then((data) => ctx.decodeAudioData(data))
    .catch(() => { buffers.delete(name); return null; });
  buffers.set(name, loading);
  return loading;
}

/** Browsers only allow audio after a gesture: resume the context and preload on the first one. */
export function unlockAudio() {
  const ctx = ensureContext();
  if (!ctx) return;
  void ctx.resume();
  for (const name of ['Move', 'Capture', 'GenericNotify', 'LowTime'] as SoundName[]) void load(name);
}

export async function play(name: SoundName, enabled: boolean, volume: number) {
  if (!enabled) return;
  const ctx = ensureContext();
  if (!ctx || !master) return;
  // Phones suspend the audio when the page goes to the background.
  if (ctx.state !== 'running') void ctx.resume();
  const buffer = await load(name);
  if (!buffer) return;
  master.gain.value = Math.min(1, Math.max(0, volume));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(master);
  source.start();
}
