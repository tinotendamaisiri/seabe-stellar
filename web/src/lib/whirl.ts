/** The picture of a meeting: a point for every person, and strings that spiral from each into the pool. */

export type Group = {
  /** How many people stand here. One agent may speak for a whole group. */
  count: number;
  isMe: boolean;
  /** Their money is for the leading share. */
  isIn: boolean;
  isTalking: boolean;
};

export type Spot = Group & Lot & { group: number };
type Pen = CanvasRenderingContext2D;
/** One string: how far it turns on its way, and how soon it starts turning. */
export type Strand = { spot: Spot; turn: number; bend: number };
/** A hand in the strings: where it is, and how hard it pushes. Let go, the push swings out like a spring. */
export type Hand = { x: number; y: number; push: number; speed: number; isDown: boolean };
/** A light on its way along a string, which it knows by its number. */
export type Light = { strand: number; at: number; pace: number; isBack: boolean; rest: number; sway: number };

const [YELLOW, WHITE, INK] = ["253, 218, 36", "255, 255, 255", "15, 15, 15"];
/** The opening in the middle, and the band where people stand, as parts of half the picture's width. */
const OPENING = 0.29;
const [NEAREST, FARTHEST] = [0.52, 0.97];
const MY_FAR = 0.9;
/** With few people everyone gets more strings, so that the whirl stays full. */
const FULL = 190;
const MOST_LIGHTS = 110;
/** How many places are tried for each person. The one with the most room wins, so nobody stands close. */
const tries = (count: number) => Math.max(24, Math.round(600 / count));

const between = (low: number, high: number) => low + Math.random() * (high - low);

/** Where someone stands: how far from the middle, in parts of half the picture, and in which direction.
 * It is drawn by lot, so no two evenings look the same. */
export type Lot = { angle: number; far: number; size: number; late: number };

/** Scatters people around the pool. The first place is for the person watching, at the bottom. */
export function scatter(count: number): Lot[] {
  const lots: Lot[] = [{ angle: Math.PI / 2, far: MY_FAR, size: 1, late: 0 }];
  const spread = (a: Lot, b: Lot) => {
    const apart = Math.sqrt(a.far ** 2 + b.far ** 2 - 2 * a.far * b.far * Math.cos(a.angle - b.angle));
    return b === lots[0] ? apart - 0.09 : apart;
  };
  while (lots.length < count) {
    let [best, room] = [lots[0], -Infinity];
    for (let i = 0; i < tries(count); i++) {
      const far = Math.sqrt(between(NEAREST ** 2, FARTHEST ** 2));
      const lot = { angle: between(0, 2 * Math.PI), far, size: between(0.7, 1.25), late: between(0, 0.45) };
      const free = Math.min(...lots.map((other) => spread(lot, other)));
      if (free > room) [best, room] = [lot, free];
    }
    lots.push(best);
  }
  return lots;
}

/** Puts the groups on the places. Everyone in a group stands somewhere else. */
export function spotsOf(groups: Group[], lots: Lot[]): Spot[] {
  const people = groups.flatMap((group, i) =>
    Array.from({ length: Math.max(1, group.count) }, () => ({ ...group, group: i })),
  );
  const me = people.findIndex((person) => person.isMe);
  if (me > 0) people.unshift(...people.splice(me, 1));
  return people.map((person, i) => ({ ...person, ...lots[i] }));
}

/** How the strings of one person run: turn and bend for each. */
export type Course = { turn: number; bend: number }[];

export function coursesFor(count: number): Course[] {
  const each = Math.max(2, Math.min(18, Math.round(FULL / Math.max(1, count))));
  return Array.from({ length: count }, () =>
    Array.from({ length: each }, () => ({ turn: between(0.4, 1.1) * Math.PI, bend: between(1.3, 2.3) })),
  );
}

export const strandsOf = (spots: Spot[], courses: Course[]): Strand[] =>
  spots.flatMap((spot, i) => courses[i].map((course) => ({ spot, ...course })));

export const restingHand = (): Hand => ({ x: 0, y: 0, push: 0, speed: 0, isDown: false });

/** Moves the push on by some seconds. Says whether the strings still move. */
export function swing(hand: Hand, passed: number): boolean {
  const goal = hand.isDown ? 1 : 0;
  hand.speed += ((goal - hand.push) * 130 - hand.speed * 9) * passed;
  hand.push += hand.speed * passed;
  return hand.isDown || Math.abs(hand.push) > 0.004 || Math.abs(hand.speed) > 0.02;
}

/** The place of a person in the picture. */
const placeOf = ({ angle, far }: Spot, half: number): [number, number] => [
  half + far * half * Math.cos(angle),
  half + far * half * Math.sin(angle),
];

/** The person at this point of the picture, or -1. Fingers are wide, so the nearest one counts. */
export function whoIsAt(spots: Spot[], x: number, y: number, size: number, reach: number): number {
  const away = spots.map((spot) => {
    const [a, b] = placeOf(spot, size / 2);
    return Math.hypot(a - x, b - y) - (spot.isMe ? size / 50 : 0);
  });
  const nearest = away.indexOf(Math.min(...away));
  return away[nearest] <= reach ? nearest : -1;
}

/** A place on a string, from 0 at the person to 1 at the pool. Strings reach the pool from the side. */
function along({ spot, turn, bend }: Strand, at: number, half: number, hand?: Hand): [number, number] {
  const far = half * (spot.far - (spot.far - OPENING) * at);
  const angle = spot.angle + turn * at ** bend;
  const [x, y] = [half + far * Math.cos(angle), half + far * Math.sin(angle)];
  if (!hand?.push) return [x, y];
  // Both ends are tied down. In between, the string gives way to the hand.
  const [dx, dy] = [x - hand.x, y - hand.y];
  const away = Math.hypot(dx, dy) || 1;
  const reach = half * 0.42;
  if (away > reach) return [x, y];
  const give = (1 - away / reach) ** 2 * half * 0.26 * hand.push * Math.min(1, 4 * at, 4 * (1 - at));
  return [x + (dx / away) * give, y + (dy / away) * give];
}

function trace(pen: Pen, strand: Strand, from: number, to: number, half: number, hand?: Hand) {
  const steps = Math.max(2, Math.ceil((to - from) * 40));
  pen.beginPath();
  for (let i = 0; i <= steps; i++) pen.lineTo(...along(strand, from + ((to - from) * i) / steps, half, hand));
  pen.stroke();
}

type Look = {
  /** From 0 to 1 while the strings are being wound. */
  grown: number;
  hand: Hand;
  /** The number of the person someone points at, or -1. */
  chosen: number;
};

/** The people and their strings. */
export function paintStrings(pen: Pen, strands: Strand[], spots: Spot[], size: number, { grown, hand, chosen }: Look) {
  const half = size / 2;
  pen.clearRect(0, 0, size, size);
  pen.lineCap = "round";
  const isCrowd = spots.length > 120;
  const above = ({ spot }: Strand) => (spot === spots[chosen] ? 2 : Number(spot.isMe));
  for (const strand of [...strands].sort((a, b) => above(a) - above(b))) {
    const { isMe, isIn, isTalking } = strand.spot;
    const isChosen = strand.spot === spots[chosen];
    const others = (isCrowd ? 0.7 : 1) * (chosen >= 0 ? 0.55 : 1);
    const strength = isMe || isChosen ? 1 : (isTalking ? 0.85 : isIn ? 0.58 : 0.26) * others;
    pen.strokeStyle = `rgba(${isMe || (isIn && !isChosen) ? YELLOW : WHITE}, ${strength})`;
    pen.lineWidth = Math.max(0.6, size / (isMe || isChosen ? (spots.length > 40 ? 330 : 520) : 850));
    // Everyone winds their string in their own time.
    const own = Math.min(1, Math.max(0, (grown - strand.spot.late) / (1 - strand.spot.late)));
    if (own > 0) trace(pen, strand, 0, own, half, hand);
  }
  const radius = Math.max(1.3, size * Math.min(0.0085, 0.05 / Math.sqrt(spots.length)));
  for (const spot of spots) {
    const [x, y] = placeOf(spot, half);
    if (spot.isMe) {
      dot(pen, x, y, size / 34, `rgba(${YELLOW}, 0.28)`);
      dot(pen, x, y, size / 52, `rgb(${INK})`);
      dot(pen, x, y, size / 62, `rgb(${YELLOW})`);
    } else {
      const isChosen = spot === spots[chosen];
      const own = isChosen ? size / 75 : radius * spot.size * (spot.isTalking ? 1.3 : 1);
      if (isChosen) dot(pen, x, y, size / 34, `rgba(${WHITE}, 0.25)`);
      dot(pen, x, y, own * 1.7, `rgb(${INK})`);
      dot(pen, x, y, own, `rgba(${WHITE}, ${isChosen || spot.isIn || spot.isTalking ? 1 : 0.55})`);
    }
  }
}

function dot(pen: Pen, x: number, y: number, radius: number, color: string) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.arc(x, y, radius, 0, 2 * Math.PI);
  pen.fill();
}

/** Sends a light down any string, either way, at any pace. */
function launch(strands: Strand[], isMine: boolean): Light {
  const own = strands.flatMap(({ spot }, i) => (spot.isMe === isMine ? [i] : []));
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

export function lightsFor(strands: Strand[]): Light[] {
  const count = Math.min(MOST_LIGHTS, strands.length);
  // Some are under way already, so that they don't all leave together.
  return Array.from({ length: count }, (_, i) => ({ ...launch(strands, i < 3), at: Math.random(), rest: 0 }));
}

/** Moves every light a little and draws it. One that arrives rests, then sets out somewhere else. */
export function paintLights(pen: Pen, lights: Light[], strands: Strand[], size: number, passed: number, hand: Hand) {
  const half = size / 2;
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
      lights[i] = launch(strands, i < 3);
      continue;
    }
    const { at, isBack } = light;
    const strand = strands[light.strand];
    const { isMe, isIn } = strand.spot;
    const tail = Math.min(1, Math.max(0, at + (isBack ? 1 : -1) * (0.03 + light.pace * 0.22)));
    const glow = Math.min(1, 10 * Math.min(at, 1 - at)) * (isMe || isIn ? 1 : 0.6);
    const color = isBack ? WHITE : YELLOW;
    const width = size / (isMe ? 200 : 330);
    pen.strokeStyle = `rgba(${color}, ${0.5 * glow})`;
    pen.lineWidth = width;
    trace(pen, strand, Math.min(at, tail), Math.max(at, tail), half, hand);
    const [x, y] = along(strand, at, half, hand);
    dot(pen, x, y, width * 2.6, `rgba(${color}, ${0.18 * glow})`);
    dot(pen, x, y, width * 1.15, `rgba(${color}, ${glow})`);
  }
}
