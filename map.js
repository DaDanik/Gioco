export const TILE_SIZE = 32;
export const TILE = { FLOOR: 0, WALL: 1, DESK: 2 };

// ============================================================
// MAPPA 1 — CLASSICO (layout originale)
// ============================================================
const LAYOUT_CLASSICO = [
  'WWWWWWWWWWWWWWWWWWWWWWWWW',
  'W.....W.....W.....W.....W',
  'W.....W..DD.W.DD..W..DD.W',
  'W.....W.....W.....W.....W',
  'W...W.........WW......W.W',
  'W...W.W.DDD...WW...W..W.W',
  'WWWWW.W.....W.....W.WWW.W',
  'W.....W.DD..W.DD..W.....W',
  'W.....W.....W.....W.....W',
  'W..WWWW.....W.....WWWW..W',
  'W.....W.....W.....W.....W',
  'W.....W.DD..W.DD..W.....W',
  'WWWWW.W.....W.....W.WWW.W',
  'W...W.W.DDD...WW...W..W.W',
  'W...W.........WW......W.W',
  'W.....W.....W.....W.....W',
  'W.DD..W..DD.W.DD..W..DD.W',
  'WWWWWWWWWWWWWWWWWWWWWWWWW',
];

// ============================================================
// MAPPA 2 — OPEN SPACE (grandi stanze aperte, isole di tavoli)
// ============================================================
const LAYOUT_OPENSPACE = [
  'WWWWWWWWWWWWWWWWWWWWWWWWW',
  'W.......................W',
  'W.......................W',
  'W...DD.DD...DD.DD...DD..W',
  'W.......................W',
  'W..W.........W.........W',
  'W..W...DD....W...DD....W',
  'W..W.........W.........W',
  'W..WWWWWWWWWWW.........W',
  'W.......................W',
  'W...DD....DD....DD.....W',
  'W.......................W',
  'W......W.......W.......W',
  'W......W.DD....W.DD....W',
  'W......WWWWWWWWW.......W',
  'W.......................W',
  'W...DD.DD...DD.DD...DD..W',
  'WWWWWWWWWWWWWWWWWWWWWWWWW',
];

// ============================================================
// MAPPA 3 — CORRIDOI (divisori verticali, gameplay tattico)
// ============================================================
const LAYOUT_CORRIDOI = [
  'WWWWWWWWWWWWWWWWWWWWWWWWW',
  'W.....W.........W.....W',
  'W..DD.W..DD..DD.W.DD..W',
  'W.....W.........W.....W',
  'W.....WWWWW.WWWWW.....W',
  'W.....W.........W.....W',
  'W..DD.W..DD..DD.W.DD..W',
  'W.....W.........W.....W',
  'WWWWW.WWWWW.WWWWW.WWWWW',
  'W.....W.........W.....W',
  'W..DD.W..DD..DD.W.DD..W',
  'W.....W.........W.....W',
  'W.....WWWWW.WWWWW.....W',
  'W.....W.........W.....W',
  'W..DD.W..DD..DD.W.DD..W',
  'W.....W.........W.....W',
  'W.....W.........W.....W',
  'WWWWWWWWWWWWWWWWWWWWWWWWW',
];

export const MAPS = {
  classico:  { name: 'Classico 🏢',   layout: LAYOUT_CLASSICO,  spawns: [{col:2,row:3},{col:22,row:3},{col:2,row:14},{col:22,row:14}] },
  openspace: { name: 'Open Space 🌐', layout: LAYOUT_OPENSPACE, spawns: [{col:2,row:2},{col:22,row:2},{col:2,row:15},{col:22,row:15}] },
  corridoi:  { name: 'Corridoi 🚪',   layout: LAYOUT_CORRIDOI,  spawns: [{col:2,row:1},{col:21,row:1},{col:2,row:15},{col:21,row:15}] },
};

export function buildMap(mapId = 'classico') {
  const def    = MAPS[mapId] ?? MAPS.classico;
  const layout = def.layout;
  const rows   = layout.length;
  const cols   = layout[0].length;
  const tiles  = [];
  for (let r = 0; r < rows; r++) {
    tiles[r] = [];
    for (let c = 0; c < cols; c++) {
      const ch = layout[r][c];
      if      (ch === 'W') tiles[r][c] = TILE.WALL;
      else if (ch === 'D') tiles[r][c] = TILE.DESK;
      else                  tiles[r][c] = TILE.FLOOR;
    }
  }
  return { tiles, rows, cols, spawns: def.spawns, mapId };
}
