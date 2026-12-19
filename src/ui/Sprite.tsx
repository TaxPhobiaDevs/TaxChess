import type { CSSProperties, ReactNode } from 'react';
import './sprites.css';

/** Frames per sprite. Two frames alternate on their own; one frame stays still. Files live in public/sprites (Kenney, CC0). */
const FRAMES = {
  heroWalk: ['character_yellow_walk_a', 'character_yellow_walk_b'],
  heroIdle: ['character_yellow_idle'],
  heroLook: ['character_yellow_front'],
  heroJump: ['character_yellow_jump'],
  heroHit: ['character_yellow_hit'],
  rivalIdle: ['character_beige_idle'],
  rivalJump: ['character_beige_jump'],
  snail: ['snail_walk_a', 'snail_walk_b'],
  snailRest: ['snail_rest'],
  frogIdle: ['frog_idle'],
  frogJump: ['frog_jump'],
  bee: ['bee_a', 'bee_b'],
  mouseAsleep: ['mouse_rest'],
  ladybug: ['ladybug_walk_a', 'ladybug_walk_b'],
  coin: ['coin_gold'],
  star: ['star'],
  flag: ['flag_yellow_a', 'flag_yellow_b'],
  torch: ['torch_on_a', 'torch_on_b'],
  key: ['key_yellow'],
  door: ['door_closed'],
  doorTop: ['door_closed_top'],
  signLeft: ['sign_left'],
  signRight: ['sign_right'],
  mushroom: ['mushroom_red'],
  mushroomBrown: ['mushroom_brown'],
  bush: ['bush'],
  groundLeft: ['terrain_sand_cloud_left'],
  ground: ['terrain_sand_cloud_middle'],
  groundRight: ['terrain_sand_cloud_right'],
} as const;

type SpriteName = keyof typeof FRAMES;

/** Facing: walkers are drawn facing right, animals facing left. */
function Sprite({ name, className = '' }: { name: SpriteName; className?: string }) {
  return (
    <span className={`sprite ${className}`}>
      {FRAMES[name].map((file) => <img key={file} src={`/sprites/${file}.svg`} alt="" draggable={false} />)}
    </span>
  );
}

/** Something standing on the ground at column `x` (in tiles), `y` tiles above it. `motion` is a class from sprites.css. */
function Actor({ x = 0, y = 0, motion = '', vars, children }: { x?: number; y?: number; motion?: string; vars?: Record<string, string | number>; children: ReactNode }) {
  return <span className={`actor ${motion}`} style={{ '--x': x, '--y': y, ...vars } as CSSProperties}>{children}</span>;
}

/** Shows `ground` while standing and `air` while the surrounding jump animation is off the floor. */
function Jumper({ ground, air }: { ground: SpriteName; air: SpriteName }) {
  return <><Sprite name={ground} className="on-ground" /><Sprite name={air} className="in-air" /></>;
}

const SCENES = {
  /** Nobody in the lobby: the hero walks up and down collecting the same coin. */
  patrol: { tiles: 5, height: 2, actors: (
    <>
      <Actor x={4} y={0.75} motion="float"><Sprite name="coin" className="spin" /></Actor>
      <Actor motion="patrol" vars={{ '--range': 3.2, '--time': '7s' }}><Sprite name="heroWalk" /></Actor>
    </>
  ) },
  /** No games yet: a frog hops around under a bee. */
  frog: { tiles: 5, height: 2.3, actors: (
    <>
      <Actor x={3.9}><Sprite name="mushroom" /></Actor>
      <Actor x={2.2} y={1.2} motion="buzz"><Sprite name="bee" className="fast" /></Actor>
      <Actor x={0.2} motion="hop"><Jumper ground="frogIdle" air="frogJump" /></Actor>
    </>
  ) },
  /** Nobody is playing: the mouse sleeps while a ladybug passes by. */
  asleep: { tiles: 5, height: 2, actors: (
    <>
      <Actor x={3.9}><Sprite name="bush" /></Actor>
      <Actor x={1.5} motion="breathe"><Sprite name="mouseAsleep" /></Actor>
      <span className="zzz" style={{ '--x': 1.7 } as CSSProperties}><i>z</i><i>z</i><i>z</i></span>
      <Actor motion="patrol" vars={{ '--range': 4, '--time': '17s' }}><Sprite name="ladybug" className="small flip" /></Actor>
    </>
  ) },
  /** Login needed: a closed door and its key. */
  gate: { tiles: 5, height: 2.1, actors: (
    <>
      <Actor x={0.1}><Sprite name="torch" /></Actor>
      <Actor x={2}><Sprite name="door" /></Actor>
      <Actor x={2} y={1}><Sprite name="doorTop" /></Actor>
      <Actor x={3.9}><Sprite name="torch" /></Actor>
      <Actor x={1} motion="breathe"><Sprite name="heroIdle" /></Actor>
      <Actor x={1} y={1} motion="float"><Sprite name="key" /></Actor>
    </>
  ) },
  /** Dead link: two signs, and the hero cannot pick one. */
  lost: { tiles: 5, height: 1.3, actors: (
    <>
      <Actor x={0}><Sprite name="signLeft" /></Actor>
      <Actor x={4}><Sprite name="signRight" /></Actor>
      <Actor x={3}><Sprite name="mushroomBrown" /></Actor>
      <Actor x={2} motion="glance"><Sprite name="heroIdle" /></Actor>
    </>
  ) },
  /** A challenge: the two players warm up in front of each other. */
  versus: { tiles: 4, height: 1.8, actors: (
    <>
      <Actor x={0.4} motion="jump"><Jumper ground="heroIdle" air="heroJump" /></Actor>
      <Actor x={2.6} motion="jump late"><span className="mirror"><Jumper ground="rivalIdle" air="rivalJump" /></span></Actor>
    </>
  ) },
  win: { tiles: 4, height: 2.2, actors: (
    <>
      <Actor x={3}><Sprite name="flag" /></Actor>
      <Actor x={0.2} y={0.9} motion="float"><Sprite name="star" /></Actor>
      <Actor x={2.1} y={1.25} motion="float late"><Sprite name="coin" className="spin" /></Actor>
      <Actor x={1.2} motion="jump quick"><Jumper ground="heroIdle" air="heroJump" /></Actor>
    </>
  ) },
  loss: { tiles: 4, height: 1.4, actors: (
    <>
      <Actor x={0.9} motion="breathe"><Sprite name="heroHit" /></Actor>
      <Actor x={2.2} motion="breathe late"><Sprite name="snailRest" /></Actor>
    </>
  ) },
} satisfies Record<string, { tiles: number; height: number; actors: ReactNode }>;

export type SceneName = keyof typeof SCENES;

/** Small animated diorama for empty pages and results. Decorative: the text next to it carries the meaning. */
export function Scene({ name, tile = 72 }: { name: SceneName; tile?: number }) {
  const { tiles, height, actors } = SCENES[name];
  return (
    <div className="scene" aria-hidden="true" style={{ '--t': `${tile}px`, '--tiles': tiles, '--h': height } as CSSProperties}>
      {actors}
      <div className="scene-ground">
        {Array.from({ length: tiles }, (_, i) => <Sprite key={i} name={i === 0 ? 'groundLeft' : i === tiles - 1 ? 'groundRight' : 'ground'} />)}
      </div>
    </div>
  );
}

/** Endless run, shown while looking for an opponent. */
export function RunnerScene({ tile = 60 }: { tile?: number }) {
  return (
    <div className="scene runner" aria-hidden="true" style={{ '--t': `${tile}px`, '--h': 2 } as CSSProperties}>
      <span className="actor obstacle"><Sprite name="snail" /></span>
      <span className="actor runner-hero"><Jumper ground="heroWalk" air="heroJump" /></span>
      <div className="scene-ground">{Array.from({ length: 9 }, (_, i) => <Sprite key={i} name="ground" />)}</div>
    </div>
  );
}

/** A walker that crosses its whole container, standing on the container's bottom edge. */
export function Stroller({ who, tile = 48, seconds = 16 }: { who: 'hero' | 'snail'; tile?: number; seconds?: number }) {
  return (
    <div className="stroller" aria-hidden="true" style={{ '--t': `${tile}px`, '--time': `${seconds}s` } as CSSProperties}>
      <span className="stroll"><Sprite name={who === 'hero' ? 'heroWalk' : 'snail'} className={who === 'snail' ? 'flip slow' : ''} /></span>
    </div>
  );
}
