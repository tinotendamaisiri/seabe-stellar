/** The picture of a meeting: people scattered around a pool, each on a loose string of their own. */

export type Group = {
  /** How many people stand here. One agent may speak for a whole group. */
  count: number;
  isMe: boolean;
  /** Their money is for the leading share. */
  isIn: boolean;
  isTalking: boolean;
  /** Where they are, in as few letters as possible, such as "US". */
  country: string;
  /** The longer label for one of them, such as "Barman in UK". */
  title: string;
};

type Point = [x: number, y: number];
type Pen = CanvasRenderingContext2D;
export type Size = { width: number; height: number };
type Wave = { reach: number; turns: number; shift: number };

/** What is drawn by lot for each person, so that no two evenings look the same. */
export type Lot = {
  angle: number;
  /** How far out they stand, from 0 at the middle to 1 at the edge. */
  far: number;
  size: number;
  /** How long they wait before their string is wound. */
  late: number;
  strings: { lean: number; depth: number; hook: number; waves: Wave[]; pace: number; shift: number }[];
};

export type Person = Omit<Group, "count"> & { group: number; at: Point; size: number; late: number };
export type Strand = { person: Person; points: Point[]; pace: number; shift: number };
type Box = { left: number; top: number; right: number; bottom: number };
type Label = { person: Person; text: string; box: Box; isFramed: boolean };
export type Picture = Size & { people: Person[]; strands: Strand[]; labels: Label[]; unit: number };

/** A hand in the strings: where it is, and how hard it pushes. Let go, the push swings out like a spring. */
export type Hand = { x: number; y: number; push: number; speed: number; isDown: boolean };
/** A light on its way along a string, which it knows by its number. */
export type Light = { strand: number; at: number; pace: number; isBack: boolean; rest: number; sway: number };

const [YELLOW, WHITE, INK] = ["253, 218, 36", "255, 255, 255", "15, 15, 15"];
/** The pool, as a part of the picture's shorter half. */
const POOL = 0.29;
const [NEAREST, FARTHEST, MINE] = [0.5, 0.95, 0.88];
const STEPS = 44;
const MOST_LIGHTS = 90;
/** The space a label needs around it, in square pixels, so that a phone doesn't fill up with them. */
const ROOM_FOR_LABEL = 9000;
const LETTERS = '"Inter Variable", sans-serif';

const between = (low: number, high: number) => low + Math.random() * (high - low);
const either = (value: number) => (Math.random() < 0.5 ? -value : value);

/** Draws a lot for everyone. The first is for the person watching, at the bottom. */
export function drawLots(count: number): Lot[] {
  const places: Pick<Lot, "angle" | "far">[] = [{ angle: Math.PI / 2, far: MINE }];
  const apart = (a: (typeof places)[number], b: (typeof places)[number]) =>
    Math.sqrt(a.far ** 2 + b.far ** 2 - 2 * a.far * b.far * Math.cos(a.angle - b.angle)) - (b === places[0] ? 0.09 : 0);
  // Of many places, everyone takes the one with the most room, so that nobody stands close to another.
  const tries = Math.max(20, Math.round(600 / count));
  while (places.length < count) {
    const free = Array.from({ length: tries }, () => {
      const place = { angle: between(0, 2 * Math.PI), far: Math.sqrt(between(NEAREST ** 2, FARTHEST ** 2)) };
      return { place, room: Math.min(...places.map((other) => apart(place, other))) };
    });
    places.push(free.reduce((best, next) => (next.room > best.room ? next : best)).place);
  }
  const each = Math.max(1, Math.min(3, Math.round(24 / count)));
  return places.map((place) => ({
    ...place,
    size: between(0.75, 1.25),
    late: between(0, 0.5),
    strings: Array.from({ length: each }, () => ({
      lean: between(-0.5, 0.5),
      depth: between(0.8, 1),
      hook: Math.random() < 0.45 ? either(between(0.08, 0.2)) : 0,
      waves: [
        { reach: either(between(0.07, 0.2)), turns: between(0.4, 1), shift: between(0, 1) },
        { reach: between(0.015, 0.075), turns: between(1.2, 2.4), shift: between(0, 1) },
      ],
      pace: between(0.25, 0.8),
      shift: between(0, 2 * Math.PI),
    })),
  }));
}

/** Works out where everything goes in a picture of this size. */
export function arrange(groups: Group[], lots: Lot[], { width, height }: Size, pen: Pen): Picture {
  const unit = Math.min(width, height);
  const seats = groups.flatMap(({ count, ...rest }, group) =>
    Array.from({ length: Math.max(1, count) }, () => ({ ...rest, group })),
  );
  const me = seats.findIndex((seat) => seat.isMe);
  if (me > 0) seats.unshift(...seats.splice(me, 1));
  // Names on the outside need room at the sides.
  const [halfWidth, halfHeight] = [width / 2 - (width > 640 ? 105 : 16), height / 2 - 8];
  const dotSize = Math.max(1.8, unit * Math.min(0.0085, 0.055 / Math.sqrt(seats.length)));

  const people = seats.map((seat, i): Person => {
    const { angle, far, size, late } = lots[i];
    const at: Point = [width / 2 + far * halfWidth * Math.cos(angle), height / 2 + far * halfHeight * Math.sin(angle)];
    return { ...seat, at, late, size: seat.isMe ? unit / 62 : dotSize * size };
  });
  const strands = people.flatMap((person, i) =>
    lots[i].strings.map((string) => ({
      person,
      points: wander(person.at, string, { width, height }, unit),
      pace: string.pace,
      shift: string.shift,
    })),
  );
  const picture = { width, height, unit, people, strands, labels: [] };
  return { ...picture, labels: nameThem(picture, pen) };
}

/** A loose way from a person into the pool, never straight and never the same. */
function wander([x, y]: Point, { lean, depth, hook, waves }: Lot["strings"][number], { width, height }: Size, unit: number): Point[] {
  const angle = Math.atan2(y - height / 2, x - width / 2) + lean;
  const rim = (POOL * unit * depth) / 2;
  const [endX, endY] = [width / 2 + rim * Math.cos(angle), height / 2 + rim * Math.sin(angle)];
  const [dx, dy] = [endX - x, endY - y];
  return Array.from({ length: STEPS + 1 }, (_, i): Point => {
    const t = i / STEPS;
    // It is tied down at both ends and swings to the sides in between.
    const loose = Math.sin(Math.PI * t) ** 0.8;
    const swing = waves.reduce((sum, { reach, turns, shift }) => sum + reach * Math.sin(2 * Math.PI * (turns * t + shift)), 0);
    const side = loose * swing + hook * Math.exp(-(((t - 0.14) / 0.09) ** 2)) * Math.min(1, t * 12);
    // Short strings swing less than long ones, or they would tie themselves in knots.
    return [x + dx * t - dy * side * 1.5, y + dy * t + dx * side * 1.5];
  });
}

const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Puts a label beside each person, wherever one fits without touching anything else. */
function nameThem({ people, width, height, unit }: Omit<Picture, "labels">, pen: Pen): Label[] {
  const [centerX, centerY, pool] = [width / 2, height / 2, (POOL * unit) / 2 + 4];
  const taken: Box[] = [
    { left: centerX - pool, right: centerX + pool, top: centerY - pool, bottom: centerY + pool },
    ...people.map(({ at: [x, y], size, isMe }) => {
      const wide = isMe ? unit / 30 : size + 2;
      return { left: x - wide, right: x + wide, top: y - wide, bottom: y + wide + (isMe ? 26 : 0) };
    }),
  ];
  const place = (person: Person, i: number, text: string, isFramed: boolean): Label | null => {
    pen.font = fontOf(isFramed);
    const [wide, tall] = [pen.measureText(text).width + (isFramed ? 16 : 6), isFramed ? 24 : 15];
    const [[x, y], gap] = [person.at, person.size + (isFramed ? 6 : 3)];
    const isLeft = x < centerX;
    const sides: Point[] = [
      [isLeft ? x - gap - wide : x + gap, y - tall / 2],
      [x - wide / 2, y - gap - tall],
      [x - wide / 2, y + gap],
      [isLeft ? x + gap : x - gap - wide, y - tall / 2],
    ];
    for (const [left, top] of sides) {
      const box = { left, top, right: left + wide, bottom: top + tall };
      const isInside = left >= 0 && top >= 0 && box.right <= width && box.bottom <= height;
      if (!isInside || taken.some((other, n) => n !== i + 1 && hits(box, other))) continue;
      taken.push(box);
      return { person, text, box, isFramed };
    }
    return null;
  };
  const most = (width * height) / ROOM_FOR_LABEL;
  const labels: Label[] = [];
  const add = (isFramed: boolean, order: (person: Person) => number) =>
    [...people].sort((a, b) => order(a) - order(b)).forEach((person) => {
      const text = isFramed ? person.title : person.country;
      const isNamed = labels.some((label) => (isFramed ? label.person.group === person.group : label.person === person));
      if (person.isMe || isNamed || !text || labels.length >= most) return;
      const label = place(person, people.indexOf(person), text, isFramed);
      if (label) labels.push(label);
    });
  // The long ones first, one for each group, far out where there is room.
  add(true, ({ at: [x, y] }) => -Math.hypot(x - centerX, y - centerY));
  // The short ones take what is left, in no order, so that every country gets its share.
  add(false, ({ late }) => late);
  return labels;
}

const fontOf = (isFramed: boolean) => (isFramed ? `600 13px ${LETTERS}` : `500 11px ${LETTERS}`);

export const restingHand = (): Hand => ({ x: 0, y: 0, push: 0, speed: 0, isDown: false });

/** Moves the push on by some seconds. */
export function swing(hand: Hand, passed: number) {
  hand.speed += (((hand.isDown ? 1 : 0) - hand.push) * 130 - hand.speed * 9) * passed;
  hand.push += hand.speed * passed;
}

/** The person at this point of the picture, or -1. Fingers are wide, so the nearest one counts. */
export function whoIsAt({ people }: Picture, x: number, y: number, reach: number): number {
  const away = people.map(({ at, size }) => Math.hypot(at[0] - x, at[1] - y) - size);
  const nearest = away.indexOf(Math.min(...away));
  return away[nearest] <= reach ? nearest : -1;
}

/** Where every string is right now: it drifts a little by itself and gives way to a hand. */
export function sway({ strands, unit }: Picture, hand: Hand, seconds: number): Point[][] {
  const reach = unit * 0.2;
  return strands.map(({ points, pace, shift }) =>
    points.map(([x, y], i): Point => {
      const loose = Math.sin((Math.PI * i) / STEPS);
      const drift = loose * unit * 0.011;
      let [toX, toY] = [
        x + drift * Math.sin(seconds * pace + shift + i * 0.09),
        y + drift * Math.cos(seconds * pace * 0.8 + shift * 2 + i * 0.07),
      ];
      const [dx, dy] = [toX - hand.x, toY - hand.y];
      const away = Math.hypot(dx, dy) || 1;
      if (Math.abs(hand.push) > 0.004 && away < reach) {
        const give = (1 - away / reach) ** 2 * unit * 0.12 * hand.push * Math.min(1, loose * 2);
        toX += (dx / away) * give;
        toY += (dy / away) * give;
      }
      return [toX, toY];
    }),
  );
}

/** A place on a string, from 0 at the person to 1 at the pool. */
function along(points: Point[], at: number): Point {
  const spot = Math.min(STEPS - 0.001, Math.max(0, at * STEPS));
  const [[x, y], [nextX, nextY]] = [points[Math.floor(spot)], points[Math.floor(spot) + 1]];
  return [x + (nextX - x) * (spot % 1), y + (nextY - y) * (spot % 1)];
}

function trace(pen: Pen, points: Point[], from: number, to: number) {
  pen.beginPath();
  pen.moveTo(...along(points, from));
  for (let i = Math.floor(from * STEPS) + 1; i < to * STEPS; i++) pen.lineTo(...points[i]);
  pen.lineTo(...along(points, to));
  pen.stroke();
}

function dot(pen: Pen, [x, y]: Point, radius: number, color: string) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.arc(x, y, radius, 0, 2 * Math.PI);
  pen.fill();
}

/** The strings. `grown` goes from 0 to 1 while they are being wound, and `chosen` is who someone points at. */
export function paintStrings(pen: Pen, { strands, people, unit }: Picture, now: Point[][], grown: number, chosen: number) {
  const pointedAt = people[chosen];
  const quiet = (people.length > 150 ? 0.7 : 1) * (pointedAt ? 0.5 : 1);
  const above = ({ person }: Strand) => (person === pointedAt ? 2 : Number(person.isMe));
  const order = strands.map((strand, i) => ({ strand, points: now[i] })).sort((a, b) => above(a.strand) - above(b.strand));
  pen.lineCap = pen.lineJoin = "round";
  for (const { strand: { person }, points } of order) {
    const { isMe, isIn, isTalking, late } = person;
    const isClear = isMe || person === pointedAt;
    const strength = isClear ? 1 : (isTalking ? 0.95 : isIn ? 0.7 : 0.34) * quiet;
    pen.strokeStyle = `rgba(${isMe || (isIn && !isClear) ? YELLOW : WHITE}, ${strength})`;
    pen.lineWidth = isClear ? Math.max(2, unit / 280) : Math.max(0.8, unit / 620);
    // Everyone winds their string in their own time.
    const own = Math.min(1, Math.max(0, (grown - late) / (1 - late)));
    if (own > 0) trace(pen, points, 0, own);
  }
}

/** The people and their labels, on top of all strings. */
export function paintPeople(pen: Pen, { people, labels, unit }: Picture, chosen: number) {
  const pointedAt = people[chosen];
  for (const person of people) {
    const { at, size, isMe, isIn, isTalking } = person;
    if (isMe) {
      dot(pen, at, size * 1.8, `rgba(${YELLOW}, 0.28)`);
      dot(pen, at, size * 1.2, `rgb(${INK})`);
      dot(pen, at, size, `rgb(${YELLOW})`);
    } else if (person === pointedAt) {
      dot(pen, at, unit / 34, `rgba(${WHITE}, 0.25)`);
      dot(pen, at, unit / 75, `rgb(${WHITE})`);
    } else {
      dot(pen, at, size * 1.6, `rgb(${INK})`);
      dot(pen, at, size * (isTalking ? 1.25 : 1), `rgba(${WHITE}, ${isIn || isTalking ? 1 : 0.6})`);
    }
  }
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  for (const { person, text, box: { left, top, right, bottom }, isFramed } of labels) {
    if (person === pointedAt) continue;
    pen.fillStyle = `rgba(${INK}, ${isFramed ? 1 : 0.82})`;
    pen.beginPath();
    pen.roundRect(left, top, right - left, bottom - top, isFramed ? 7 : 4);
    pen.fill();
    if (isFramed) {
      pen.strokeStyle = `rgba(${WHITE}, 0.6)`;
      pen.lineWidth = 1;
      pen.stroke();
    }
    pen.font = fontOf(isFramed);
    pen.fillStyle = `rgba(${WHITE}, ${isFramed ? 1 : 0.8})`;
    pen.fillText(text, (left + right) / 2, (top + bottom) / 2 + 0.5);
  }
}

/** Sends a light down any string, either way, at any pace. */
function launch(strands: Strand[], isMine: boolean): Light {
  const own = strands.flatMap(({ person }, i) => (person.isMe === isMine ? [i] : []));
  const isBack = Math.random() < 0.5;
  return {
    strand: own[Math.floor(Math.random() * own.length)] ?? 0,
    at: isBack ? 1 : 0,
    pace: between(0.09, 0.42),
    isBack,
    rest: between(0, 3.5),
    sway: between(0, 2 * Math.PI),
  };
}

export function lightsFor({ strands }: Picture): Light[] {
  // Some are under way already, so that they don't all leave together.
  return Array.from({ length: Math.min(MOST_LIGHTS, strands.length) }, (_, i) => ({
    ...launch(strands, i < 2),
    at: Math.random(),
    rest: 0,
  }));
}

/** Moves every light a little and draws it. One that arrives rests, then sets out somewhere else. */
export function paintLights(pen: Pen, lights: Light[], { strands, unit }: Picture, now: Point[][], passed: number) {
  pen.lineCap = "round";
  for (const [i, light] of lights.entries()) {
    if (light.rest > 0) {
      light.rest -= passed;
      continue;
    }
    light.sway += passed * (1 + light.pace * 4);
    // They hurry and linger along the way.
    const step = light.pace * (1 + 0.75 * Math.sin(light.sway)) * passed;
    light.at += light.isBack ? -step : step;
    if (light.at < 0 || light.at > 1) {
      lights[i] = launch(strands, i < 2);
      continue;
    }
    const { at, isBack } = light;
    const { isMe, isIn } = strands[light.strand].person;
    const points = now[light.strand];
    const tail = Math.min(1, Math.max(0, at + (isBack ? 1 : -1) * (0.03 + light.pace * 0.22)));
    const glow = Math.min(1, 10 * Math.min(at, 1 - at)) * (isMe || isIn ? 1 : 0.7);
    const color = isBack ? WHITE : YELLOW;
    const width = Math.max(1.4, unit / (isMe ? 200 : 300));
    pen.strokeStyle = `rgba(${color}, ${0.6 * glow})`;
    pen.lineWidth = width;
    trace(pen, points, Math.min(at, tail), Math.max(at, tail));
    dot(pen, along(points, at), width * 2.6, `rgba(${color}, ${0.2 * glow})`);
    dot(pen, along(points, at), width * 1.15, `rgba(${color}, ${glow})`);
  }
}
