export interface PieceSet { id: string; name: string; license: string }

export const PIECE_SETS: PieceSet[] = [
  { id: 'cburnett', name: 'Classico', license: 'Colin M.L. Burnett, GPL-2.0+' },
  { id: 'merida', name: 'Merida', license: 'Armando Hernandez Marroquin, GPL-2.0+' },
  { id: 'staunty', name: 'Staunty', license: 'sadsnake1, CC BY-NC-SA 4.0' },
  { id: 'cardinal', name: 'Cardinal', license: 'sadsnake1, CC BY-NC-SA 4.0' },
  { id: 'chessnut', name: 'Chessnut', license: 'Alexis Luengas, Apache-2.0' },
  { id: 'pirouetti', name: 'Pirouetti', license: 'pirouetti, AGPL-3.0+' },
  { id: 'fantasy', name: 'Fantasy', license: 'Maurizio Monge, MIT' },
  { id: 'celtic', name: 'Celtic', license: 'Maurizio Monge, MIT' },
];

export interface BoardTheme { id: string; name: string; light: string; dark: string }

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'blue', name: 'Blu', light: '#e8e6d1', dark: '#4f78a5' },
  { id: 'green', name: 'Verde', light: '#eeeed2', dark: '#769656' },
  { id: 'wood', name: 'Legno', light: '#f0d9b5', dark: '#b58863' },
  { id: 'slate', name: 'Ardesia', light: '#c9d1d9', dark: '#5b6b7d' },
  { id: 'ice', name: 'Ghiaccio', light: '#e6eef5', dark: '#7da2c0' },
  { id: 'mono', name: 'Bianco e nero', light: '#ffffff', dark: '#000000' },
  { id: 'violet', name: 'Viola', light: '#d9cdf0', dark: '#5c4b8a' },
  { id: 'night', name: 'Notte', light: '#4b4f5c', dark: '#2a2d37' },
];

const ROLES: Array<[string, string]> = [['king', 'K'], ['queen', 'Q'], ['rook', 'R'], ['bishop', 'B'], ['knight', 'N'], ['pawn', 'P']];

/** One stylesheet with every set, scoped by a data attribute on the board wrapper. */
export function pieceSetCss(): string {
  return PIECE_SETS.flatMap((set) => ROLES.flatMap(([role, letter]) => (['white', 'black'] as const).map((color) =>
    `[data-pieces="${set.id}"] .cg-wrap piece.${role}.${color}{background-image:url(/pieces/${set.id}/${color[0]}${letter}.svg)}`,
  ))).join('\n');
}

export function boardThemeById(id: string): BoardTheme {
  return BOARD_THEMES.find((theme) => theme.id === id) ?? BOARD_THEMES[0];
}

export function boardThemeCss(): string {
  return BOARD_THEMES.map((theme) => `.board-frame[data-theme="${theme.id}"]{--sq-light:${theme.light};--sq-dark:${theme.dark}}`).join('\n');
}
