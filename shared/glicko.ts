/** A rating as Chess.com reports it: the value, its deviation and the games behind it. The site computes no rating of its own. */
export interface Rating {
  rating: number;
  rd: number;
  vol: number;
  games: number;
}

/** The rating shown to people: rounded, and flagged provisional while the deviation is high. */
export function displayRating(r: Rating): { value: number; provisional: boolean } {
  return { value: Math.round(r.rating), provisional: r.rd > 110 };
}
