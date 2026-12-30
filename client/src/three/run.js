// The rules of the endless run, without anything visible, so they can be tested on their own.
// The way is a chain of straight pieces that meet at right angles. On a piece, `d` is how far
// he has come and `x` how far he is to the right of its middle.
export const LANE = 1.2;
export const HALF = 2.1; // half the width of the way; corners are squares of twice this
const RISE = 7.6;
const PULL = 24;
const SLIDE = 0.72;

export const KEYS = ["Esc", "404", "NaN", "null", "Bug", "{ }", ";", "Err"];

function piece(random, number, speed, last) {
  const length = Math.round(44 + random() * 26);
  const rows = [];
  const coins = [];
  const pace = Math.max(11, speed * 1.25);
  let lane = 0;
  for (let d = number ? HALF + 11 : 24; d < length - HALF - 9; d += pace * (1 + random() * 0.45)) {
    const luck = random();
    const kind = luck < 0.24 ? "gap" : luck < 0.46 ? "hurdle" : luck < 0.68 ? "beam" : "keys";
    const row = { d, kind };
    if (kind === "keys") {
      const free = Math.floor(random() * 3) - 1;
      row.lanes = [-1, 0, 1].filter((l) => l !== free && (random() < 0.7 || l === lane));
      row.words = row.lanes.map(() => KEYS[Math.floor(random() * KEYS.length)]);
      if (!row.lanes.length) row.lanes = [free === 1 ? 0 : 1], (row.words = ["Esc"]);
      lane = free;
    }
    if (kind === "gap") row.long = 2.4;
    rows.push(row);
    const over = kind === "gap" || kind === "hurdle";
    if (random() < 0.75) for (let i = -2; i <= 2; i += 1) coins.push({ d: d + i * 1.15, lane, y: over ? 1.55 - i * i * 0.16 : kind === "beam" ? 0.5 : 0.75 });
  }
  let turn = random() < 0.5 ? -1 : 1;
  if (last.length > 1 && last.at(-1) === turn && last.at(-2) === turn) turn = -turn; // the way never meets itself
  return { number, length, rows, coins, turn };
}

export function createRun(random = Math.random) {
  const turns = [];
  const run = { pieces: [], at: 0, d: 6, lane: 0, x: 0, y: 0, rise: 0, slide: 0, speed: 8, far: 0, coins: 0, time: 0, over: null, asked: 0, turned: 0, events: [] };
  const grow = () => {
    while (run.pieces.length < run.at + 4) {
      const p = piece(random, run.pieces.length, run.speed, turns);
      turns.push(p.turn);
      run.pieces.push(p);
    }
  };
  grow();
  const end = (why) => {
    run.over = why;
    run.events.push(why);
  };

  /** "left", "right", "up" or "down" */
  run.press = (key) => {
    if (run.over) return;
    if (key === "up" && run.y === 0) {
      run.rise = RISE;
      run.y = 0.001;
      run.slide = 0;
      run.events.push("jump");
    } else if (key === "down") {
      if (run.y > 0) run.rise = -RISE * 1.4;
      run.slide = SLIDE;
      run.events.push("slide");
    } else if (key === "left" || key === "right") {
      const way = key === "left" ? -1 : 1;
      const here = run.pieces[run.at];
      // Close to a corner the key turns him, everywhere else it changes the lane
      if (way === here.turn && run.d > here.length - HALF - Math.max(5, run.speed * 0.6)) run.asked = way;
      else run.lane = Math.max(-1, Math.min(1, run.lane + way));
    }
  };

  run.step = (dt) => {
    if (run.over) return;
    run.time += dt;
    run.speed = 8 + 9 * (1 - Math.exp(-run.time / 70));
    const was = run.d;
    run.d += run.speed * dt;
    run.far += run.speed * dt;
    run.x += (run.lane * LANE - run.x) * (1 - Math.exp(-dt * 13));
    run.slide = Math.max(0, run.slide - dt);
    if (run.y > 0) {
      run.y += run.rise * dt;
      run.rise -= PULL * dt;
      if (run.y <= 0) {
        run.y = 0;
        run.rise = 0;
        run.events.push("land");
      }
    }
    const here = run.pieces[run.at];
    if (run.asked && run.d >= here.length) {
      const late = run.d - here.length;
      const side = run.x * run.asked;
      run.at += 1;
      run.d = side;
      run.x = run.asked < 0 ? late : -late;
      run.lane = 0;
      run.turned = run.asked;
      run.asked = 0;
      run.events.push("turn");
      grow();
      return;
    }
    if (run.d > here.length + HALF) return end("edge");
    for (const row of here.rows) {
      const half = row.kind === "gap" ? row.long / 2 - 0.25 : 0.3;
      if (run.d < row.d - half || was > row.d + half) continue;
      if (row.kind === "gap" && run.y === 0) return end("gap");
      if (row.kind === "hurdle" && run.y < 0.5) return end("hit");
      if (row.kind === "beam" && !(run.slide > 0 && run.y < 0.3)) return end("hit");
      if (row.kind === "keys" && row.lanes.some((l) => Math.abs(l * LANE - run.x) < 0.78)) return end("hit");
    }
    for (const c of here.coins) {
      if (c.taken || Math.abs(c.d - run.d) > 0.6 || Math.abs(c.lane * LANE - run.x) > 0.75 || Math.abs(c.y - run.y - 0.8) > 1.15) continue;
      c.taken = true;
      run.coins += 1;
      run.events.push("coin");
    }
  };
  run.score = () => Math.floor(run.far) + run.coins * 10;
  return run;
}
