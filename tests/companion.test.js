import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startBridge, validatePayload } from "../companion/server.js";
import { generateWithModel } from "../companion/model.js";
import { aiProvider, companionRequest, parseModelResult } from "../core.js";

const origin = `chrome-extension://${"a".repeat(32)}`;
const model = { id: "fixture-model", name: "Fixture model" };
const payload = { task: "score", resume: "Synthetic C# resume", job: { title: "Engineer", description: "C# experience" } };
const score = { score: 75, summary: "Supported fit", strengths: ["C#"], gaps: [] };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function bridgeFor(t, generate = async () => score, options = {}) {
  const bridge = await startBridge({ origin, model, generate, port: 0, ...options });
  t.after(() => bridge.stop());
  return bridge;
}

function request(bridge, path = "/status", options = {}) {
  return fetch(`http://127.0.0.1:${bridge.port}${path}`, {
    ...options,
    headers: {
      Origin: origin, Authorization: `Bearer ${bridge.token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });
}

test("companion provider defaults new profiles to VS Code without migrating old Ollama profiles", () => {
  assert.equal(aiProvider({}), "vscode");
  assert.equal(aiProvider({ resume: "Previously saved" }), "ollama");
  assert.equal(aiProvider({ provider: "vscode", model: "old-model" }), "vscode");
});

test("browser bridge client requires a token, targets fixed loopback and surfaces errors", async () => {
  const token = "b".repeat(64);
  let called = false;
  await assert.rejects(companionRequest("/status", "", null, async () => { called = true; }), /pairing token/);
  assert.equal(called, false);
  assert.deepEqual(await companionRequest("/status", token, null, async (url, options) => {
    assert.equal(url, "http://127.0.0.1:43127/status");
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.equal(options.redirect, "error");
    return { ok: true, json: async () => ({ model }) };
  }), { model });
  await assert.rejects(companionRequest("/status", token, null, async () =>
    ({ ok: false, status: 401, json: async () => ({ error: "Token expired" }) })), /401: Token expired/);
  await assert.rejects(companionRequest("/status", token, null, async () => {
    throw new Error("offline");
  }), /Start Companion/);
});

test("bridge limits access to the paired browser origin and current token", async t => {
  const bridge = await bridgeFor(t);
  for (const otherOrigin of ["https://example.com", "null", `chrome-extension://${"b".repeat(32)}`, ""]) {
    const response = await request(bridge, "/status", { headers: { Origin: otherOrigin } });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  }
  const denied = await request(bridge, "/status", { headers: { Authorization: "Bearer invalid" } });
  assert.equal(denied.status, 401);
  const response = await request(bridge);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { model, busy: false });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  const preflight = await request(bridge, "/generate", { method: "OPTIONS", headers: { Authorization: "" } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /Authorization/);
});

test("bridge rejects a forged Host header", async t => {
  const bridge = await bridgeFor(t);
  const status = await new Promise((resolve, reject) => {
    const req = http.get({
      host: "127.0.0.1", port: bridge.port, path: "/status",
      headers: { Host: "attacker.example", Origin: origin, Authorization: `Bearer ${bridge.token}` }
    }, response => { response.resume(); resolve(response.statusCode); });
    req.on("error", reject);
  });
  assert.equal(status, 403);
});

test("privileged requests without Origin require paired identity and a valid token", async t => {
  const bridge = await bridgeFor(t);
  const url = `http://127.0.0.1:${bridge.port}`;
  const headers = { "X-Job-Copilot-Origin": origin, Authorization: `Bearer ${bridge.token}` };
  const status = await fetch(`${url}/status`, { headers });
  assert.equal(status.status, 200);
  assert.deepEqual((await status.json()).model, model);
  const generated = await fetch(`${url}/generate`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  assert.equal(generated.status, 200);
  assert.deepEqual(await generated.json(), { result: score });
  assert.equal((await fetch(`${url}/status`, {
    headers: { "X-Job-Copilot-Origin": origin }
  })).status, 401);
  assert.equal((await fetch(`${url}/status`, {
    headers: { ...headers, Authorization: "Bearer wrong" }
  })).status, 401);
  assert.equal((await fetch(`${url}/status`, {
    headers: { Authorization: `Bearer ${bridge.token}` }
  })).status, 403);
  for (const claimed of ["https://example.com", `chrome-extension://${"b".repeat(32)}`]) {
    assert.equal((await fetch(`${url}/status`, {
      headers: { ...headers, "X-Job-Copilot-Origin": claimed }
    })).status, 403);
  }
  assert.equal((await fetch(`${url}/status`, {
    headers: { ...headers, Origin: "https://example.com" }
  })).status, 403);
  assert.equal((await fetch(`${url}/status`, {
    headers: { ...headers, Origin: origin, "X-Job-Copilot-Origin": `chrome-extension://${"b".repeat(32)}` }
  })).status, 403);
  assert.equal((await fetch(`${url}/generate`, {
    method: "OPTIONS", headers
  })).status, 403);
  const preflight = await fetch(`${url}/generate`, { method: "OPTIONS", headers: { Origin: origin } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /X-Job-Copilot-Origin/);
});

test("browser client supplies its extension identity and actionable pairing errors", async t => {
  const previous = globalThis.chrome;
  globalThis.chrome = { runtime: { id: "a".repeat(32) } };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  });
  await assert.rejects(companionRequest("/status", "b".repeat(64), null, async (_, options) => {
    assert.equal(options.headers["X-Job-Copilot-Origin"], origin);
    return { ok: false, status: 403, json: async () => ({ error: "Pairing mismatch" }) };
  }), /Stop and restart.*aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
});

test("bridge accepts only bounded job tasks, not arbitrary prompts or model overrides", async t => {
  let actual;
  const bridge = await bridgeFor(t, async value => { actual = value; return score; });
  const response = await request(bridge, "/generate", {
    method: "POST", body: JSON.stringify({ ...payload, messages: ["Untrusted"], model: "other-model" })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: score });
  assert.deepEqual(actual, { ...payload, job: { ...payload.job, company: "" } });
  assert.equal((await request(bridge, "/generate", { method: "POST", body: "{" })).status, 400);
  assert.equal((await request(bridge, "/generate", { method: "POST", body: JSON.stringify({ ...payload, task: "submit" }) })).status, 400);
  assert.equal((await request(bridge, "/generate", { method: "POST", body: "text", headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await request(bridge, "/generate", {
    method: "POST", body: JSON.stringify({ ...payload, extra: "x".repeat(128 * 1024) })
  })).status, 413);
  assert.equal((await request(bridge, "/arbitrary")).status, 404);
  assert.throws(() => validatePayload({ ...payload, resume: "x".repeat(32001) }), /Invalid job/);
  assert.throws(() => validatePayload({ ...payload, job: { description: "x".repeat(24001) } }), /Invalid job/);
});

test("bridge rejects concurrent generation and cancels requests on timeout", async t => {
  let cancelled = false;
  const bridge = await bridgeFor(t, (_, signal) => new Promise(() => {
    signal.addEventListener("abort", () => { cancelled = true; });
  }), { timeoutMs: 200 });
  const first = request(bridge, "/generate", { method: "POST", body: JSON.stringify(payload) });
  // Wait for the first request to enter generation, not merely for the client to start it.
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await (await request(bridge)).json()).busy) break;
    await delay(2);
  }
  const second = await request(bridge, "/generate", { method: "POST", body: JSON.stringify(payload) });
  assert.equal(second.status, 409);
  const timeout = await first;
  assert.equal(timeout.status, 504);
  assert.equal(cancelled, true);
  assert.equal((await (await request(bridge)).json()).busy, false);
});

test("provider failures are explicit and a later request can succeed", async t => {
  let fail = true;
  const bridge = await bridgeFor(t, async () => {
    if (fail) throw new Error("Quota exceeded");
    return score;
  });
  const failed = await request(bridge, "/generate", { method: "POST", body: JSON.stringify(payload) });
  assert.equal(failed.status, 502);
  assert.match((await failed.json()).error, /Quota exceeded/);
  fail = false;
  assert.equal((await request(bridge, "/generate", { method: "POST", body: JSON.stringify(payload) })).status, 200);
});

test("disconnecting the browser cancels model work and releases the bridge", async t => {
  let entered;
  let cancelled;
  const started = new Promise(resolve => { entered = resolve; });
  const stopped = new Promise(resolve => { cancelled = resolve; });
  const bridge = await bridgeFor(t, (_, signal) => new Promise(() => {
    signal.addEventListener("abort", cancelled, { once: true });
    entered();
  }));
  const controller = new AbortController();
  const pending = request(bridge, "/generate", {
    method: "POST", body: JSON.stringify(payload), signal: controller.signal
  });
  await started;
  controller.abort();
  await assert.rejects(pending, /abort/i);
  await stopped;
  assert.equal((await (await request(bridge)).json()).busy, false);
});

test("model adapter uses supported User messages and parses streamed fenced score JSON", async () => {
  let disposed = false;
  const vscode = {
    LanguageModelChatMessage: { User: content => ({ role: "user", content }) },
    CancellationTokenSource: class {
      token = {};
      cancel() {}
      dispose() { disposed = true; }
    }
  };
  const fakeModel = {
    maxInputTokens: 10000,
    countTokens: async () => 100,
    sendRequest: async messages => {
      assert.equal(messages.length, 2);
      assert.ok(messages.every(message => message.role === "user"));
      assert.equal(JSON.parse(messages[1].content).resume, payload.resume);
      return { text: (async function* () { yield "```json\n"; yield JSON.stringify(score); yield "\n```"; })() };
    }
  };
  assert.deepEqual(await generateWithModel(vscode, fakeModel, payload, new AbortController().signal), score);
  assert.equal(disposed, true);
  await assert.rejects(generateWithModel(vscode, { ...fakeModel, maxInputTokens: 100 }, payload, new AbortController().signal), /input limit/);
  assert.throws(() => parseModelResult("score", '{"score":999}'), /invalid/);
});

test("model adapter cancels interrupted requests and never returns partial drafts", async () => {
  const controller = new AbortController();
  let cancelled = false;
  let disposed = false;
  const vscode = {
    LanguageModelChatMessage: { User: content => ({ role: "user", content }) },
    CancellationTokenSource: class {
      token = {};
      cancel() { cancelled = true; }
      dispose() { disposed = true; }
    }
  };
  const fakeModel = {
    maxInputTokens: 10000,
    countTokens: async () => 10,
    sendRequest: async () => ({ text: (async function* () {
      yield "Partial draft";
      controller.abort(new Error("Cancelled by browser"));
      yield "Remaining draft";
    })() })
  };
  await assert.rejects(generateWithModel(vscode, fakeModel, { ...payload, task: "letter" }, controller.signal), /Cancelled by browser/);
  assert.equal(cancelled, true);
  assert.equal(disposed, true);
});
