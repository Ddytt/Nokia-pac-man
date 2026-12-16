import { COLS, ROWS, grid, dotTemplate, totalDots, isWall, DOOR, WALL } from "./maze";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */
const T = 8; // tile size (logical px)
const LW = COLS * T; // 224
const OY = 24; // maze top offset (HUD above)
const LH = OY + ROWS * T + 16; // 288 (HUD below)
const BASE = 9; // tiles / second at 100 %
const FRAME_MIN = 0.028; // ~30 fps cap -> low CPU on feature phones

// directions: 0 up, 1 left, 2 down, 3 right, -1 none
const DX = [0, -1, 0, 1];
const DY = [-1, 0, 1, 0];
const OPP = [2, 3, 0, 1];

// ghost states
const HOUSE = 0;
const LEAVING = 1;
const NORMAL = 2;
const EATEN = 3;

// game states
const S_TITLE = 0;
const S_READY = 1;
const S_PLAY = 2;
const S_DYING = 3;
const S_CLEAR = 4;
const S_OVER = 5;

const GHOST_COLORS = ["#ff0000", "#ffb8ff", "#00ffff", "#ffb852"];
const SCATTER_X = [25, 2, 27, 0];
const SCATTER_Y = [0, 0, 30, 30];

const FEAR = [6, 5, 4, 3, 2, 5, 2, 2, 1, 5, 2, 1, 1, 3, 1, 1, 0, 1];
const FRUIT_PTS = [100, 300, 500, 500, 700, 700, 1000, 1000, 2000, 2000, 3000, 3000, 5000];

const HI_KEY = "pacman-nokia-hi";

interface Ent {
  tx: number;
  ty: number;
  dir: number;
  prog: number;
}
interface Ghost extends Ent {
  id: number;
  state: number;
  fright: boolean;
  rev: boolean;
}
interface Popup {
  x: number;
  y: number;
  txt: string;
  t: number;
}

function wrapX(x: number): number {
  return x < 0 ? x + COLS : x >= COLS ? x - COLS : x;
}

/* ------------------------------------------------------------------ */
/*  Key mapping (Nokia 3210 4G / KaiOS keypad + desktop fallbacks)     */
/* ------------------------------------------------------------------ */
type Act = "up" | "left" | "down" | "right" | "ok" | "restart" | "pause";

function mapKey(e: KeyboardEvent): Act | null {
  switch (e.key) {
    case "ArrowUp":
    case "Up":
    case "2":
    case "w":
    case "W":
      return "up";
    case "ArrowDown":
    case "Down":
    case "8":
    case "s":
    case "S":
      return "down";
    case "ArrowLeft":
    case "Left":
    case "4":
    case "a":
    case "A":
      return "left";
    case "ArrowRight":
    case "Right":
    case "6":
    case "d":
    case "D":
      return "right";
    case "Enter":
    case "5":
    case " ":
    case "Spacebar":
      return "ok";
    case "0":
    case "SoftRight":
    case "r":
    case "R":
      return "restart";
    case "SoftLeft":
    case "p":
    case "P":
      return "pause";
  }
  switch (e.keyCode) {
    case 38:
    case 50:
    case 98:
      return "up";
    case 40:
    case 56:
    case 104:
      return "down";
    case 37:
    case 52:
    case 100:
      return "left";
    case 39:
    case 54:
    case 102:
      return "right";
    case 13:
    case 53:
    case 101:
    case 32:
      return "ok";
    case 48:
    case 96:
      return "restart";
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Game                                                               */
/* ------------------------------------------------------------------ */
export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private k = 1;
  private mazeBlue: HTMLCanvasElement | null = null;
  private mazeWhite: HTMLCanvasElement | null = null;

  private raf = 0;
  private last = 0;
  private time = 0;
  private dirty = true;

  // state
  private state = S_TITLE;
  private paused = false;
  private score = 0;
  private hi = 0;
  private lives = 3;
  private level = 1;
  private extraLife = false;
  private readyT = 0;
  private dieT = 0;
  private clearT = 0;
  private overT = 0;
  private freeze = 0;
  private freezeHide = false;

  // level state
  private dots = new Uint8Array(COLS * ROWS);
  private dotsLeft = 0;
  private dotsEaten = 0;
  private houseDots = 0;
  private dotTimer = 0;
  private died = false;
  private modeIdx = 0;
  private modeT = 0;
  private fearT = 0;
  private combo = 0;
  private fruitT = 0;
  private popups: Popup[] = [];

  // actors
  private pac: Ent = { tx: 14, ty: 23, dir: 1, prog: 0.5 };
  private pacPhase = 0;
  private pacMoving = false;
  private ghosts: Ghost[] = [];
  private eatDist = new Int16Array(COLS * ROWS);

  // input
  private want = 1;
  private held: number[] = [];
  private wantExpire = 0;

  // temp target
  private tgX = 0;
  private tgY = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const c = canvas.getContext("2d", { alpha: false });
    if (!c) throw new Error("Canvas 2D not supported");
    this.ctx = c;
    for (let i = 0; i < 4; i++) {
      this.ghosts.push({ id: i, tx: 13, ty: 14, dir: 0, prog: 0, state: HOUSE, fright: false, rev: false });
    }
    try {
      this.hi = parseInt(localStorage.getItem(HI_KEY) || "0", 10) || 0;
    } catch (e) {
      this.hi = 0;
    }
    this.computeEatDist();
    this.resetActors();
    this.resize();
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("resize", this.resize);
    window.addEventListener("orientationchange", this.resize);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVis);
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("orientationchange", this.resize);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVis);
  }

  /* ---------------------------- layout --------------------------- */
  private resize = () => {
    const W = window.innerWidth || 240;
    const H = window.innerHeight || 320;
    const s = Math.min(W / LW, H / LH);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const k = (LW * s * ratio) / LW;
    this.k = k;
    const cw = Math.max(1, Math.round(LW * k));
    const ch = Math.max(1, Math.round(LH * k));
    this.canvas.width = cw;
    this.canvas.height = ch;
    const cssW = cw / ratio;
    const cssH = ch / ratio;
    const st = this.canvas.style;
    st.width = cssW + "px";
    st.height = cssH + "px";
    st.left = Math.floor((W - cssW) / 2) + "px";
    st.top = Math.floor((H - cssH) / 2) + "px";
    this.mazeBlue = this.buildMaze("#2121de");
    this.mazeWhite = this.buildMaze("#ffffff");
    this.dirty = true;
  };

  private buildMaze(color: string): HTMLCanvasElement {
    const k = this.k;
    const cv = document.createElement("canvas");
    cv.width = Math.round(COLS * T * k);
    cv.height = Math.round(ROWS * T * k);
    const c = cv.getContext("2d")!;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = "#000";
    c.fillRect(0, 0, COLS * T, ROWS * T);
    const BW = 1.7;
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const x = col * T;
        const y = r * T;
        if (grid[r * COLS + col] === DOOR) {
          c.fillStyle = "#ffb8de";
          c.fillRect(x, y + 3, T, 2);
          continue;
        }
        if (!isWall(col, r)) continue;
        const L = isWall(col - 1, r);
        const R = isWall(col + 1, r);
        const U = isWall(col, r - 1);
        const D = isWall(col, r + 1);
        c.fillStyle = color;
        c.fillRect(x, y, T, T);
        c.fillStyle = "#000";
        const x0 = x + (L ? 0 : BW);
        const x1 = x + T - (R ? 0 : BW);
        const y0 = y + (U ? 0 : BW);
        const y1 = y + T - (D ? 0 : BW);
        c.fillRect(x0, y0, x1 - x0, y1 - y0);
        // concave corners
        c.fillStyle = color;
        if (L && U && !isWall(col - 1, r - 1)) c.fillRect(x, y, BW, BW);
        if (R && U && !isWall(col + 1, r - 1)) c.fillRect(x + T - BW, y, BW, BW);
        if (L && D && !isWall(col - 1, r + 1)) c.fillRect(x, y + T - BW, BW, BW);
        if (R && D && !isWall(col + 1, r + 1)) c.fillRect(x + T - BW, y + T - BW, BW, BW);
      }
    }
    return cv;
  }

  /* ---------------------------- input ---------------------------- */
  private onKeyDown = (e: KeyboardEvent) => {
    const a = mapKey(e);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a === "up" || a === "left" || a === "down" || a === "right") {
      const d = a === "up" ? 0 : a === "left" ? 1 : a === "down" ? 2 : 3;
      const idx = this.held.indexOf(d);
      if (idx >= 0) {
        if (e.repeat) return;
        this.held.splice(idx, 1);
      }
      this.held.push(d);
      this.want = d;
      return;
    }
    if (e.repeat) return;
    this.action(a);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const a = mapKey(e);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a === "up" || a === "left" || a === "down" || a === "right") {
      const d = a === "up" ? 0 : a === "left" ? 1 : a === "down" ? 2 : 3;
      const idx = this.held.indexOf(d);
      if (idx >= 0) this.held.splice(idx, 1);
      if (this.held.length > 0) this.want = this.held[this.held.length - 1];
      else this.wantExpire = this.time + 0.9; // keep buffered turn for a while
    }
  };

  private onBlur = () => {
    this.held.length = 0;
    this.wantExpire = this.time;
  };

  private onVis = () => {
    if (document.hidden) {
      this.held.length = 0;
      this.setPause(true);
    }
  };

  private action(a: Act) {
    if (a === "ok") {
      if (this.state === S_TITLE) this.newGame();
      else if (this.state === S_OVER) {
        if (this.overT <= 0) this.newGame();
      } else this.togglePause();
    } else if (a === "pause") {
      if (this.state === S_TITLE) this.newGame();
      else this.togglePause();
    } else if (a === "restart") {
      if (this.state === S_TITLE) this.newGame();
      else if (this.paused || (this.state === S_OVER && this.overT <= 0)) this.newGame();
    }
  }

  private togglePause() {
    this.setPause(!this.paused);
  }

  private setPause(p: boolean) {
    if (p && (this.state === S_TITLE || this.state === S_OVER)) return;
    if (this.state === S_DYING || this.state === S_CLEAR) {
      if (p) return;
    }
    this.paused = p;
    this.dirty = true;
  }

  /* ------------------------- game setup -------------------------- */
  private newGame() {
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.extraLife = false;
    this.paused = false;
    this.setupLevel();
  }

  private setupLevel() {
    this.dots.set(dotTemplate);
    this.dotsLeft = totalDots;
    this.dotsEaten = 0;
    this.houseDots = 0;
    this.died = false;
    this.modeIdx = 0;
    this.modeT = this.schedule()[0];
    this.resetActors();
    this.state = S_READY;
    this.readyT = 2.2;
    this.dirty = true;
  }

  private resetActors() {
    const p = this.pac;
    p.tx = 14;
    p.ty = 23;
    p.dir = 1;
    p.prog = 0.5;
    this.pacMoving = false;
    this.pacPhase = 0;
    this.want = 1;
    this.held.length = 0;
    this.wantExpire = 0;
    const g = this.ghosts;
    // Blinky outside the house
    g[0].tx = 14;
    g[0].ty = 11;
    g[0].dir = 1;
    g[0].prog = 0.5;
    g[0].state = NORMAL;
    // others inside
    const sx = [0, 13, 11, 16];
    for (let i = 1; i < 4; i++) {
      g[i].tx = sx[i];
      g[i].ty = 14;
      g[i].dir = 0;
      g[i].prog = 0;
      g[i].state = HOUSE;
    }
    for (let i = 0; i < 4; i++) {
      g[i].fright = false;
      g[i].rev = false;
    }
    this.fearT = 0;
    this.fruitT = 0;
    this.freeze = 0;
    this.freezeHide = false;
    this.popups.length = 0;
    this.dotTimer = 0;
  }

  private schedule(): number[] {
    if (this.level === 1) return [7, 20, 7, 20, 5, 20, 5, 1e9];
    if (this.level <= 4) return [7, 20, 7, 20, 5, 1033, 0.02, 1e9];
    return [5, 20, 5, 20, 5, 1037, 0.02, 1e9];
  }

  private speeds() {
    const l = this.level;
    if (l === 1) return { pac: 0.8, pacF: 0.9, gh: 0.75, fr: 0.5, tun: 0.4 };
    if (l <= 4) return { pac: 0.9, pacF: 0.95, gh: 0.85, fr: 0.55, tun: 0.45 };
    if (l <= 20) return { pac: 1.0, pacF: 1.0, gh: 0.95, fr: 0.6, tun: 0.5 };
    return { pac: 0.9, pacF: 0.9, gh: 0.95, fr: 0.6, tun: 0.5 };
  }

  /* ------------------------ path helpers ------------------------- */
  private canMove(tx: number, ty: number, dir: number, door: boolean): boolean {
    const nx = wrapX(tx + DX[dir]);
    const ny = ty + DY[dir];
    if (ny < 0 || ny >= ROWS) return false;
    const c = grid[ny * COLS + nx];
    if (c === WALL) return false;
    if (c === DOOR) return door;
    return true;
  }

  // BFS distance map to the ghost-house centre (used by eaten ghosts)
  private computeEatDist() {
    const d = this.eatDist;
    d.fill(9999);
    const q: number[] = [];
    const start = 14 * COLS + 13;
    d[start] = 0;
    q.push(start);
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      const cx = cur % COLS;
      const cy = (cur / COLS) | 0;
      for (let dir = 0; dir < 4; dir++) {
        const nx = wrapX(cx + DX[dir]);
        const ny = cy + DY[dir];
        if (ny < 0 || ny >= ROWS) continue;
        const ni = ny * COLS + nx;
        if (grid[ni] === WALL || d[ni] !== 9999) continue;
        d[ni] = d[cur] + 1;
        q.push(ni);
      }
    }
  }

  // Generic tile-to-tile mover with sub-tile precision
  private move(
    e: Ent,
    dist: number,
    decide: (e: Ent) => boolean,
    arrive: ((e: Ent) => void) | null
  ) {
    let guard = 0;
    while (dist > 1e-6 && guard++ < 10) {
      if (e.prog === 0) {
        if (!decide(e)) return;
      }
      if (e.dir < 0) return;
      const m = Math.min(dist, 1 - e.prog);
      e.prog += m;
      dist -= m;
      if (e.prog >= 1 - 1e-6) {
        e.tx = wrapX(e.tx + DX[e.dir]);
        e.ty += DY[e.dir];
        e.prog = 0;
        if (arrive) arrive(e);
      }
    }
  }

  /* --------------------------- Pac-Man --------------------------- */
  private pacDecide = (e: Ent): boolean => {
    if (this.held.length === 0 && this.time > this.wantExpire && e.dir >= 0 && this.want !== e.dir) {
      this.want = e.dir; // buffered turn expired
    }
    const w = this.want;
    if (w >= 0 && this.canMove(e.tx, e.ty, w, false)) {
      e.dir = w;
      this.pacMoving = true;
      return true;
    }
    if (e.dir >= 0 && this.canMove(e.tx, e.ty, e.dir, false)) {
      this.pacMoving = true;
      return true;
    }
    this.pacMoving = false;
    return false;
  };

  private pacArrive = (e: Ent) => {
    const i = e.ty * COLS + e.tx;
    const v = this.dots[i];
    if (v === 0) return;
    this.dots[i] = 0;
    this.dotsLeft--;
    this.dotsEaten++;
    this.houseDots++;
    this.dotTimer = 0;
    if (v === 1) this.addScore(10);
    else {
      this.addScore(50);
      this.startFright();
    }
    if (this.dotsEaten === 70 || this.dotsEaten === 170) this.fruitT = 9.5;
    if (this.dotsLeft <= 0) {
      this.state = S_CLEAR;
      this.clearT = 0;
      this.dirty = true;
    }
  };

  private addScore(n: number) {
    this.score += n;
    if (this.score > this.hi) this.hi = this.score;
    if (!this.extraLife && this.score >= 10000) {
      this.extraLife = true;
      if (this.lives < 5) this.lives++;
    }
  }

  private startFright() {
    const t = this.level <= FEAR.length ? FEAR[this.level - 1] : 0;
    this.combo = 0;
    for (let i = 0; i < 4; i++) {
      const g = this.ghosts[i];
      if (g.state === EATEN) continue;
      if (t > 0) g.fright = true;
      if (g.state === NORMAL) g.rev = true;
    }
    this.fearT = t;
  }

  /* ---------------------------- Ghosts --------------------------- */
  private tileOfPac(): void {
    const p = this.pac;
    let x = p.tx;
    let y = p.ty;
    if (p.dir >= 0 && p.prog >= 0.5) {
      x = wrapX(x + DX[p.dir]);
      y += DY[p.dir];
    }
    this.tgX = x;
    this.tgY = y;
  }

  private computeTarget(g: Ghost) {
    const elroy = g.id === 0 && this.dotsLeft <= 10;
    const chase = this.modeIdx % 2 === 1 || elroy;
    if (!chase) {
      this.tgX = SCATTER_X[g.id];
      this.tgY = SCATTER_Y[g.id];
      return;
    }
    this.tileOfPac();
    const px = this.tgX;
    const py = this.tgY;
    const pd = this.pac.dir;
    switch (g.id) {
      case 0:
        return;
      case 1: {
        if (pd >= 0) {
          this.tgX = px + DX[pd] * 4;
          this.tgY = py + DY[pd] * 4;
          if (pd === 0) this.tgX -= 4;
        }
        return;
      }
      case 2: {
        let vx = px;
        let vy = py;
        if (pd >= 0) {
          vx += DX[pd] * 2;
          vy += DY[pd] * 2;
          if (pd === 0) vx -= 2;
        }
        const b = this.ghosts[0];
        this.tgX = vx * 2 - b.tx;
        this.tgY = vy * 2 - b.ty;
        return;
      }
      default: {
        const dx = g.tx - px;
        const dy = g.ty - py;
        if (dx * dx + dy * dy <= 64) {
          this.tgX = SCATTER_X[3];
          this.tgY = SCATTER_Y[3];
        }
        return;
      }
    }
  }

  private ghostDecide = (e: Ent): boolean => {
    const g = e as Ghost;
    switch (g.state) {
      case HOUSE:
        if (g.ty <= 13) g.dir = 2;
        else if (g.ty >= 15) g.dir = 0;
        else if (g.dir !== 0 && g.dir !== 2) g.dir = 0;
        return true;
      case LEAVING:
        if (g.ty === 11) {
          g.state = NORMAL;
          break; // fall to normal logic
        }
        if (g.tx < 13) g.dir = 3;
        else if (g.tx > 13) g.dir = 1;
        else g.dir = 0;
        return true;
      case EATEN: {
        if (g.tx === 13 && g.ty === 14) {
          g.state = LEAVING;
          g.fright = false;
          g.dir = 0;
          return this.ghostDecide(g);
        }
        let best = -1;
        let bd = 99999;
        for (let d = 0; d < 4; d++) {
          if (!this.canMove(g.tx, g.ty, d, true)) continue;
          const nx = wrapX(g.tx + DX[d]);
          const ny = g.ty + DY[d];
          const v = this.eatDist[ny * COLS + nx];
          if (v < bd) {
            bd = v;
            best = d;
          }
        }
        if (best < 0) return false;
        g.dir = best;
        return true;
      }
    }
    // NORMAL
    const cur = g.dir;
    if (g.rev) {
      g.rev = false;
      if (cur >= 0 && this.canMove(g.tx, g.ty, OPP[cur], false)) {
        g.dir = OPP[cur];
        return true;
      }
    }
    const noUp = (g.tx === 12 || g.tx === 15) && (g.ty === 11 || g.ty === 23);
    let best = -1;
    let bd = 1e9;
    if (g.fright) {
      let n = 0;
      for (let d = 0; d < 4; d++) {
        if (cur >= 0 && d === OPP[cur]) continue;
        if (!this.canMove(g.tx, g.ty, d, false)) continue;
        n++;
        if (Math.random() * n < 1) best = d; // reservoir sampling
      }
    } else {
      this.computeTarget(g);
      for (let d = 0; d < 4; d++) {
        if (cur >= 0 && d === OPP[cur]) continue;
        if (d === 0 && noUp) continue;
        if (!this.canMove(g.tx, g.ty, d, false)) continue;
        const nx = g.tx + DX[d] - this.tgX;
        const ny = g.ty + DY[d] - this.tgY;
        const dd = nx * nx + ny * ny;
        if (dd < bd) {
          bd = dd;
          best = d;
        }
      }
    }
    if (best < 0) {
      if (cur >= 0 && this.canMove(g.tx, g.ty, OPP[cur], false)) best = OPP[cur];
      else return false;
    }
    g.dir = best;
    return true;
  };

  private ghostSpeed(g: Ghost): number {
    const s = this.speeds();
    if (g.state === EATEN) return 2.2;
    if (g.state === HOUSE || g.state === LEAVING) return 0.5;
    if (g.ty === 14 && (g.tx < 6 || g.tx > 21)) return s.tun;
    if (g.fright) return s.fr;
    if (g.id === 0) {
      if (this.dotsLeft <= 10) return s.gh + 0.1;
      if (this.dotsLeft <= 20) return s.gh + 0.05;
    }
    return s.gh;
  }

  /* ----------------------------- update -------------------------- */
  private loop = (ts: number) => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.last) this.last = ts;
    let dt = (ts - this.last) / 1000;
    if (dt < FRAME_MIN) return;
    this.last = ts;
    if (dt > 0.06) dt = 0.06;
    this.time += dt;
    if (this.paused) {
      if (this.dirty) {
        this.draw();
        this.dirty = false;
      }
      return;
    }
    this.update(dt);
    this.draw();
  };

  private update(dt: number) {
    if (this.overT > 0) this.overT -= dt;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].t -= dt;
      if (this.popups[i].t <= 0) this.popups.splice(i, 1);
    }
    switch (this.state) {
      case S_READY:
        this.readyT -= dt;
        if (this.readyT <= 0) this.state = S_PLAY;
        break;
      case S_PLAY:
        this.play(dt);
        break;
      case S_DYING:
        this.dieT += dt;
        if (this.dieT > 1.9) {
          if (this.lives <= 0) {
            this.state = S_OVER;
            this.overT = 1.0;
            this.saveHi();
          } else {
            this.resetActors();
            this.state = S_READY;
            this.readyT = 1.6;
          }
        }
        break;
      case S_CLEAR:
        this.clearT += dt;
        if (this.clearT > 2) {
          this.level++;
          this.setupLevel();
        }
        break;
    }
  }

  private saveHi() {
    try {
      localStorage.setItem(HI_KEY, String(this.hi));
    } catch (e) {
      /* ignore */
    }
  }

  private play(dt: number) {
    if (this.freeze > 0) {
      this.freeze -= dt;
      if (this.freeze <= 0) this.freezeHide = false;
      return;
    }
    const sp = this.speeds();

    // ghost mode scheduler (paused while frightened)
    if (this.fearT > 0) {
      this.fearT -= dt;
      if (this.fearT <= 0) {
        for (let i = 0; i < 4; i++) this.ghosts[i].fright = false;
      }
    } else if (this.modeT < 1e8) {
      this.modeT -= dt;
      if (this.modeT <= 0) {
        this.modeIdx++;
        this.modeT = this.schedule()[Math.min(this.modeIdx, 7)];
        for (let i = 0; i < 4; i++) if (this.ghosts[i].state === NORMAL) this.ghosts[i].rev = true;
      }
    }

    // ghost house release
    this.dotTimer += dt;
    const limits = this.died
      ? [7, 17, 32]
      : this.level === 1
      ? [0, 30, 60]
      : this.level === 2
      ? [0, 0, 50]
      : [0, 0, 0];
    const forced = this.dotTimer > (this.level >= 5 ? 3 : 4);
    for (let i = 1; i < 4; i++) {
      const g = this.ghosts[i];
      if (g.state !== HOUSE) continue;
      if (this.houseDots >= limits[i - 1] || forced) {
        g.state = LEAVING;
        if (forced) this.dotTimer = 0;
      }
      break; // release strictly in order
    }

    // Pac-Man
    const p = this.pac;
    if (this.want >= 0 && p.dir >= 0 && this.want === OPP[p.dir] && p.prog > 0) {
      p.tx = wrapX(p.tx + DX[p.dir]);
      p.ty += DY[p.dir];
      p.prog = 1 - p.prog;
      p.dir = this.want;
    }
    const before = p.tx + p.ty * 100 + p.prog;
    this.move(p, BASE * (this.fearT > 0 ? sp.pacF : sp.pac) * dt, this.pacDecide, this.pacArrive);
    if (this.state !== S_PLAY) return; // level cleared
    if (p.tx + p.ty * 100 + p.prog !== before) this.pacPhase += dt * 11;

    // Ghosts
    for (let i = 0; i < 4; i++) {
      const g = this.ghosts[i];
      this.move(g, BASE * this.ghostSpeed(g) * dt, this.ghostDecide, null);
    }

    // collisions
    const pp = this.posX(p);
    const py = this.posY(p);
    for (let i = 0; i < 4; i++) {
      const g = this.ghosts[i];
      if (g.state === EATEN || g.state === HOUSE) continue;
      let dx = this.posX(g) - pp;
      const dy = this.posY(g) - py;
      if (dx > COLS / 2) dx -= COLS;
      else if (dx < -COLS / 2) dx += COLS;
      if (dx * dx + dy * dy < 0.45) {
        if (g.fright) {
          g.state = EATEN;
          g.fright = false;
          g.rev = false;
          const pts = 200 << Math.min(this.combo, 3);
          this.combo++;
          this.addScore(pts);
          this.popups.push({ x: this.posX(g), y: this.posY(g), txt: String(pts), t: 0.9 });
          this.freeze = 0.55;
          this.freezeHide = true;
          this.frozenId = g.id;
        } else {
          this.state = S_DYING;
          this.dieT = 0;
          this.lives--;
          this.died = true;
          this.houseDots = 0;
          this.saveHi();
          return;
        }
      }
    }

    // fruit
    if (this.fruitT > 0) {
      this.fruitT -= dt;
      const dx = pp - 13.5;
      const dy = py - 17;
      if (dx * dx + dy * dy < 0.6) {
        const pts = FRUIT_PTS[Math.min(this.level, FRUIT_PTS.length) - 1];
        this.addScore(pts);
        this.popups.push({ x: 13.5, y: 17, txt: String(pts), t: 1.2 });
        this.fruitT = 0;
      }
    }
  }

  private posX(e: Ent): number {
    return e.tx + (e.dir >= 0 ? DX[e.dir] * e.prog : 0);
  }
  private posY(e: Ent): number {
    return e.ty + (e.dir >= 0 ? DY[e.dir] * e.prog : 0);
  }

  /* ----------------------------- drawing ------------------------- */
  private txt(s: string, x: number, y: number, color: string, size = 9, align: CanvasTextAlign = "left") {
    const c = this.ctx;
    c.font = "bold " + size + "px 'Courier New', Courier, monospace";
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(s, x, y);
  }

  private draw() {
    const c = this.ctx;
    const k = this.k;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = "#000";
    c.fillRect(0, 0, LW, LH);

    if (this.state === S_TITLE) {
      this.drawTitle();
      return;
    }

    this.drawHud();

    const useWhite = this.state === S_CLEAR && Math.floor(this.clearT * 4) % 2 === 1;
    const maze = useWhite ? this.mazeWhite : this.mazeBlue;
    if (maze) c.drawImage(maze, 0, OY, COLS * T, ROWS * T);

    if (this.state === S_CLEAR) {
      this.drawPac(this.pac, 0.3, false);
      return;
    }

    // pellets
    c.fillStyle = "#ffb8ae";
    c.beginPath();
    const dots = this.dots;
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        if (dots[r * COLS + col] === 1) c.rect(col * T + 3, OY + r * T + 3, 2, 2);
      }
    }
    c.fill();
    if (Math.floor(this.time * 3.5) % 2 === 0 || this.paused) {
      c.beginPath();
      for (let r = 0; r < ROWS; r++) {
        for (let col = 0; col < COLS; col++) {
          if (dots[r * COLS + col] === 2) {
            c.moveTo(col * T + 7.6, OY + r * T + 4);
            c.arc(col * T + 4, OY + r * T + 4, 3.6, 0, 6.2832);
          }
        }
      }
      c.fill();
    }

    // fruit
    if (this.fruitT > 0) this.drawFruit(13.5 * T + 4, OY + 17 * T + 4, this.level);

    // ghosts
    if (this.state !== S_DYING) {
      for (let i = 3; i >= 0; i--) {
        const g = this.ghosts[i];
        if (this.freezeHide && g.state === EATEN && this.freeze > 0 && this.isFrozenGhost(g)) continue;
        this.drawGhost(g);
      }
    }

    // pac-man
    if (this.state === S_DYING) {
      this.drawDeath();
    } else if (!(this.freezeHide && this.freeze > 0)) {
      const mouth = this.pacMoving ? 0.05 + 0.62 * Math.abs((this.pacPhase % 2) - 1) : 0.3;
      this.drawPac(this.pac, this.state === S_READY ? 0 : mouth, true);
    }

    // popups
    for (let i = 0; i < this.popups.length; i++) {
      const pu = this.popups[i];
      this.txt(pu.txt, pu.x * T + 4, OY + pu.y * T + 7, "#00ffff", 8, "center");
    }

    // overlays
    if (this.state === S_READY) this.txt("READY!", LW / 2, OY + 17 * T + 7, "#ffff00", 10, "center");
    if (this.state === S_OVER) {
      this.txt("GAME OVER", LW / 2, OY + 17 * T + 7, "#ff2020", 10, "center");
      if (this.overT <= 0 && Math.floor(this.time * 2) % 2 === 0) {
        this.panel("OK / 5 = PLAY AGAIN");
      }
    }
    if (this.paused) {
      c.fillStyle = "rgba(0,0,0,0.72)";
      c.fillRect(0, OY, LW, ROWS * T);
      this.txt("PAUSED", LW / 2, 120, "#ffff00", 18, "center");
      this.txt("OK / 5 : RESUME", LW / 2, 150, "#ffffff", 10, "center");
      this.txt("0 : RESTART", LW / 2, 168, "#ffffff", 10, "center");
    }
  }

  private frozenId = -1;
  private isFrozenGhost(g: Ghost): boolean {
    if (this.frozenId < 0 || this.freeze <= 0) return false;
    return g.id === this.frozenId;
  }

  private panel(s: string) {
    const c = this.ctx;
    const y = OY + 17 * T + 16;
    c.fillStyle = "#000";
    c.fillRect(14, y, LW - 28, 18);
    c.strokeStyle = "#2121de";
    c.lineWidth = 1;
    c.strokeRect(14.5, y + 0.5, LW - 29, 17);
    this.txt(s, LW / 2, y + 12, "#ffffff", 9, "center");
  }

  private drawHud() {
    const x0 = 8;
    this.txt("SCORE", x0, 9, "#ffffff", 8);
    this.txt(String(this.score), x0, 20, "#ffffff", 10);
    this.txt("HIGH", LW / 2, 9, "#ffffff", 8, "center");
    this.txt(String(this.hi), LW / 2, 20, "#ffffff", 10, "center");
    this.txt("LEVEL", LW - 8, 9, "#ffffff", 8, "right");
    this.txt(String(this.level), LW - 8, 20, "#ffffff", 10, "right");

    // lives (bottom-left)
    const by = OY + ROWS * T + 8;
    for (let i = 0; i < this.lives; i++) this.pacShape(12 + i * 16, by, 3.1416, 0.55);
    this.txt("LIVES", 8 + Math.max(this.lives, 1) * 16 + 4, by + 3, "#ffff00", 8);
    this.drawFruit(LW - 14, by, this.level);
    this.txt("x" + Math.min(this.dotsLeft, 999), LW - 24, by + 3, "#ffb8ae", 8, "right");
  }

  private drawPac(p: Ent, mouth: number, wrap: boolean) {
    const x = this.posX(p) * T + 4;
    const y = OY + this.posY(p) * T + 4;
    const ang = p.dir === 0 ? -1.5708 : p.dir === 1 ? 3.1416 : p.dir === 2 ? 1.5708 : 0;
    this.pacShape(x, y, ang, mouth);
    if (wrap) {
      if (x < T) this.pacShape(x + LW, y, ang, mouth);
      else if (x > LW - T) this.pacShape(x - LW, y, ang, mouth);
    }
  }

  private pacShape(x: number, y: number, ang: number, m: number) {
    const c = this.ctx;
    c.fillStyle = "#ffff00";
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, 6.6, ang + m, ang + 6.2832 - m);
    c.closePath();
    c.fill();
  }

  private drawDeath() {
    const t = this.dieT - 0.45;
    if (t < 0) {
      this.pacShape(this.posX(this.pac) * T + 4, OY + this.posY(this.pac) * T + 4, -1.5708, 0.25);
      return;
    }
    const pr = t / 1.0;
    if (pr >= 1) return;
    this.pacShape(this.posX(this.pac) * T + 4, OY + this.posY(this.pac) * T + 4, -1.5708, 0.25 + pr * 2.89);
  }

  private drawGhost(g: Ghost) {
    const x = this.posX(g) * T + 4;
    const y = OY + this.posY(g) * T + 4;
    this.ghostShape(g, x, y);
    if (x < T) this.ghostShape(g, x + LW, y);
    else if (x > LW - T) this.ghostShape(g, x - LW, y);
  }

  private ghostShape(g: Ghost, x: number, y: number) {
    const c = this.ctx;
    const frame = Math.floor(this.time * 8) & 1;
    const eyesOnly = g.state === EATEN;
    const fright = g.fright && !eyesOnly;
    if (!eyesOnly) {
      const flash = fright && this.fearT < 2 && Math.floor(this.time * 5) % 2 === 0;
      c.fillStyle = fright ? (flash ? "#ffffff" : "#2121de") : GHOST_COLORS[g.id];
      c.beginPath();
      c.arc(x, y - 0.5, 6.5, 3.1416, 6.2832);
      for (let i = 0; i <= 6; i++) {
        const fx = x + 6.5 - i * 2.1667;
        const fy = (i + frame) % 2 === 0 ? y + 6.5 : y + 4;
        c.lineTo(fx, fy);
      }
      c.closePath();
      c.fill();
      if (fright) {
        c.fillStyle = flash ? "#ff0000" : "#ffb8ae";
        c.fillRect(x - 3.5, y - 2.5, 2, 2);
        c.fillRect(x + 1.5, y - 2.5, 2, 2);
        c.strokeStyle = c.fillStyle;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x - 4.5, y + 3);
        c.lineTo(x - 2.5, y + 1.5);
        c.lineTo(x - 0.5, y + 3);
        c.lineTo(x + 1.5, y + 1.5);
        c.lineTo(x + 3.5, y + 3);
        c.lineTo(x + 4.5, y + 2);
        c.stroke();
        return;
      }
    }
    // eyes
    const d = g.dir;
    const ox = d >= 0 ? DX[d] * 1.2 : 0;
    const oy = d >= 0 ? DY[d] * 1.2 : 0;
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.arc(x - 2.7, y - 1.7, 2.2, 0, 6.2832);
    c.moveTo(x + 4.9, y - 1.7);
    c.arc(x + 2.7, y - 1.7, 2.2, 0, 6.2832);
    c.fill();
    c.fillStyle = "#1010ff";
    c.fillRect(x - 3.7 + ox, y - 2.4 + oy, 2, 2);
    c.fillRect(x + 1.7 + ox, y - 2.4 + oy, 2, 2);
  }

  private drawFruit(x: number, y: number, level: number) {
    const c = this.ctx;
    const t = level <= 1 ? 0 : level === 2 ? 1 : level <= 4 ? 2 : level <= 6 ? 3 : level <= 8 ? 4 : level <= 10 ? 5 : level <= 12 ? 6 : 7;
    c.lineWidth = 1;
    if (t === 0) {
      c.strokeStyle = "#20c020";
      c.beginPath();
      c.moveTo(x - 3, y + 2);
      c.lineTo(x + 1, y - 5);
      c.moveTo(x + 3, y + 2);
      c.lineTo(x + 1, y - 5);
      c.stroke();
      c.fillStyle = "#ff0000";
      c.beginPath();
      c.arc(x - 3, y + 2.5, 2.8, 0, 6.2832);
      c.moveTo(x + 5.8, y + 2.5);
      c.arc(x + 3, y + 2.5, 2.8, 0, 6.2832);
      c.fill();
      return;
    }
    const col = ["", "#ff3030", "#ffa000", "#ff0000", "#40d040", "#ffff00", "#ffd000", "#00e0ff"][t];
    c.fillStyle = col;
    c.beginPath();
    if (t === 5) {
      c.moveTo(x, y - 5);
      c.lineTo(x + 5, y + 1);
      c.lineTo(x + 2, y + 1);
      c.lineTo(x + 2, y + 5);
      c.lineTo(x - 2, y + 5);
      c.lineTo(x - 2, y + 1);
      c.lineTo(x - 5, y + 1);
      c.closePath();
    } else if (t === 6) {
      c.arc(x, y, 4.5, 3.1416, 6.2832);
      c.lineTo(x + 5, y + 4);
      c.lineTo(x - 5, y + 4);
      c.closePath();
    } else if (t === 7) {
      c.arc(x, y - 2.5, 2.8, 0, 6.2832);
      c.rect(x - 0.8, y, 1.6, 6);
      c.rect(x, y + 3, 3, 1.5);
    } else {
      c.arc(x, y + 0.5, 4.5, 0, 6.2832);
    }
    c.fill();
    if (t >= 1 && t <= 4) {
      c.strokeStyle = "#20c020";
      c.beginPath();
      c.moveTo(x, y - 3.5);
      c.lineTo(x + 2, y - 6);
      c.stroke();
    }
  }

  private drawTitle() {
    const c = this.ctx;
    const t = this.time;
    // logo
    this.txt("PAC-MAN", LW / 2 + 2, 52, "#2121de", 34, "center");
    this.txt("PAC-MAN", LW / 2, 50, "#ffff00", 34, "center");
    this.txt("NOKIA 3210 4G EDITION", LW / 2, 68, "#ffffff", 9, "center");

    // chase animation
    const span = LW + 120;
    const px = ((t * 55) % span) - 20;
    const y = 96;
    for (let i = 0; i < 4; i++) {
      const gg = this.ghosts[i];
      const save = { d: gg.dir, f: gg.fright, s: gg.state };
      gg.dir = 3;
      gg.fright = false;
      gg.state = NORMAL;
      this.ghostShape(gg, px - 20 - i * 16, y);
      gg.dir = save.d;
      gg.fright = save.f;
      gg.state = save.s;
    }
    this.pacShape(px, y, 0, 0.05 + 0.62 * Math.abs(((t * 11) % 2) - 1));

    // ghost legend
    const names = ["BLINKY", "PINKY", "INKY", "CLYDE"];
    for (let i = 0; i < 4; i++) {
      const gy = 124 + i * 15;
      c.fillStyle = GHOST_COLORS[i];
      c.fillRect(70, gy - 6, 6, 6);
      this.txt(names[i], 84, gy, GHOST_COLORS[i], 9);
    }

    this.txt("HIGH SCORE " + this.hi, LW / 2, 196, "#ffb8ae", 9, "center");

    // controls
    this.txt("ARROWS / 2 4 6 8 : MOVE", LW / 2, 214, "#ffffff", 8, "center");
    this.txt("OK / 5 : START / PAUSE", LW / 2, 227, "#ffffff", 8, "center");
    this.txt("0 : RESTART", LW / 2, 240, "#ffffff", 8, "center");

    if (Math.floor(t * 2) % 2 === 0) this.txt("PRESS OK TO START", LW / 2, 266, "#ffff00", 11, "center");
  }
}
