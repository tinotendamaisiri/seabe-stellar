import assert from "node:assert/strict";
import { test } from "node:test";
import { type Brief, whatRan } from "./agent";

const ran = (model: string | undefined, ...ids: string[]) =>
  whatRan({ worker: { model }, ran: new Set(ids) } as unknown as Brief);

test("a person is told which AI ran their agent, also when another one stepped in", () => {
  const [glm, deepseek] = ["zai/glm-5.4", "deepseek/deepseek-v4.1-flash"];
  assert.equal(ran(undefined, deepseek), "DeepSeek V4.1 Flash");
  assert.equal(ran(glm, glm), "GLM 5.4");
  assert.equal(ran(glm, deepseek), "DeepSeek V4.1 Flash, because GLM 5.4 didn’t answer");
  assert.equal(ran(glm, glm, deepseek), "GLM 5.4, with DeepSeek V4.1 Flash where GLM 5.4 didn’t answer");
});
