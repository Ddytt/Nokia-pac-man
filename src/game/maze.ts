// Classic 28 x 31 Pac-Man maze.
// '#' wall   '.' pellet   'o' power pellet   '-' ghost door   ' ' empty floor
export const COLS = 28;
export const ROWS = 31;

export const LAYOUT: string[] = [
  "############################",
  "#............##............#",
  "#.####.#####.##.#####.####.#",
  "#o####.#####.##.#####.####o#",
  "#.####.#####.##.#####.####.#",
  "#..........................#",
  "#.####.##.########.##.####.#",
  "#.####.##.########.##.####.#",
  "#......##....##....##......#",
  "######.##### ## #####.######",
  "     #.##### ## #####.#     ",
  "     #.##          ##.#     ",
  "     #.## ###--### ##.#     ",
  "######.## #      # ##.######",
  "      .   #      #   .      ",
  "######.## #      # ##.######",
  "     #.## ######## ##.#     ",
  "     #.##          ##.#     ",
  "     #.## ######## ##.#     ",
  "######.## ######## ##.######",
  "#............##............#",
  "#.####.#####.##.#####.####.#",
  "#.####.#####.##.#####.####.#",
  "#o..##.......  .......##..o#",
  "###.##.##.########.##.##.###",
  "###.##.##.########.##.##.###",
  "#......##....##....##......#",
  "#.##########.##.##########.#",
  "#.##########.##.##########.#",
  "#..........................#",
  "############################",
];

export const FLOOR = 0;
export const WALL = 1;
export const DOOR = 2;

export const grid = new Uint8Array(COLS * ROWS);
export const dotTemplate = new Uint8Array(COLS * ROWS);
export let totalDots = 0;

for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const ch = LAYOUT[r].charAt(c);
    const i = r * COLS + c;
    if (ch === "#") grid[i] = WALL;
    else if (ch === "-") grid[i] = DOOR;
    else if (ch === ".") {
      dotTemplate[i] = 1;
      totalDots++;
    } else if (ch === "o") {
      dotTemplate[i] = 2;
      totalDots++;
    }
  }
}

export function isWall(c: number, r: number): boolean {
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
  return grid[r * COLS + c] === WALL;
}
