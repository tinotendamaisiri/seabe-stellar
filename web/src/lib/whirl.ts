/** The picture of a meeting: a point for every person, and strings that spiral from each into the pool. */

export type Group = {
  /** How many people stand here. One agent may speak for a whole group. */
  count: number;
  isMe: boolean;
  /** Their money is for the leading share. */
  isIn: boolean;
  isTalking: boolean;
};

type Spot = Group & { angle: number };
type Pen = CanvasRenderingContext2D;
/** Which strings to draw: where one starts, how far it turns, and how it looks. */
type Strand = { spot: Spot; turn: number };

const [YELLOW, WHITE, INK] = ["253, 218, 36", "255, 255, 255", "15, 15, 15"];
/** The opening in the middle, and the circle of people, as parts of half the picture's width. */
export const OPENING = 0.3;
const RIM = 0.9;
/** With few people everyone gets more strings, so that the whirl stays full. */
const FULL = 190;
const [LEAST_TURN, MOST_TURN] = [0.5 * Math.PI, 0.95 * Math.PI];
const MOST_LIGHTS = 150;
/** Seconds a light takes along its string. */
const TRIP = 4.2;

/** Gives everyone a point on the circle, with the person watching at the bottom. */
export function spotsOf(groups: Group[]): Spot[] {
  const people = groups.flatMap((group) => Array.from({ length: Math.max(1, group.count) }, () => group));
  const me = Math.max(0, people.findIndex((person) => person.isMe));
  return people.map((person, i) => ({ ...person, angle: Math.PI / 2 + ((i - me) / people.length) * 2 * Math.PI }));
}

export function strandsOf(spots: Spot[]): Strand[] {
  const each = Math.max(2, Math.min(24, Math.round(FULL / Math.max(1, spots.length))));
  return spots.flatMap((spot) =>
    Array.from({ length: each }, (_, i) => ({ spot, turn: LEAST_TURN + (i / (each - 1)) * (MOST_TURN - LEAST_TURN) })),
  );
}

/** A place on a string, from 0 at the person to 1 at the pool. Strings reach the pool from the side. */
function along({ spot, turn }: Strand, at: number, half: number): [number, number] {
  const far = half * (RIM - (RIM - OPENING) * at);
  const angle = spot.angle + turn * at ** 1.7;
  return [half + far * Math.cos(angle), half + far * Math.sin(angle)];
}

function trace(pen: Pen, strand: Strand, from: number, to: number, half: number) {
  const steps = Math.max(2, Math.ceil((to - from) * 40));
  pen.beginPath();
  for (let i = 0; i <= steps; i++) pen.lineTo(...along(strand, from + ((to - from) * i) / steps, half));
  pen.stroke();
}

/** Everything that stands still. `grown` goes from 0 to 1 while the strings are being wound. */
export function paintStrings(pen: Pen, strands: Strand[], spots: Spot[], size: number, grown = 1) {
  const half = size / 2;
  pen.clearRect(0, 0, size, size);
  pen.lineCap = "round";
  const isCrowd = spots.length > 120;
  for (const strand of [...strands].sort((a, b) => Number(a.spot.isMe) - Number(b.spot.isMe))) {
    const { isMe, isIn, isTalking } = strand.spot;
    const strength = (isMe ? 1 : isTalking ? 0.85 : isIn ? 0.58 : 0.26) * (isCrowd && !isMe ? 0.7 : 1);
    pen.strokeStyle = `rgba(${isIn || isMe ? YELLOW : WHITE}, ${strength})`;
    pen.lineWidth = Math.max(0.6, size / (isMe ? 330 : 850));
    if (grown > 0) trace(pen, strand, 0, grown, half);
  }
  // Points never touch their neighbours, however many people there are.
  const room = (2 * Math.PI * RIM * half) / spots.length;
  const radius = Math.max(1.2, Math.min(size / 105, room * 0.3));
  for (const spot of spots) {
    const [x, y] = [half + RIM * half * Math.cos(spot.angle), half + RIM * half * Math.sin(spot.angle)];
    if (spot.isMe) {
      dot(pen, x, y, size / 34, `rgba(${YELLOW}, 0.28)`);
      dot(pen, x, y, size / 52, `rgb(${INK})`);
      dot(pen, x, y, size / 62, `rgb(${YELLOW})`);
    } else {
      dot(pen, x, y, spot.isTalking ? radius * 1.3 : radius, `rgba(${WHITE}, ${spot.isIn || spot.isTalking ? 1 : 0.55})`);
    }
  }
}

function dot(pen: Pen, x: number, y: number, radius: number, color: string) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.arc(x, y, radius, 0, 2 * Math.PI);
  pen.fill();
}

/** Lights that run along the strings, some to the pool and some back to the people. */
export function paintLights(pen: Pen, strands: Strand[], size: number, seconds: number) {
  const half = size / 2;
  const mine = strands.filter(({ spot }) => spot.isMe).slice(0, 6);
  const others = strands.filter(({ spot }) => !spot.isMe);
  const skip = Math.max(1, Math.ceil(others.length / MOST_LIGHTS));
  pen.lineCap = "round";
  for (const [i, strand] of [...others.filter((_, i) => i % skip === 0), ...mine].entries()) {
    // Every string keeps its own beat, so that the lights never move in step.
    const beat = (i * 0.618034) % 1;
    const trip = (seconds / (TRIP * (0.8 + beat * 0.5)) + beat * 7) % 1;
    const isBack = i % 2 === 1;
    const at = isBack ? 1 - trip : trip;
    const tail = isBack ? Math.min(1, at + 0.09) : Math.max(0, at - 0.09);
    const glow = Math.min(1, 8 * Math.min(trip, 1 - trip)) * (strand.spot.isMe || strand.spot.isIn ? 1 : 0.6);
    const color = isBack ? WHITE : YELLOW;
    const width = size / (strand.spot.isMe ? 200 : 330);
    pen.strokeStyle = `rgba(${color}, ${0.5 * glow})`;
    pen.lineWidth = width;
    trace(pen, strand, Math.min(at, tail), Math.max(at, tail), half);
    const [x, y] = along(strand, at, half);
    dot(pen, x, y, width * 2.6, `rgba(${color}, ${0.18 * glow})`);
    dot(pen, x, y, width * 1.15, `rgba(${color}, ${glow})`);
  }
}
