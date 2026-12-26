"use client";

import { type ClipboardEvent, type FormEvent, useEffect, useState } from "react";
import { when } from "@/lib/format";
import type { Connected, KeyKind } from "@/lib/keys";
import { PEOPLE, type Person } from "@/lib/people";
import { localToday, type Usage } from "@/lib/usage";

type Props = {
  person: Person;
  /** False on a device that belongs to one family member. */
  canChoose: boolean;
  busy: boolean;
  onPerson: (person: Person) => void;
  onUse: (usages: Usage[]) => void;
};

const WAYS = { computer: "Computer", browser: "Browser", android: "Android", claude: "Claude app", other: "Any phone" } as const;
type Way = keyof typeof WAYS;

/** The ways to bring in time and tokens when this page can't read them itself. */
export function Sources({ person, canChoose, busy, onPerson, onUse }: Props) {
  const [way, setWay] = useState<Way>("computer");
  const [made, setMade] = useState(0);
  const onMade = () => setMade((n) => n + 1);
  const people = Object.keys(PEOPLE) as Person[];
  return (
    <section className="use sources">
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
        <Connect
          {...{ person, onMade }}
          key={`computer-${person}`}
          kind="computer"
          name="Computer"
          action="Get the command"
          make={(key) => `npx ${location.origin}/meter.tgz ${location.origin} ${key}`}
        >
          Seabe’s helper reads how many tokens the AI tools on your computer used, and pays the pot
          for each one as you go. On a Mac it also sees your time in apps, on the Mac and on your
          iPhone. It never reads your chats. Paste the command into a terminal, on a computer with
          Node.js.
        </Connect>
      )}
      {way === "browser" && <Browser {...{ person, onMade }} key={`browser-${person}`} />}
      {way === "android" && (
        <>
          <p>
            The Seabe app reads the time in every app on the phone, and counts tokens in AI chats. It
            reports by itself about once an hour.
          </p>
          <ol>
            <li>
              On the phone,{" "}
              <a href="/seabe.apk" download>
                download Seabe
              </a>{" "}
              and open the file to install it.
            </li>
            <li>Get the family link here, and paste it on the first page of the app.</li>
          </ol>
          <Connect
            {...{ person, onMade }}
            key={`android-${person}`}
            kind="member"
            name="Android phone"
            action="Get the family link"
            make={(key) => `${location.origin}/#join=${key}`}
          />
        </>
      )}
      {way === "claude" && (
        <Connect
          {...{ person, onMade }}
          key={`claude-${person}`}
          kind="source"
          name="Claude app"
          action="Get the address"
          make={(key) => `${location.origin}/api/mcp/${key}`}
        >
          Add this address as a custom connector in Claude’s settings. Then tell Claude “count this
          chat in Seabe”. Claude estimates its own tokens, because it can’t see the exact number.
        </Connect>
      )}
      {way === "other" && <Share busy={busy} onUse={onUse} />}
      <ConnectedList person={person} version={made} />
    </section>
  );
}

type ConnectProps = {
  person: Person;
  kind: KeyKind;
  name: string;
  action: string;
  make: (key: string) => string;
  onMade: () => void;
  children?: React.ReactNode;
};

function Connect({ person, kind, name, action, make, onMade, children }: ConnectProps) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function get() {
    const response = await fetch("/api/keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ person, kind, name }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok) {
      setText(make(body.key));
      onMade();
    } else setError(body.error ?? "That didn’t work. Please try again.");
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
            {kind === "member"
              ? "Whoever opens this link is signed in as this person, so don’t share it with anyone else."
              : "It can only report use. It can’t see the pot, the amounts or your family, and you can switch it off below."}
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

/** The add-on puts a mark on our page, so the page knows that it is there. */
function Browser({ person, onMade }: Pick<ConnectProps, "person" | "onMade">) {
  const [has, setHas] = useState(false);
  const [state, setState] = useState<"" | "connecting" | "connected" | "failed">("");
  useEffect(() => setHas(document.documentElement.dataset.seabeBrowser === "1"), []);

  async function connect() {
    setState("connecting");
    const response = await fetch("/api/keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ person, kind: "source", name: "Browser" }),
    });
    if (!response.ok) return setState("failed");
    window.postMessage({ seabeKey: (await response.json()).key }, location.origin);
    setState("connected");
    onMade();
  }

  return (
    <>
      <p>
        Seabe’s add-on times the websites you use, and counts tokens in AI chats you allow. It sends
        the name of the site and the number, never the page or the chat.
      </p>
      {has ? (
        <div>
          <button disabled={state === "connecting" || state === "connected"} onClick={() => void connect()}>
            {state === "connected" ? "This browser is connected" : "Connect this browser"}
          </button>
        </div>
      ) : (
        <ol>
          <li>
            <a href="/seabe-browser.zip" download>
              Download the add-on
            </a>{" "}
            and unzip it.
          </li>
          <li>Open chrome://extensions and switch on Developer mode.</li>
          <li>Press Load unpacked and choose the folder. Then reload this page.</li>
        </ol>
      )}
      {state === "failed" && <p className="error" role="alert">That didn’t work. Please try again.</p>}
    </>
  );
}

type ConnectedListProps = { person: Person; version: number };

/** Everything one person connected, each with its own switch. */
function ConnectedList({ person, version }: ConnectedListProps) {
  const [list, setList] = useState<Connected[]>([]);

  useEffect(() => {
    let current = true;
    setList([]);
    fetch(`/api/keys?${new URLSearchParams({ person })}`)
      .then((r) => (r.ok ? r.json() : { connected: [] }))
      .then(({ connected }) => current && setList(connected))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [person, version]);

  async function off(device: string) {
    const response = await fetch("/api/keys", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ person, device }),
    });
    if (response.ok) setList((await response.json()).connected);
  }

  const on = list.filter((c) => !c.off);
  if (on.length === 0) return null;
  return (
    <div className="day">
      <h3>Connected</h3>
      <ul>
        {on.map((c) => (
          <li key={c.device}>
            <span>
              <strong>{c.name}</strong> since {when(c.since)}
            </span>
            <button className="plain" onClick={() => void off(c.device)}>
              Switch off
            </button>
          </li>
        ))}
      </ul>
    </div>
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
