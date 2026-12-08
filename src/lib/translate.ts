/**
 * Small, dependency-free client for the Yankhula translation API.
 *
 * Security properties:
 * - refuses non-HTTPS endpoints (except loopback during development)
 * - rejects URLs with embedded credentials
 * - caps input length before it ever leaves the device
 * - enforces a timeout and supports cancellation
 * - never trusts the server response shape
 *
 * Keep MAX_TEXT_LENGTH in sync with yankhula-server/lib/validate.js.
 */

export type Language = "en" | "ny";

export const MAX_TEXT_LENGTH = 1000;
export const MAX_TRANSLATION_LENGTH = 4000;
// Generous enough to survive a cold start on a free hosting tier.
export const REQUEST_TIMEOUT_MS = 60_000;

const DEFAULT_API_URL = "https://yankhula-server.onrender.com";

export type ApiErrorCode =
  | "config"
  | "invalid-input"
  | "aborted"
  | "timeout"
  | "network"
  | "http"
  | "invalid-response";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status?: number;

  constructor(code: ApiErrorCode, message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function normalizeText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").trim();
}

function isLocalHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

/**
 * Resolve and validate the API base URL.
 * Returns null when the URL is missing, malformed, or insecure.
 */
export function resolveApiUrl(raw: string | undefined): string | null {
  const candidate = (raw ?? "").trim() || DEFAULT_API_URL;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  const isHttps = url.protocol === "https:";
  const isLoopback = url.protocol === "http:" && isLocalHost(url.hostname);
  if (!isHttps && !isLoopback) return null;
  if (url.username || url.password) return null;

  return url.href.replace(/\/+$/, "");
}

function readApiUrl(): string | undefined {
  // Expo inlines process.env.EXPO_PUBLIC_* at build time. Keep this access static.
  return process.env.EXPO_PUBLIC_API_URL;
}

function readApiKey(): string | undefined {
  return process.env.EXPO_PUBLIC_API_KEY;
}

export type TranslateOptions = {
  text: string;
  from: Language;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Override for tests. Defaults to EXPO_PUBLIC_API_URL. */
  apiUrl?: string;
  /** Override for tests. Defaults to EXPO_PUBLIC_API_KEY. */
  apiKey?: string;
  /** Override for tests. */
  fetchImpl?: typeof fetch;
};

export async function translateText(options: TranslateOptions): Promise<string> {
  const { text, from, signal, timeoutMs = REQUEST_TIMEOUT_MS } = options;
  const fetchImpl = options.fetchImpl ?? fetch;

  if (from !== "en" && from !== "ny") {
    throw new ApiError("invalid-input", "Unsupported language.");
  }

  const clean = normalizeText(text);
  if (!clean) {
    throw new ApiError("invalid-input", "Enter some text to translate.");
  }
  if (clean.length > MAX_TEXT_LENGTH) {
    throw new ApiError(
      "invalid-input",
      `Please keep text under ${MAX_TEXT_LENGTH} characters.`,
    );
  }

  const baseUrl = resolveApiUrl(
    options.apiUrl !== undefined ? options.apiUrl : readApiUrl(),
  );
  if (!baseUrl) {
    throw new ApiError(
      "config",
      "The translation service is not configured securely. Please update the app.",
    );
  }

  if (signal?.aborted) {
    throw new ApiError("aborted", "Translation cancelled.");
  }

  const apiKey = (options.apiKey ?? readApiKey() ?? "").trim();

  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const cleanup = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  };

  try {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/translate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(apiKey ? { "x-api-key": apiKey } : {}),
        },
        body: JSON.stringify({ text: clean, from }),
        signal: controller.signal,
      });
    } catch {
      if (timedOut) {
        throw new ApiError("timeout", "The translation timed out. Please try again.");
      }
      if (signal?.aborted) {
        throw new ApiError("aborted", "Translation cancelled.");
      }
      throw new ApiError(
        "network",
        "Network error. Please check your connection and try again.",
      );
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ApiError(
          "http",
          "This app version is not authorised. Please update the app.",
          response.status,
        );
      }
      if (response.status === 429) {
        throw new ApiError(
          "http",
          "Too many requests. Please wait a moment and try again.",
          429,
        );
      }
      throw new ApiError(
        "http",
        `Translation failed (${response.status}). Please try again.`,
        response.status,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (timedOut) {
        throw new ApiError("timeout", "The translation timed out. Please try again.");
      }
      if (signal?.aborted) {
        throw new ApiError("aborted", "Translation cancelled.");
      }
      throw new ApiError("invalid-response", "Unexpected response from the server.");
    }

    const translation =
      payload && typeof payload === "object" && "translation" in payload
        ? (payload as { translation?: unknown }).translation
        : undefined;

    if (typeof translation !== "string" || translation.trim().length === 0) {
      throw new ApiError("invalid-response", "Unexpected response from the server.");
    }

    const result = translation.trim();
    if (result.length > MAX_TRANSLATION_LENGTH) {
      throw new ApiError("invalid-response", "The translation was too long to display.");
    }

    return result;
  } finally {
    cleanup();
  }
}
