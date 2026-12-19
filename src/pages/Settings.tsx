import { useEffect, useRef, useState } from 'react';
import type { UserSettings } from '@shared/types';
import { Board } from '@/chess/Board';
import { ENGINES, engineStorageAvailable, installEngine, isInstalled, removeEngine, type EngineKind } from '@/chess/engine';
import { BOARD_THEMES, PIECE_SETS } from '@/lib/appearance';
import { useDocumentTitle } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { play, unlockAudio } from '@/lib/sound';
import { useToast } from '@/ui/common';
import { IconCheck, IconCloudDownload, IconEngine, IconPalette, IconTrash, IconTuning, IconVolume } from '@/ui/icons';

const PREVIEW_FEN = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7';

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="switch-row">
      <div><strong>{label}</strong>{hint && <div className="muted" style={{ fontSize: 14 }}>{hint}</div>}</div>
      <button type="button" role="switch" aria-checked={value} aria-label={label} className="switch" onClick={() => onChange(!value)} />
    </div>
  );
}

export default function Settings() {
  useDocumentTitle('Impostazioni · TaxChess');
  const { settings, update } = useSettings();
  const set = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => update({ [key]: value } as Partial<UserSettings>);

  return (
    <div className="page">
      <div className="page-head"><h1 className="page-title">Impostazioni</h1></div>
      <div className="settings-grid">
        <section className="card panel" aria-labelledby="look">
          <h2 id="look"><IconPalette size={22} color="var(--violet-light)" />Aspetto</h2>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div className="preview-board" style={{ pointerEvents: 'none' }}>
              <Board fen={PREVIEW_FEN} orientation="white" lastMove={['f1', 'e1']} check={false} dests={null} playerColor={null} turn="white" settings={settings} onMove={() => undefined} />
            </div>
            <div style={{ display: 'grid', gap: 18, flex: 1, minWidth: 260 }}>
              <div className="field"><span>Scacchiera</span>
                <div className="swatches">
                  {BOARD_THEMES.map((theme) => (
                    <button key={theme.id} type="button" className="swatch" aria-pressed={settings.boardTheme === theme.id} onClick={() => set('boardTheme', theme.id)} style={{ ['--l' as string]: theme.light, ['--d' as string]: theme.dark }}>
                      <i />{theme.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field"><span>Pezzi</span>
                <div className="piece-picks">
                  {PIECE_SETS.map((pieces) => (
                    <button key={pieces.id} type="button" className="swatch" aria-pressed={settings.pieceSet === pieces.id} onClick={() => set('pieceSet', pieces.id)} title={pieces.license}>
                      <img src={`/pieces/${pieces.id}/wN.svg`} alt="" />{pieces.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <Toggle label="Coordinate" hint="Lettere e numeri sul bordo della scacchiera" value={settings.coordinates} onChange={(value) => set('coordinates', value)} />
            <Toggle label="Evidenzia mosse" hint="Ultima mossa e caselle raggiungibili" value={settings.highlights} onChange={(value) => set('highlights', value)} />
            <div className="switch-row"><div><strong>Animazione dei pezzi</strong></div>
              <div className="seg" role="radiogroup" aria-label="Animazione dei pezzi">
                {(['off', 'fast', 'normal', 'slow'] as const).map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={settings.animation === value} onClick={() => set('animation', value)}>{{ off: 'No', fast: 'Veloce', normal: 'Normale', slow: 'Lenta' }[value]}</button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="card panel" aria-labelledby="play">
          <h2 id="play"><IconTuning size={22} color="var(--violet-light)" />Partita</h2>
          <Toggle label="Premosse" hint="Prepara una mossa mentre muove l'avversario" value={settings.premoves} onChange={(value) => set('premoves', value)} />
          <Toggle label="Promuovi sempre a donna" value={settings.autoQueen} onChange={(value) => set('autoQueen', value)} />
          <Toggle label="Conferma prima di abbandonare" value={settings.confirmResign} onChange={(value) => set('confirmResign', value)} />
        </section>

        <section className="card panel" aria-labelledby="audio">
          <h2 id="audio"><IconVolume size={22} color="var(--violet-light)" />Suoni</h2>
          <Toggle label="Suoni attivi" value={settings.sound} onChange={(value) => { set('sound', value); unlockAudio(); }} />
          <label className="field" style={{ marginTop: 12 }}><span>Volume</span>
            <input type="range" min={0} max={1} step={0.05} value={settings.volume} disabled={!settings.sound}
              onChange={(event) => set('volume', Number(event.target.value))}
              onPointerUp={() => { unlockAudio(); void play('Move', settings.sound, settings.volume); }} />
          </label>
        </section>

        <EnginePanel />
      </div>
    </div>
  );
}

function EnginePanel() {
  const { settings, update } = useSettings();
  const toast = useToast();
  const [installed, setInstalled] = useState<Record<EngineKind, boolean>>({ lite: false, full: false });
  const [progress, setProgress] = useState<Record<EngineKind, number | null>>({ lite: null, full: null });
  const aborts = useRef<Partial<Record<EngineKind, AbortController>>>({});
  const supported = engineStorageAvailable();

  const refresh = async () => setInstalled({ lite: await isInstalled('lite'), full: await isInstalled('full') });
  useEffect(() => { if (supported) void refresh(); }, [supported]);
  useEffect(() => () => { for (const controller of Object.values(aborts.current)) controller?.abort(); }, []);

  const install = async (kind: EngineKind) => {
    const controller = new AbortController();
    aborts.current[kind] = controller;
    setProgress((current) => ({ ...current, [kind]: 0 }));
    try {
      await installEngine(kind, (fraction) => setProgress((current) => ({ ...current, [kind]: fraction })), controller.signal);
      toast(`${ENGINES[kind].label} installato`);
    } catch (error) {
      if (!controller.signal.aborted) toast(error instanceof Error ? error.message : 'Download non riuscito', 'error');
    } finally {
      setProgress((current) => ({ ...current, [kind]: null }));
      delete aborts.current[kind];
      await refresh();
    }
  };

  const remove = async (kind: EngineKind) => {
    await removeEngine(kind);
    if (settings.engine === kind) update({ engine: 'lite' });
    await refresh();
  };

  if (!supported) return <section className="card panel"><h2><IconEngine size={22} />Motore di analisi</h2><p className="muted">Questo browser non supporta WebAssembly e Cache Storage: l'analisi non è disponibile.</p></section>;

  return (
    <section className="card panel" aria-labelledby="engine">
      <h2 id="engine"><IconEngine size={22} color="var(--violet-light)" />Motore di analisi</h2>
      <p className="muted" style={{ marginBottom: 12 }}>Stockfish gira sul tuo dispositivo. Si scarica una volta sola e resta nel browser. Il Lite si installa da solo alla prima analisi.</p>
      {(['lite', 'full'] as const).map((kind) => (
        <div className="switch-row" key={kind}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <strong>{ENGINES[kind].label}</strong> <span className="pill">{ENGINES[kind].megabytes}</span>
            <div className="muted" style={{ fontSize: 14 }}>{kind === 'lite' ? 'Leggero e veloce, più che sufficiente per rivedere le partite.' : 'Rete neurale completa: più forte, ma più lento a partire.'}</div>
            {progress[kind] !== null && <div className="progress" style={{ marginTop: 8 }} role="progressbar" aria-valuenow={Math.round((progress[kind] ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${(progress[kind] ?? 0) * 100}%` }} /></div>}
          </div>
          <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
            {installed[kind] ? (
              <>
                <button type="button" className="btn" aria-pressed={settings.engine === kind} onClick={() => update({ engine: kind })}>{settings.engine === kind ? <><IconCheck size={18} />In uso</> : 'Usa'}</button>
                <button type="button" className="btn btn-icon btn-danger" onClick={() => void remove(kind)} aria-label={`Rimuovi ${ENGINES[kind].label}`}><IconTrash size={18} /></button>
              </>
            ) : progress[kind] !== null ? (
              <button type="button" className="btn" onClick={() => aborts.current[kind]?.abort()}>Annulla</button>
            ) : (
              <button type="button" className="btn btn-violet" onClick={() => void install(kind)}><IconCloudDownload size={18} />Scarica</button>
            )}
          </div>
        </div>
      ))}
      <label className="field" style={{ marginTop: 14 }}><span>Profondità di analisi: {settings.analysisDepth}</span>
        <input type="range" min={10} max={24} value={settings.analysisDepth} onChange={(event) => update({ analysisDepth: Number(event.target.value) })} />
      </label>
    </section>
  );
}
