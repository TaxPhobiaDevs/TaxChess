/** Glicko-2 (Glickman, 2013) with the usual 1500 / 350 / 0.06 defaults. */
export interface Rating {
  rating: number;
  rd: number;
  vol: number;
  games: number;
}

export const INITIAL_RATING: Rating = { rating: 1500, rd: 350, vol: 0.06, games: 0 };

const TAU = 0.5;
const SCALE = 173.7178;
const EPSILON = 1e-6;

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expected = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/** Updates `player` after a single game against `opponent`. `score` is 1, 0.5 or 0. */
export function glickoUpdate(player: Rating, opponent: Rating, score: number): Rating {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const muJ = (opponent.rating - 1500) / SCALE;
  const phiJ = opponent.rd / SCALE;

  const gJ = g(phiJ);
  const e = expected(mu, muJ, phiJ);
  const v = 1 / (gJ * gJ * e * (1 - e));
  const delta = v * gJ * (score - e);

  const a = Math.log(player.vol * player.vol);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const d2 = phi * phi + v + ex;
    return (ex * (delta * delta - d2)) / (2 * d2 * d2) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k += 1;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else { fA /= 2; }
    B = C;
    fB = fC;
  }
  const volNew = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + volNew * volNew);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * gJ * (score - e);

  return {
    rating: 1500 + SCALE * muNew,
    rd: Math.min(350, SCALE * phiNew),
    vol: volNew,
    games: player.games + 1,
  };
}

/** The rating shown to people: rounded, and flagged provisional while the deviation is high. */
export function displayRating(r: Rating): { value: number; provisional: boolean } {
  return { value: Math.round(r.rating), provisional: r.rd > 110 };
}
