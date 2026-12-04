import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";

export const BRIDGE_PORT = 43127;
const MAX_BODY_BYTES = 128 * 1024;
const httpError = (status, message) => Object.assign(new Error(message), { status });

export function validatePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      !["score", "resume", "letter"].includes(body.task) ||
      typeof body.resume !== "string" || !body.resume.trim() || body.resume.length > 32000 ||
      !body.job || typeof body.job !== "object" ||
      typeof body.job.description !== "string" || !body.job.description.trim() ||
      body.job.description.length > 24000 ||
      !["title", "company"].every(key => body.job[key] === undefined ||
        (typeof body.job[key] === "string" && body.job[key].length <= 500))) {
    throw httpError(400, "Invalid job request. Use a resume up to 32,000 characters and a job description up to 24,000 characters.");
  }
  return {
    task: body.task, resume: body.resume,
    job: { title: body.job.title || "", company: body.job.company || "", description: body.job.description }
  };
}

async function readBody(request) {
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw httpError(415, "Content-Type must be application/json.");
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw httpError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw httpError(400, "Invalid JSON request.");
  }
}

export async function startBridge({ origin, model, generate, port = BRIDGE_PORT, timeoutMs = 180000, onError = console.error }) {
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) throw new Error("A valid browser extension origin is required.");
  const token = randomBytes(32).toString("hex");
  let busy = false;
  const active = new Set();
  const server = http.createServer(async (request, response) => {
    const send = (status, data) => {
      if (response.destroyed || response.writableEnded) return;
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify(data));
    };
    try {
      if (request.headers.host !== `127.0.0.1:${server.address()?.port}`) {
        throw httpError(403, "Invalid companion host.");
      }
      const requestOrigin = request.headers.origin;
      const declaredOrigin = request.headers["x-job-copilot-origin"];
      // Privileged extension fetches can omit Origin; the bearer token is still required below.
      if ((requestOrigin !== undefined && requestOrigin !== origin) ||
          (requestOrigin === undefined && (request.method === "OPTIONS" || declaredOrigin !== origin)) ||
          (declaredOrigin !== undefined && declaredOrigin !== origin)) {
        throw httpError(403, "This browser extension is not paired. Restart the companion using its browser extension ID.");
      }
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Job-Copilot-Origin");
        response.setHeader("Access-Control-Allow-Private-Network", "true");
        response.writeHead(204);
        response.end();
        return;
      }
      const supplied = request.headers.authorization;
      const expected = `Bearer ${token}`;
      if (typeof supplied !== "string" || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
          !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
        throw httpError(401, "Pairing token is missing or expired. Copy the current token from VS Code.");
      }
      if (request.url === "/status" && request.method === "GET") {
        send(200, { model, busy });
        return;
      }
      if (request.url !== "/generate" || request.method !== "POST") throw httpError(404, "Unknown companion endpoint.");
      const payload = validatePayload(await readBody(request));
      if (busy) throw httpError(409, "A model request is already running. Wait for it to finish.");
      busy = true;
      const controller = new AbortController();
      active.add(controller);
      const disconnected = () => {
        if (!response.writableEnded) controller.abort(httpError(499, "Browser disconnected."));
      };
      response.once("close", disconnected);
      const timer = setTimeout(() => controller.abort(httpError(504, "The model request timed out. Try a shorter prompt.")), timeoutMs);
      try {
        const aborted = new Promise((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
        });
        const result = await Promise.race([generate(payload, controller.signal), aborted]);
        send(200, { result });
      } finally {
        clearTimeout(timer);
        response.removeListener("close", disconnected);
        active.delete(controller);
        busy = false;
      }
    } catch (error) {
      send(Number.isInteger(error.status) ? error.status : 502, {
        error: Number.isInteger(error.status) ? error.message :
          `Model request failed. Check Copilot sign-in, model access and quota in VS Code. ${error.message}`
      });
    }
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 10000;
  server.keepAliveTimeout = 5000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  server.on("error", onError);
  return {
    token,
    port: server.address().port,
    stop: () => new Promise((resolve, reject) => {
      for (const controller of active) controller.abort(httpError(503, "Companion stopped."));
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    })
  };
}
