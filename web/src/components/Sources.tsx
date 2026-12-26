"use client";

import { type ClipboardEvent, type FormEvent, useState } from "react";
import type { Person } from "@/lib/people";
import { PEOPLE } from "@/lib/people";
import { localToday, type Usage } from "@/lib/usage";

type Props = {
  person: Person;
  /** False on a device that belongs to one family member. */
  canChoose: boolean;
  busy: boolean;
  onPerson: (person: Person) => void;
  onUse: (usages: Usage[]) => void;
};

const WAYS = { computer: "Computer", android: "Android", claude: "Claude app", other: "Any phone" } as const;
type Way = keyof typeof WAYS;

/** The ways to bring in time and tokens when this page can't read them itself. */
export function Sources({ person, canChoose, busy, onPerson, onUse }: Props) {
  const [way, setWay] = useState<Way>("computer");
  const people = Object.keys(PEOPLE) as Person[];
  return (
    <section className="use">
      <h2>Connect what you use</h2>
      {canChoose && (
        <div className="row" role="group" aria-label="Whose use">
          {people.map((p) => (
            <button key={p} className="plain" aria-pressed={p === person} onClick={() => onPerson(p)}>
              {PEOPLE[p]}
            </button>
          ))}
        </div>
      )}
      <div className="row" role="group" aria-label="Where">
        {(Object.keys(WAYS) as Way[]).map((w) => (
          <button key={w} className="plain" aria-pressed={w === way} onClick={() => setWay(w)}>
            {WAYS[w]}
          </button>
        ))}
      </div>
      {way === "computer" && (
        <Pass
          key={person}
          person={person}
          action="Get the command"
          make={(pass) => `npx ${location.origin}/meter.tgz ${pass}`}
        >
          Seabe’s helper finds the AI tools on your computer, reads how many tokens each one used,
          and pays the pot for every token as you go. It never reads your chats. Paste the command
          into a terminal, on a computer with Node.js.
        </Pass>
      )}
      {way === "android" && (
        <>
          <p>
            The Seabe app reads the time in every app on the phone, and counts tokens in AI chat
            apps. Install it on the phone, then open the family link there.
          </p>
          <p>
            <a href="/seabe.apk" download>
              Download Seabe for Android
            </a>
          </p>
          <Pass key={person} person={person} action="Get the family link" make={(pass) => `${location.origin}/#join=${pass}`} />
        </>
      )}
      {way === "claude" && (
        <Pass key={person} person={person} action="Get the address" make={(pass) => `${location.origin}/api/mcp/${pass}`}>
          Add this address as a custom connector in Claude’s settings. Then tell Claude “count this
          chat in Seabe”, or ask what your family owns. Claude estimates its own tokens, because it
          can’t see the exact number.
        </Pass>
      )}
      {way === "other" && <Share busy={busy} onUse={onUse} />}
    </section>
  );
}

type PassProps = { person: Person; action: string; make: (pass: string) => string; children?: React.ReactNode };

function Pass({ person, action, make, children }: PassProps) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function get() {
    const response = await fetch("/api/pass", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ person }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok) setText(make(body.pass));
    else setError(body.error ?? "That didn’t work. Please try again.");
  }

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
  }

  return (
    <>
      {children && <p>{children}</p>}
      {text ? (
        <div className="copy">
          <code tabIndex={0}>{text}</code>
          <button onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
          <p className="quiet">
            This is for {person === "you" ? "you" : PEOPLE[person]} alone. Don’t share it with anyone
            else.
          </p>
        </div>
      ) : (
        <div>
          <button onClick={() => void get()}>{action}</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

/** Shrinks a screenshot so that it uploads quickly. Returns base64. */
async function toJpeg(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

function Share({ busy, onUse }: Pick<Props, "busy" | "onUse">) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");

  async function read(shared: { text: string } | { image: string }) {
    setReading(true);
    setError("");
    try {
      const response = await fetch("/api/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ shared, today: localToday() }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (!body.ok) throw new Error(body.reason);
      onUse(body.usages.slice(0, 5));
    } catch (e) {
      setError((e as Error).message || "That didn’t work. Please try again.");
    }
    setReading(false);
  }

  async function picture(file: Blob | undefined | null) {
    if (file) await read({ image: await toJpeg(file) });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void read({ text: String(new FormData(event.currentTarget).get("text")) });
  }

  function paste(event: ClipboardEvent) {
    const file = [...event.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    void picture(file);
  }

  return (
    <form className="share" onSubmit={submit} onPaste={paste}>
      <label htmlFor="text">Type what you used in one day, or paste a picture of it</label>
      <textarea id="text" name="text" rows={3} required placeholder="WhatsApp 1h 20m, Twitch 45m" />
      <div className="row">
        <button disabled={busy || reading}>{reading ? "Reading…" : "Read it"}</button>
        <label className="file">
          Choose a picture
          <input
            type="file"
            accept="image/*"
            className="sr"
            disabled={busy || reading}
            onChange={(e) => void picture(e.target.files?.[0])}
          />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
