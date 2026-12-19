import type { Sprite } from '../VoxelModel';
import type { VegetableName } from '../../entities/Bonus';

// All sprites face right; views mirror them for left.

const HERO_PAL = {
  W: 0xf4f6ff,
  B: 0x2f6df2,
  S: 0xffc994,
  K: 0x1a1a26,
  V: 0x5fe0ff,
  G: 0x9aa4b8,
};

const heroTop = [
  '....WWWWW...',
  '...WWWWWWW..',
  '..WWWWVVVV..',
  '..WWWSVVVV..',
  '...SSSSSS...',
  '..BWWWWWB...',
  '.BBWWBWWBBG.',
  '.SBWWBWWB.GG',
  '..WWWBWWW...',
];

export const HERO_A: Sprite = {
  palette: HERO_PAL,
  rows: [...heroTop, '..BBB.BBB...', '..BB...BB...', '.KKK...KKK..'],
};
export const HERO_B: Sprite = {
  palette: HERO_PAL,
  rows: [...heroTop, '...BBBBB....', '...BB.BB....', '..KKK.KKK...'],
};

const POOKA_PAL = { R: 0xf0382c, Y: 0xffe14a, W: 0xffffff, K: 0x141420, F: 0xf6f0e8 };
const pookaTop = [
  '...RRRRRR...',
  '..RRRRRRRR..',
  '.RRRRRRRRRR.',
  '.RRRYYYYYYY.',
  'RRRYWWKYWWKY',
  'RRRYWWKYWWKY',
  'RRRRYYYYYYY.',
  'RRRRRRRRRRR.',
  '.RRRRRRRRRR.',
  '..RRRRRRRR..',
];
export const POOKA_A: Sprite = { palette: POOKA_PAL, rows: [...pookaTop, '..FF....FF..', '.FFF...FFF..'] };
export const POOKA_B: Sprite = { palette: POOKA_PAL, rows: [...pookaTop, '...FF..FF...', '..FFF.FFF...'] };

const FYGAR_PAL = { G: 0x3ccc44, D: 0x1d8a2a, Y: 0xfbf08a, W: 0xffffff, K: 0x101010, R: 0xff4a1c };
const fygarTop = [
  '........GGG...',
  '.......GGGGG..',
  '..YY..GGGWKGG.',
  '.YYYY.GGGWWGGG',
  '.YYYYGGGGGGGGG',
  '..YYGGGGGGRRR.',
  '...GGGGGGGG...',
  '..GGDGGGDGG...',
  'GGGGGGGGGGG...',
  'G..GGGGGGGG...',
];
export const FYGAR_A: Sprite = { palette: FYGAR_PAL, rows: [...fygarTop, '...GG....GG...', '..DDD...DDD...'] };
export const FYGAR_B: Sprite = { palette: FYGAR_PAL, rows: [...fygarTop, '....GG..GG....', '...DDD.DDD....'] };

export const GHOST_EYES: Sprite = {
  palette: { W: 0xffffff, K: 0x101018 },
  rows: ['.WW...WW.', 'WWKK.WWKK', 'WWKK.WWKK', '.WW...WW.'],
};

/** Dark backing one pixel larger than GHOST_EYES on every side, so the eyes read against bright dirt. */
export const GHOST_HALO: Sprite = {
  palette: { K: 0x05040a },
  rows: ['..KKK.KKK..', '.KKKKKKKKK.', 'KKKKKKKKKKK', 'KKKKKKKKKKK', '.KKKKKKKKK.', '..KKK.KKK..'],
};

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

export const HERO_ICON = HERO_A;
