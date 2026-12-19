export type SpriteName = 'chess_pawn' | 'crown' | 'trophy' | 'fire' | 'high_voltage' | 'rocket' | 'eyes' | 'brain' | 'handshake' | 'party_popper' | 'hourglass_not_done';

/** Decorative cartoon art (Fluent Emoji 3D, MIT). Always hidden from assistive tech: the text next to it carries the meaning. */
export function Sprite({ name, size = 64, className = '' }: { name: SpriteName; size?: number; className?: string }) {
  return <img className={`sprite ${className}`} src={`/sprites/${name}.png`} alt="" width={size} height={size} draggable={false} />;
}
