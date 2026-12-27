"use client";

import { useEffect, useRef } from "react";

/**
 * The worker's hand and the agent's, over a slow ring of light. They stay in
 * place while the words pass behind them, close in on each other as the page
 * moves on, and let go before the form.
 */
export function Reach() {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const screen = innerHeight;
      const form = document.getElementById("try")?.getBoundingClientRect().top ?? 0;
      const close = Math.min(1, scrollY / (screen * 0.6));
      const leave = Math.min(1, Math.max(0, 1 - (form - screen * 0.35) / (screen * 0.6)));
      stage.current?.style.setProperty("--close", close.toFixed(3));
      stage.current?.style.setProperty("--leave", leave.toFixed(3));
    };
    const ask = () => {
      frame ||= requestAnimationFrame(draw);
    };
    draw();
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", ask);
      removeEventListener("resize", ask);
    };
  }, []);
  return (
    <div className="hands" ref={stage} aria-hidden="true">
      <div className="hand human">
        <img src="/human.webp" alt="" width={1524} height={449} />
      </div>
      <div className="hand robot">
        <img src="/robot.webp" alt="" width={1502} height={557} />
      </div>
    </div>
  );
}
