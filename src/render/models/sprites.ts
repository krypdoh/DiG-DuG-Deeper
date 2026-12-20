import type { Sprite } from '../VoxelModel';
import type { GemName, VegetableName } from '../../entities/Bonus';
import { HERO_COLORS } from './characters';

// All sprites face right; views mirror them for left.

/** Puffball ghost eyes: big square whites with chunky pupils, like its bulging eyes. */
export const PUFF_EYES: Sprite = {
  palette: { W: 0xffffff, K: 0x101018, P: 0xd8b8ff },
  rows: ['PWWWW.PWWWW', 'WWWKK.WWWKK', 'WWWKK.WWWKK', 'WWWKK.WWWKK', 'PWWWW.PWWWW'],
};

/** Drake ghost eyes: yellow with vertical slit pupils under a heavy, angry brow. */
export const DRAKE_EYES: Sprite = {
  palette: { Y: 0xffe14a, K: 0x101018, C: 0x22d5e9 },
  rows: ['CC....CC...', '.CCC...CCC.', '..YYY...YYY', '..YKY...YKY', '..YKY...YKY', '..YYY...YYY'],
};

/** Dark backing one pixel larger than `s` on every side, so the eyes read against bright dirt. */
export function haloOf(s: Sprite): Sprite {
  const h = s.rows.length;
  const w = Math.max(...s.rows.map((r) => r.length));
  const on = (x: number, y: number): boolean => {
    const ch = s.rows[y]?.[x];
    return ch !== undefined && ch !== '.' && ch !== ' ';
  };
  const rows: string[] = [];
  for (let y = -1; y <= h; y++) {
    let row = '';
    for (let x = -1; x <= w; x++) {
      let hit = false;
      for (let dy = -1; dy <= 1 && !hit; dy++) for (let dx = -1; dx <= 1 && !hit; dx++) hit = on(x + dx, y + dy);
      row += hit ? 'K' : '.';
    }
    rows.push(row);
  }
  return { palette: { K: 0x05040a }, rows };
}

export const HARPOON_TIP: Sprite = {
  palette: { W: 0xe6ecf5, G: 0x8c96a8 },
  rows: ['WW...', 'GWWW.', 'GGWWW', 'GWWW.', 'WW...'],
};

export const PICK: Sprite = {
  palette: { M: 0xff3cc8, D: 0xb01890, W: 0xffffff, Y: 0xfff04a },
  rows: [
    '.MMMMMMMM.',
    'MMMMMMMMMM',
    'MWWMMYYMMM',
    'MWMMMYMMMM',
    '.MMMYYYMM.',
    '.MMMMYMMM.',
    '..MMYMMM..',
    '..DMMMMD..',
    '...DMMD...',
    '....DD....',
  ],
};

export const FLOWER_SMALL: Sprite = {
  palette: { R: 0xff5a7a, Y: 0xffe14a, G: 0x3cb84a },
  rows: ['..RRR..', '.RRYRR.', '..RRR..', '...G...', '.G.G...', '..GG.G.', '...GG..', '...G...'],
};
export const FLOWER_BIG: Sprite = {
  palette: { W: 0xffffff, Y: 0xffd23a, O: 0xff9a1a, G: 0x34b04a },
  rows: [
    '..W.W.W..',
    '.WWWWWWW.',
    'WWWYYYWWW',
    '.WWYOYWW.',
    'WWWYYYWWW',
    '.WWWWWWW.',
    '..W.G.W..',
    '.GG.G....',
    '..GGG.GG.',
    '....GGG..',
    '....G....',
  ],
};

const ROUND_VEG = [
  '...LL....',
  '..LLLL...',
  '.XXXXXXX.',
  'XXXXXXXXX',
  'XXHXXXXXX',
  'XXHXXXXXX',
  'XXXXXXXXX',
  '.XXXXXXX.',
  '..XXXXX..',
];
const LONG_VEG = ['....LL..', '...LLL..', '..XXXX..', '.XXXXX..', '.XHXXX..', 'XXHXXX..', 'XXXXX...', 'XXXXX...', '.XXX....'];

export const VEGETABLE_SPRITES: Record<VegetableName, Sprite> = {
  carrot: {
    palette: { L: 0x3cb83c, O: 0xff8a1e, H: 0xffb866 },
    rows: ['..L.L.L..', '...LLL...', '.OOOOOOO.', '.OHOOOOO.', '..HOOOO..', '..OOOOO..', '...OOO...', '...OOO...', '....O....'],
  },
  turnip: {
    palette: { L: 0x3cb83c, P: 0xb04ad8, W: 0xf8f4ff },
    rows: ['..L.L.L..', '...LLL...', '..PPPPP..', '.PPPPPPP.', '.WWWWWWW.', '.WWWWWWW.', '..WWWWW..', '...WWW...', '....W....'],
  },
  mushroom: {
    palette: { R: 0xe8302a, W: 0xffffff },
    rows: ['..RRRRR..', '.RRWRRWR.', 'RRRRRRRRR', 'RWRRRRWRR', 'RRRRRRRRR', '...WWW...', '...WWW...', '..WWWWW..'],
  },
  cucumber: { palette: { L: 0x2a8a30, X: 0x3cb84a, H: 0x9cf08a }, rows: LONG_VEG },
  eggplant: { palette: { L: 0x3cb83c, X: 0x7a2ab8, H: 0xc08af0 }, rows: LONG_VEG },
  pepper: { palette: { L: 0x2a8a30, X: 0x2ec43c, H: 0xaaff9a }, rows: ROUND_VEG },
  tomato: { palette: { L: 0x2a9a30, X: 0xf0302a, H: 0xff9a8a }, rows: ROUND_VEG },
  onion: { palette: { L: 0xd8c08a, X: 0xe8b860, H: 0xfff0c0 }, rows: ROUND_VEG },
  watermelon: { palette: { L: 0x2a8a30, X: 0x2ea83c, H: 0xb8ff9a }, rows: ROUND_VEG },
  galaxian: {
    palette: { B: 0x3a6aff, Y: 0xffe14a, R: 0xff3a3a },
    rows: ['....Y....', '...YYY...', 'B..YRY..B', 'B.YYYYY.B', 'BBYYYYYBB', 'B.YYYYY.B', 'B..Y.Y..B'],
  },
  pineapple: {
    palette: { L: 0x2ab83c, X: 0xf0b820, H: 0xa86a10 },
    rows: ['.L.L.L...', '..LLL....', '.XXXXX...', 'XHXHXHX..', 'XXXXXXX..', 'XHXHXHX..', 'XXXXXXX..', '.XHXHX...', '..XXX....'],
  },
};

const GEM_ROWS = ['...HH...', '..HXXH..', '.HXXXXH.', 'HXXWWXXH', 'HXXXXXXH', '.HXXXXH.', '..HXXH..', '...HH...'];
const NUGGET_ROWS = ['........', '..HHH...', '.HXXWH..', 'HXXXXXH.', '.HXXXH..', '..HXHH..', '...HH...', '........'];
const CUT_ROWS = ['...HH...', '..HXXH..', '.HXWWXH.', 'HXXWWXXH', '.HXXXXH.', '..HXXH..', '...HH...', '........'];
const SUPER_ROWS = ['...WW...', '..WXXW..', '.WXHHXW.', 'WXHXXHXW', '.WXHHXW.', '..WXXW..', '...WW...', '........'];

export const GEM_SPRITES: Record<GemName, Sprite> = {
  copper: { palette: { H: 0x8a4a20, X: 0xc87840, W: 0xf0c090 }, rows: GEM_ROWS },
  silver: { palette: { H: 0x6a7888, X: 0xc8d0dc, W: 0xffffff }, rows: GEM_ROWS },
  gold: { palette: { H: 0xb8860a, X: 0xffd24a, W: 0xfff4b0 }, rows: GEM_ROWS },
  ruby: { palette: { H: 0x8a1020, X: 0xff3a4a, W: 0xffb0b8 }, rows: GEM_ROWS },
  silverNugget: { palette: { H: 0x6a7888, X: 0xc8d0dc, W: 0xffffff }, rows: NUGGET_ROWS },
  goldNugget: { palette: { H: 0xb8860a, X: 0xffd24a, W: 0xfff4b0 }, rows: NUGGET_ROWS },
  sapphire: { palette: { H: 0x103070, X: 0x2a6cff, W: 0xb0d0ff }, rows: CUT_ROWS },
  emerald: { palette: { H: 0x0a5a28, X: 0x1ecf6a, W: 0xb8ffd0 }, rows: CUT_ROWS },
  diamond: { palette: { H: 0x7ab0c8, X: 0xd8f4ff, W: 0xffffff }, rows: CUT_ROWS },
  superDiamond: { palette: { H: 0x7ad4ff, X: 0xe8fbff, W: 0xffffff }, rows: SUPER_ROWS },
};

/** 2D lives icon matching the 3D miner (see characters.ts). */
export const HERO_ICON: Sprite = {
  palette: {
    H: HERO_COLORS.hat,
    D: HERO_COLORS.brim,
    L: HERO_COLORS.lamp,
    S: HERO_COLORS.skin,
    K: HERO_COLORS.eye,
    R: HERO_COLORS.shirt,
    O: HERO_COLORS.overalls,
    Y: HERO_COLORS.buckle,
    G: HERO_COLORS.tank,
    W: HERO_COLORS.glove,
    B: HERO_COLORS.boot,
  },
  rows: [
    '...HHHHH....',
    '..HHHHHHL...',
    '..HHHHHHLL..',
    '.DDDDDDDDDD.',
    '...SSSKSK...',
    '...SSSKSK...',
    '....SSSS....',
    '.GRROOOORR..',
    '.GRROYYORW..',
    '.GGOOOOOO...',
    '...OO..OO...',
    '..BBB..BBB..',
  ],
};
