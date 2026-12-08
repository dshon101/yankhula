import test from "node:test";
import assert from "node:assert/strict";

import {
  ApiError,
  MAX_TEXT_LENGTH,
  normalizeText,
  resolveApiUrl,
  translateText,
} from "./translate";

const API = "https://api.example.com";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("resolveApiUrl accepts https and strips trailing slashes", () => {
  assert.equal(resolveApiUrl("https://api.example.com/"), "https://api.example.com");
  assert.equal(
    resolveApiUrl("  https://api.example.com/v1/  "),
    "https://api.example.com/v1",
  );
});

test("resolveApiUrl falls back to the default API when unset", () => {
  assert.equal(resolveApiUrl(undefined), "https://yankhula-server.onrender.com");
  assert.equal(resolveApiUrl("   "), "https://yankhula-server.onrender.com");
});

test("resolveApiUrl rejects insecure, malformed and credential-bearing URLs", () => {
  assert.equal(resolveApiUrl("http://api.example.com"), null);
  assert.equal(resolveApiUrl("javascript:alert(1)"), null);
  assert.equal(resolveApiUrl("not a url"), null);
  assert.equal(resolveApiUrl("https://user:pass@api.example.com"), null);
});

test("resolveApiUrl allows cleartext only for loopback development", () => {
  assert.equal(resolveApiUrl("http://localhost:3000"), "http://localhost:3000");
  assert.equal(resolveApiUrl("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
});

test("normalizeText trims, normalises endings and strips control characters", () => {
  assert.equal(normalizeText("  hello  "), "hello");
  assert.equal(normalizeText("a\r\nb\rc"), "a\nb\nc");
  assert.equal(normalizeText("a\u0000b\t c\nd"), "ab\t c\nd");
});

test("translateText rejects empty, whitespace and oversized input without calling the network", async () => {
  let called = false;
  const fetchImpl: typeof fetch = async () => {
    called = true;
    return jsonResponse({ translation: "x" });
  };

  await assert.rejects(
    translateText({ text: "   ", from: "en", apiUrl: API, fetchImpl }),
    (error: unknown) => error instanceof ApiError && error.code === "invalid-input",
  );
  await assert.rejects(
    translateText({
      text: "a".repeat(MAX_TEXT_LENGTH + 1),
      from: "en",
      apiUrl: API,
      fetchImpl,
    }),
    (error: unknown) => error instanceof ApiError && error.code === "invalid-input",
  );

  assert.equal(called, false);
});

test("translateText posts normalized text and returns the translation", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;

  const fetchImpl: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedInit = init;
    return jsonResponse({ translation: " Muli bwanji " });
  };

  const result = await translateText({
    text: "  Hello  ",
    from: "en",
    apiUrl: API,
    apiKey: "secret-key",
    fetchImpl,
  });

  assert.equal(result, "Muli bwanji");
  assert.equal(capturedUrl, `${API}/translate`);
  assert.equal(new Headers(capturedInit?.headers).get("x-api-key"), "secret-key");
  assert.equal(
    new Headers(capturedInit?.headers).get("content-type"),
    "application/json",
  );
  assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
    text: "Hello",
    from: "en",
  });
});

test("translateText omits the API key header when no key is configured", async () => {
  let headers: Headers | undefined;
  const fetchImpl: typeof fetch = async (_input, init) => {
    headers = new Headers(init?.headers);
    return jsonResponse({ translation: "ok" });
  };

  await translateText({ text: "hi", from: "en", apiUrl: API, apiKey: "", fetchImpl });
  assert.equal(headers?.has("x-api-key"), false);
});

test("translateText maps auth, rate-limit and generic HTTP errors", async () => {
  const statuses = [
    [401, "http"],
    [403, "http"],
    [429, "http"],
    [500, "http"],
  ] as const;

  for (const [status, code] of statuses) {
    const fetchImpl: typeof fetch = async () => jsonResponse({ error: "nope" }, status);
    await assert.rejects(
      translateText({ text: "hi", from: "en", apiUrl: API, fetchImpl }),
      (error: unknown) =>
        error instanceof ApiError && error.code === code && error.status === status,
    );
  }
});

test("translateText rejects malformed and empty responses", async () => {
  const malformed: typeof fetch = async () =>
    new Response("<html>nope</html>", { status: 200 });
  await assert.rejects(
    translateText({ text: "hi", from: "en", apiUrl: API, fetchImpl: malformed }),
    (error: unknown) => error instanceof ApiError && error.code === "invalid-response",
  );

  const missing: typeof fetch = async () => jsonResponse({});
  await assert.rejects(
    translateText({ text: "hi", from: "en", apiUrl: API, fetchImpl: missing }),
    (error: unknown) => error instanceof ApiError && error.code === "invalid-response",
  );

  const blank: typeof fetch = async () => jsonResponse({ translation: "   " });
  await assert.rejects(
    translateText({ text: "hi", from: "en", apiUrl: API, fetchImpl: blank }),
    (error: unknown) => error instanceof ApiError && error.code === "invalid-response",
  );
});

test("translateText maps network failures", async () => {
  const fetchImpl: typeof fetch = async () => {
    throw new TypeError("Failed to fetch");
  };

  await assert.rejects(
    translateText({ text: "hi", from: "en", apiUrl: API, fetchImpl }),
    (error: unknown) => error instanceof ApiError && error.code === "network",
  );
});

test("translateText times out an unresponsive server", async () => {
  const hangingFetch: typeof fetch = (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("Aborted", "AbortError")),
      );
    });

  await assert.rejects(
    translateText({
      text: "hi",
      from: "en",
      apiUrl: API,
      timeoutMs: 10,
      fetchImpl: hangingFetch,
    }),
    (error: unknown) => error instanceof ApiError && error.code === "timeout",
  );
});

test("translateText respects an already-aborted signal", async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    translateText({
      text: "hi",
      from: "en",
      apiUrl: API,
      signal: controller.signal,
      fetchImpl: async () => jsonResponse({ translation: "ok" }),
    }),
    (error: unknown) => error instanceof ApiError && error.code === "aborted",
  );
});

test("translateText refuses insecure endpoints", async () => {
  await assert.rejects(
    translateText({
      text: "hi",
      from: "en",
      apiUrl: "http://api.example.com",
      fetchImpl: async () => jsonResponse({ translation: "ok" }),
    }),
    (error: unknown) => error instanceof ApiError && error.code === "config",
  );
});
