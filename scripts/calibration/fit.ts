import type { Score } from '../../shared/analysis.ts';
import { expectedPoints, type MoveClass } from '../../src/chess/review.ts';

type Move = { loss: number; kind: MoveClass };
export interface Sample {
  group: string;
  sides: { current: number; actual: number; moves: Move[] }[];
  positions: { score: Score; rating: number }[];
  outcome: number;
}

export const mean = (a: number[]) => a.reduce((sum, v) => sum + v, 0) / a.length;

function predict(moves: Move[], decay: number, share: number, power = 1, skipBook = false, includeForced = false, offset = 0) {
  let total = 0, inverse = 0, n = 0;
  for (const { loss, kind } of moves) {
    if ((!includeForced && kind === 'forced') || (skipBook && kind === 'book')) continue;
    const value = 100 * Math.exp(-decay * Math.max(0, loss - offset) ** power);
    total += value;
    inverse += 1 / Math.max(1, value);
    n++;
  }
  return n ? share * total / n + (1 - share) * n / inverse : 100;
}

export const baseline = (moves: Move[]) => predict(moves, 0.092, 0.8);
type Model = (game: Sample) => number;
const accuracy = (score: (moves: Move[]) => number): Model =>
  game => mean(game.sides.map(p => Math.abs(score(p.moves) - p.actual)));

// Compare against the final White score. Average within games so long games have equal weight.
export const outcomeError = (scale: number, cap: number): Model => game =>
  mean(game.positions.map(({ score, rating }) => {
    const elo = Math.min(cap, Math.max(400, rating));
    const cp = Math.min(1000, Math.max(-1000, score.cp ?? 0));
    const probability = score.mate !== undefined || Math.abs(score.cp ?? 0) >= 10000
      ? expectedPoints(score, rating) / 100
      : 1 / (1 + Math.exp(-0.00368208 * 2 ** ((elo - 1500) * scale / 1000) * cp));
    return (probability - game.outcome) ** 2;
  }));

export function fit(games: Sample[]) {
  const groups = ['control', 'magnus', 'hikaru'];
  const weights = [0.5, 0.25, 0.25];
  const folds = 5;
  const strata = groups.map(group => games.filter(g => g.group === group));
  if (strata.some(s => s.length < folds)) throw new Error('Need five training games per group');
  const errors = (model: Model) => strata.map(stratum => {
    const values = stratum.map(model);
    return Array.from({ length: folds }, (_, f) => mean(values.filter((_, i) => i % folds === f)));
  });
  const weighted = (rows: number[][]) => rows[0].map((_, f) =>
    rows.reduce((sum, row, i) => sum + weights[i] * row[f], 0));
  const evaluate = (name: string, models: Map<string, Model>, reference: Model) => {
    const candidates = [...models].map(([params, model]) => {
      const rows = errors(model);
      return { params, rows, scores: weighted(rows), model };
    });
    const best = (except: number) => {
      const loss = (scores: number[]) => mean(scores.filter((_, i) => i !== except));
      return candidates.reduce((a, b) => loss(a.scores) <= loss(b.scores) ? a : b);
    };
    const selected = Array.from({ length: folds }, (_, f) => best(f));
    const cv = selected.map((c, f) => c.scores[f]);
    const base = weighted(errors(reference));
    const delta = cv.map((v, i) => v - base[i]);
    // Paired out-of-fold differences clustered by game, conditional on the fitted models.
    const se = Math.sqrt(strata.reduce((sum, games, g) => {
      const differences = games.map((game, i) => selected[i % folds].model(game) - reference(game));
      const average = mean(differences);
      return sum + weights[g] ** 2 * mean(differences.map(d => (d - average) ** 2)) / (games.length - 1);
    }, 0));
    const perGroup = groups.map((_, g) => mean(selected.map((c, f) => c.rows[g][f])));
    console.log(name, ...[mean(cv), mean(delta), se, ...perGroup].map(v => v.toFixed(6)), best(-1).params);
  };

  console.log('5-fold MAE, delta, paired game SE, control, magnus, hikaru, full train decay/share/power or offset');
  const original = accuracy(baseline);
  evaluate('baseline', new Map([['0.092/0.8/1', original]]), original);
  for (const family of ['decay', 'blend', 'power', 'skipBook', 'includeForced', 'meanPower', 'meanOffset']) {
    const models = new Map<string, Model>();
    for (const decay of [0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.085, 0.09, 0.092, 0.095, 0.1, 0.11, 0.12, 0.14, 0.16]) {
      for (const share of family === 'decay' ? [0.8] : [0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1]) {
        if (family.startsWith('mean') && share !== 1) continue;
        if (family === 'meanOffset') {
          for (const offset of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]) {
            models.set([decay, share, offset].join('/'), accuracy(moves =>
              predict(moves, decay, share, 1, false, false, offset)));
          }
          continue;
        }
        const powers = family === 'meanPower' ? [1, 1.2, 1.4, 1.6, 1.8, 2] : [1];
        for (const power of family === 'power' ? [0.6, 0.75, 0.9, 1, 1.1, 1.25, 1.4] : powers) {
          models.set([decay, share, power].join('/'), accuracy(moves =>
            predict(moves, decay, share, power, family === 'skipBook', family === 'includeForced')));
        }
      }
    }
    evaluate(family, models, original);
  }

  console.log('5-fold outcome MSE, delta, paired game SE, control, magnus, hikaru, full train slope multiplier/cap');
  const current = outcomeError(1, 2800);
  evaluate('baseline', new Map([['1/2800', current]]), current);
  const curves = new Map<string, Model>();
  for (const scale of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]) {
    for (const cap of [2400, 2800, 3400]) curves.set(scale + '/' + cap, outcomeError(scale, cap));
  }
  evaluate('rating', curves, current);
  evaluate('fixed', new Map([['0', outcomeError(0, 2800)]]), current);
  evaluate('slopeOnly', new Map([0.25, 0.5, 0.75, 1].map(scale => [String(scale), outcomeError(scale, 2800)])), current);
}
