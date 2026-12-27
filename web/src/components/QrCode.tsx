"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function QrCode({ text, label }: { text: string; label: string }) {
  const [image, setImage] = useState("");
  useEffect(() => {
    const color = { dark: "#0f0f0f", light: "#ffffff" };
    QRCode.toDataURL(text, { margin: 2, width: 360, color }).then(setImage);
  }, [text]);
  // The picture is made on the spot, so there is nothing for an image server to do.
  return image ? <img className="qr" src={image} alt={label} width={180} height={180} /> : null;
}
