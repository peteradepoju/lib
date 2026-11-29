// Lima runs on the reader's own Gemini key. Calls go from the device straight to Google; lib has
// no server, so the key is never sent anywhere else and never leaves this browser.

export const AI_STUDIO_URL = "https://aistudio.google.com/apikey";
const BASE = "https://generativelanguage.googleapis.com/v1beta";

const LS_KEY = "lib:lima:key";

export const getKey = (): string => { try { return localStorage.getItem(LS_KEY) ?? ""; } catch { return ""; } };
export const hasKey = (): boolean => !!getKey();
export function setKey(k: string) {
  try { if (k.trim()) localStorage.setItem(LS_KEY, k.trim()); else localStorage.removeItem(LS_KEY); } catch { /* no storage */ }
  resetWhatWeLearned();
}

/**
 * A loose check that catches paste mistakes only — an empty box, a sentence, half a key. Google
 * has changed its key format before, so no prefix or exact length is assumed: one unbroken
 * key-shaped token passes, and Google's own check decides the rest.
 */
export function looksLikeKey(k: string): boolean {
  return /^[A-Za-z0-9._~+/=:-]{20,512}$/.test(k.trim());
}

export type KeyCheck = { ok: true } | { ok: false; reason: "format" | "invalid" | "not_enabled" | "quota" | "network" };

export async function checkKey(key: string, fetcher: typeof fetch = fetch): Promise<KeyCheck> {
  const k = key.trim();
  if (!looksLikeKey(k)) return { ok: false, reason: "format" };
  try {
    const res = await fetcher(`${BASE}/models?pageSize=1`, { headers: { "x-goog-api-key": k } });
    if (res.ok) return { ok: true };
    const msg = JSON.stringify(await res.json().catch(() => ({})));
    if (res.status === 429) return { ok: false, reason: "quota" };
    if (/SERVICE_DISABLED|has not been used|is disabled/i.test(msg)) return { ok: false, reason: "not_enabled" };
    return { ok: false, reason: "invalid" };
  } catch {
    return { ok: false, reason: "network" };
  }
}

export const KEY_PROBLEM: Record<Exclude<KeyCheck, { ok: true }>["reason"], string> = {
  format: "That doesn't look like a whole key yet. Copy the whole thing from AI Studio and paste it here.",
  invalid: "Google didn't accept this key. Copy it again from AI Studio and paste it here.",
  not_enabled: "This key's project doesn't have the Gemini API turned on. In AI Studio, make the key again and choose “Create API key in new project”.",
  quota: "This key has used up today's free allowance. It will work again tomorrow, or you can use another key.",
  network: "Couldn't reach Google. Check your connection and try again.",
};

export class AiError extends Error {
  constructor(public reason: "quota" | "busy" | "no_free" | "key" | "network" | "empty" | "other", public detail?: string) { super(reason); }
}

export const AI_PROBLEM: Record<AiError["reason"], string> = {
  quota: "Your Gemini key has reached Google's free daily limit on every model Lima can use. It resets within a day.",
  busy: "Google is limiting how fast your key can ask just now. Wait a minute and try again.",
  no_free: "Google isn't giving this key any free requests (it reports a limit of 0). Some new keys do this. The Office has what to do about it.",
  key: "Google didn't accept your Gemini key. Check it in the Office, under Lima.",
  network: "Couldn't reach Google. Check your connection and try again.",
  empty: "Lima didn't have anything to say. Try asking again.",
  other: "Something went wrong talking to Google. Try again in a moment.",
};

export function aiProblem(e: unknown, fallback = "Something went wrong. Try again."): string {
  if (!(e instanceof AiError)) return fallback;
  const said = (e.reason === "no_free" || e.reason === "quota") && e.detail
    ? ` Google said: “${e.detail.replace(/\s+/g, " ").slice(0, 220)}”` : "";
  return AI_PROBLEM[e.reason] + said;
}

/** Used when Google's model list can't be read. "-latest" always points at Google's current ones. */
export const MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"];

interface ListedModel { name?: string; supportedGenerationMethods?: string[] }

/**
 * The text models a key can use, best free choice first. Flash-Lite comes before Flash because
 * Google's free allowance for it is far larger. Image, speech, live and embedding models are
 * skipped: Lima only ever wants words back.
 */
export function pickModels(listed: ListedModel[]): string[] {
  const names = listed
    .filter(m => m.supportedGenerationMethods?.includes("generateContent"))
    .map(m => String(m.name ?? "").replace(/^models\//, ""))
    .filter(n => ((/^gemini-/.test(n) && /flash/.test(n)) || /^gemma-4/.test(n))
      && !/image|tts|audio|live|embed|vision|robotics|computer|native|thinking|transcribe|translate/.test(n));
  const version = (n: string) => parseFloat(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? "0");
  const rank = (n: string) => (/^gemma/.test(n) ? 4 : /preview|exp/.test(n) ? 3 : (/lite/.test(n) ? 0 : 2) + (n.endsWith("-latest") ? 0 : 0.5));
  return [...new Set(names)].sort((a, b) => rank(a) - rank(b) || version(b) - version(a) || a.localeCompare(b)).slice(0, 14);
}

export interface RateLimit { kind: "minute" | "day" | "unavailable" | "billing" | "unknown"; retryMs?: number; message: string }

/** Why Google said 429: a per-minute limit to wait out, a daily one, or a model offered no free use at all. */
export function readRateLimit(body: unknown): RateLimit {
  const err = (body as { error?: { message?: string; details?: { retryDelay?: string; violations?: { quotaId?: string; quotaMetric?: string }[] }[] } })?.error;
  const message = String(err?.message ?? "");
  const details = Array.isArray(err?.details) ? err.details : [];
  const ids = details.flatMap(d => (d.violations ?? []).map(v => `${v.quotaId ?? ""} ${v.quotaMetric ?? ""}`)).join(" ");
  const delay = details.find(d => d.retryDelay)?.retryDelay;
  const retryMs = delay ? Math.ceil(parseFloat(delay) * 1000) : undefined;
  const text = `${ids} ${message}`;
  let kind: RateLimit["kind"] = "unknown";
  if (/limit:\s*0\b/i.test(message)) kind = "unavailable";
  else if (/plan and billing|billing details/i.test(message)) kind = "billing";
  else if (/PerDay|per day|daily/i.test(text)) kind = "day";
  else if (/PerMinute|per minute/i.test(text)) kind = "minute";
  return { kind, retryMs, message: message.slice(0, 300) };
}

// What this device has learned about the key, so later asks don't repeat a refusal.
let listed: { at: number; models: string[] } | null = null;
const refused = new Map<string, number>();
const REFUSED_MS = 6 * 3600_000;

export function resetWhatWeLearned() {
  listed = null;
  refused.clear();
  try { for (const k of ["lib:lima:models", "lib:lima:refused"]) localStorage.removeItem(k); } catch { /* no storage */ }
}

function markRefused(model: string) {
  refused.set(model, Date.now());
  try { localStorage.setItem("lib:lima:refused", JSON.stringify(Object.fromEntries(refused))); } catch { /* no storage */ }
}
function recentlyRefused(model: string): boolean {
  if (!refused.size) {
    try {
      for (const [m, t] of Object.entries(JSON.parse(localStorage.getItem("lib:lima:refused") ?? "{}") as Record<string, number>)) refused.set(m, t);
    } catch { /* no storage */ }
  }
  const t = refused.get(model);
  return t != null && Date.now() - t < REFUSED_MS;
}

/** The models this key can use, from Google's own list, remembered for a day. */
export async function modelsFor(key: string, fetcher: typeof fetch = fetch): Promise<string[]> {
  if (!listed) {
    try { const c = JSON.parse(localStorage.getItem("lib:lima:models") ?? "null"); if (c?.models?.length) listed = c; } catch { /* no storage */ }
  }
  if (listed && Date.now() - listed.at < 24 * 3600_000) return listed.models;
  try {
    const r = await fetcher(`${BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
    if (r.ok) {
      const models = pickModels(((await r.json()) as { models?: ListedModel[] }).models ?? []);
      if (models.length) {
        listed = { at: Date.now(), models };
        try { localStorage.setItem("lib:lima:models", JSON.stringify(listed)); } catch { /* no storage */ }
        return models;
      }
    }
  } catch { /* fall through to the built-in list */ }
  return MODELS;
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("Aborted", "AbortError")); }, { once: true });
});

export interface AskOptions {
  model?: string;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  /** Called with each new piece of the answer as it arrives, and the whole answer so far. */
  onText?: (chunk: string, all: string) => void;
  /** Lima's standing instructions for this kind of question. */
  system?: string;
  maxTokens?: number;
  /** Pictures to look at, as base64 without the data: prefix. Used by Scanning. */
  images?: { mime: string; data: string }[];
}

/**
 * Asks Gemini, streaming the answer back as it is written. When Google says "too many requests"
 * it reads why: a per-minute limit is waited out and retried, anything else moves on to the next
 * free model, so one model being out of allowance does not stop Lima answering.
 */
export async function ask(prompt: string, opts: AskOptions = {}): Promise<string> {
  const key = getKey();
  if (!key) throw new AiError("key");
  const fetcher = opts.fetcher ?? fetch;
  const wait = opts.wait ?? ((ms: number) => sleep(ms, opts.signal));
  const all = opts.model ? [opts.model] : await modelsFor(key, fetcher);
  const usable = all.filter(m => !recentlyRefused(m));
  const order = usable.length ? usable : all;

  let sawMinute = false, last: RateLimit | null = null, noFree = 0;

  for (const model of order) {
    try {
      const text = await once(key, model, prompt, opts, fetcher);
      if (text.trim()) return text;
      throw new AiError("empty");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      if (!(e instanceof AiError)) throw new AiError("network");
      if (e.reason === "key") throw e;
      if (e.reason === "busy") {
        const limit = last = readRateLimit(safeJson(e.detail));
        if (limit.kind === "minute" && !sawMinute) {
          sawMinute = true;
          await wait(Math.min(limit.retryMs ?? 20_000, 30_000));
          try {
            const text = await once(key, model, prompt, opts, fetcher);
            if (text.trim()) return text;
          } catch { /* fall through to the next model */ }
        }
        if (limit.kind === "unavailable") noFree++;
        markRefused(model);
        continue;
      }
      if (e.reason === "empty") continue;
      throw e;
    }
  }
  if (noFree && noFree === order.length) throw new AiError("no_free", last?.message);
  throw new AiError("quota", last?.message);
}

const safeJson = (s?: string) => { try { return JSON.parse(s ?? "{}"); } catch { return {}; } };

async function once(key: string, model: string, prompt: string, opts: AskOptions, fetcher: typeof fetch): Promise<string> {
  const parts: ({ text: string } | { inline_data: { mime_type: string; data: string } })[] = [
    ...(opts.images ?? []).map(i => ({ inline_data: { mime_type: i.mime, data: i.data } })),
    { text: prompt },
  ];
  const body = {
    contents: [{ role: "user", parts }],
    ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
    generationConfig: { temperature: 0.4, maxOutputTokens: opts.maxTokens ?? 1400 },
  };
  let res: Response;
  try {
    res = await fetcher(`${BASE}/models/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new AiError("network");
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 429) throw new AiError("busy", detail);
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new AiError(/API key|API_KEY|PERMISSION_DENIED/i.test(detail) ? "key" : "other", detail);
    }
    if (res.status >= 500) throw new AiError("busy", detail);
    throw new AiError("other", detail);
  }
  if (!res.body) throw new AiError("empty");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // Server-sent events: one JSON object per "data:" line.
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      const piece = textOf(safeJson(payload));
      if (piece) { out += piece; opts.onText?.(piece, out); }
    }
  }
  return out;
}

/** The words out of one streamed chunk, whatever shape Google wrapped them in. */
export function textOf(chunk: unknown): string {
  const parts = (chunk as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts;
  return (parts ?? []).map(p => p.text ?? "").join("");
}
