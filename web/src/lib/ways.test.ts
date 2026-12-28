import assert from "node:assert/strict";
import { test } from "node:test";
import { cheapest, type WayNow } from "./ways";

const now = (more: Partial<WayNow> & Pick<WayNow, "way">): WayNow => ({ taken: 0, message: 0, seconds: 30, how: "", ...more });

test("without an AI, the cheapest way that is in time is taken", () => {
  const cctp = now({ way: "cctp", taken: 0.0003 });
  const layerzero = now({ way: "layerzero", message: 0.17, seconds: 70 });
  const axelar = now({ way: "axelar", seconds: 1300 });
  assert.equal(cheapest([axelar, layerzero, cctp], 100).way, "cctp");
  assert.equal(cheapest([axelar, layerzero], 100).way, "layerzero");
  assert.equal(cheapest([axelar, now({ way: "layerzero", message: null, seconds: null })], 100).way, "axelar");
});
