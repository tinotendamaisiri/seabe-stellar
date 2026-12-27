"use client";

import { useEffect, useState } from "react";
import { QrCode } from "./QrCode";

/** What a worker shows their clients: a code to scan, and the same thing as a link. */
export function TipCode({ address, name }: { address: string; name: string }) {
  const [link, setLink] = useState("");
  const [canShare, setCanShare] = useState(false);
  const [isCopied, setCopied] = useState(false);
  useEffect(() => {
    setLink(`${location.origin}/t/${address}`);
    setCanShare("share" in navigator);
  }, [address]);

  async function copy() {
    await navigator.clipboard.writeText(link);
    setCopied(true);
  }
  // Closing the phone's share sheet counts as an error there, but nothing went wrong.
  const share = () => navigator.share({ title: `Tip ${name}`, url: link }).catch(() => undefined);

  return (
    <div className="code">
      {link && <QrCode text={link} label={`Code to tip ${name}`} />}
      <a href={link} target="_blank">
        Open your tip page
      </a>
      <div className="row">
        <button type="button" onClick={copy}>
          {isCopied ? "Copied" : "Copy link"}
        </button>
        {canShare && (
          <button type="button" className="plain" onClick={share}>
            Share
          </button>
        )}
      </div>
    </div>
  );
}
