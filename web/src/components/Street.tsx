"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { acceptPhoneLink, call, heldHere } from "@/lib/device";
import { server } from "@/lib/network";
import { transfersTo } from "@/lib/payments";
import { readSteps } from "@/lib/steps";
import type { StreetView } from "@/lib/types";
import { AddWorker } from "./AddWorker";
import { follow, fromMinutes, Meeting, type Progress } from "./Meeting";
import { useTask } from "./useTask";
import { WorkerCard } from "./WorkerCard";

/** How often the page asks Stellar itself, not our server, for new payments. */
const WATCH_MS = 6000;

/** One street: who works there, what they were tipped, and their agents' meetings. */
export function Street({ id }: { id: string }) {
  const [street, setStreet] = useState<StreetView>();
  const [mine, setMine] = useState<string[]>([]);
  const [isAdding, setAdding] = useState(false);
  const [tonight, setTonight] = useState<Progress[]>([]);
  const { busy, error, run } = useTask();
  const [failed, setFailed] = useState("");

  const refresh = useCallback(async () => {
    try {
      setStreet(await call<StreetView>(`streets/${id}`));
      setMine(heldHere());
      setFailed("");
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    acceptPhoneLink();
    if (new URLSearchParams(location.search).has("add")) setAdding(true);
    refresh();
    // Someone may have joined or met while this page was in the background.
    const onReturn = () => document.hidden || refresh();
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [refresh]);

  useEffect(() => {
    if (!street || street.workers.length === 0) return;
    const { ledger, workers } = street;
    const addresses = workers.map((w) => w.address);
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const { sequence } = await server.getLatestLedger();
      if (sequence <= ledger) return;
      const paid = await transfersTo(addresses, ledger + 1, sequence);
      if (paid.length > 0) await refresh();
    }, WATCH_MS);
    return () => clearInterval(timer);
  }, [street, refresh]);

  /** So that one visitor can fill a whole day. Every tip is a payment of its own. */
  const sendClients = () =>
    run("Clients are paying…", async () => {
      const { workers } = street!;
      const tips = workers.map(({ address }) =>
        call("tips", "POST", { workers: [address], dollars: Math.round(100 + Math.random() * 300) / 100 }),
      );
      await Promise.all(tips);
      await refresh();
    });

  const endDay = () =>
    run("The agents are meeting…", async () => {
      let progress: Progress[] = [];
      setTonight(progress);
      const reply = await fetch(`/api/streets/${id}/day`, { method: "POST" });
      for await (const step of readSteps(reply)) {
        progress = follow(progress, step);
        setTonight(progress);
      }
      await refresh();
    });

  if (!street) {
    return failed ? (
      <p className="page error" role="alert">{failed}</p>
    ) : (
      <p className="page working" role="status">Walking down the street…</p>
    );
  }

  const { workers, meetings, minimum, rates } = street;
  const tipped = workers.filter((w) => w.tips > 0);
  const live = new Set(tonight.map((p) => p.id));
  const past = meetings.filter((m) => !live.has(m.id));

  return (
    <>
      <section className="day">
        <div className="head">
          <h1>
            {placesOf(street) || "An empty street"}{" "}
            <span className="soft">{workers.length > 0 && `${workers.length} at work`}</span>
          </h1>
          <div className="row">
            <button className="plain" onClick={() => setAdding(!isAdding)} aria-expanded={isAdding}>
              Add someone
            </button>
            {workers.length > 0 && (
              <button className="plain" onClick={sendClients} disabled={busy !== null}>
                Tip everyone
              </button>
            )}
            {workers.length > 0 && (
              <Link className="button plain" href={`/s/${id}/till`}>
                Card machine
              </Link>
            )}
          </div>
        </div>
        {isAdding && (
          <AddWorker
            street={id}
            onAdded={async () => {
              await refresh();
              setAdding(false);
            }}
          />
        )}
        <ul className="workers">
          {workers.map((worker) => (
            <WorkerCard
              key={worker.address}
              street={id}
              worker={worker}
              rates={rates}
              isMine={mine.includes(worker.address)}
              onChange={refresh}
            />
          ))}
        </ul>
        {failed && <p className="error" role="alert">{failed}</p>}
      </section>

      <section className="night">
        <div className="head">
          <div>
            <h2>When the day ends</h2>
            <p>{outlook(workers.length, tipped.length, minimum)}</p>
          </div>
          <button onClick={endDay} disabled={busy !== null || tipped.length === 0}>
            End the day
          </button>
        </div>
        {busy && !busy.startsWith("Clients") && tonight.length === 0 && <p className="working" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {tonight.map((progress) => (
          <Meeting
            key={progress.id}
            progress={progress}
            record={meetings.find((m) => m.id === progress.id)}
          />
        ))}
        {past.map((meeting, i) => (
          // With nothing new to do here, the last meeting is what there is to see.
          <details key={meeting.id} open={i === 0 && tipped.length === 0 && tonight.length === 0}>
            <summary>{fromMinutes(meeting).title}</summary>
            <Meeting progress={fromMinutes(meeting)} record={meeting} />
          </details>
        ))}
      </section>
    </>
  );
}

function placesOf({ workers }: StreetView): string {
  const cities = [...new Set(workers.map(({ place }) => place.city || place.country))];
  const blocks = new Set(workers.map(({ place }) => place.block));
  const [first] = workers;
  if (cities.length === 1 && blocks.size === 1 && first.place.block) {
    return `${first.place.block}, ${cities[0]}`;
  }
  return cities.length > 2
    ? `${cities.slice(0, -1).join(", ")} and ${cities.at(-1)}`
    : cities.join(" and ");
}

function outlook(workers: number, tipped: number, minimum: number): string {
  if (workers === 0) return "Add the first person who works here.";
  if (tipped === 0) return "Nobody has new tips. Tip someone first, with their code or by card.";
  if (tipped === 1) return "Only one person has new tips, so their agent has nobody to meet yet.";
  return `${tipped} people have new tips. The broker takes no order under $${minimum}, so their agents need each other.`;
}
