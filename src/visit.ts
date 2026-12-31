// 知らない人から渡された URL を見に行く、ただ一つの出口。
// 時間、大きさ、転送の回数に限りがあり、転送のたびに行き先を確かめ直します。

import { isAddress, isInternalAddress, isInternalHost } from "./address.ts";
import type { Awaitable } from "./types.ts";

export interface Limits {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
}

/** W3C Webmention 4.2 に例として挙がっている数字 */
export const DEFAULT_LIMITS: Limits = { timeoutMs: 5_000, maxBytes: 1_000_000, maxRedirects: 20 };

/** ホスト名から住所を引く。返ってきた住所が一つでも内部なら行きません */
export type Lookup = (hostname: string) => Awaitable<string[]>;

export interface VisitOptions {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  lookup: Lookup | undefined;
  internalHosts: readonly string[];
  limits: Limits;
}

export type Answer =
  | { ok: true; status: number; url: string; headers: Headers; text: string; truncated: boolean }
  | { ok: false; reason: string };

export type Visit = (url: string, ask?: { accept?: string; form?: Record<string, string> }) => Promise<Answer>;

export const createVisit = ({ fetch, lookup, internalHosts, limits }: VisitOptions): Visit => {
  const checkDestination = async (url: URL) => {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`unsupported scheme: ${url.protocol}`);
    if (url.username || url.password) throw new Error("URL has credentials");
    if (internalHosts.includes(url.host)) return;
    if (isInternalHost(url.hostname)) throw new Error("internal address");
    if (!lookup || isAddress(url.hostname)) return;
    const addresses = await lookup(url.hostname);
    if (addresses.length === 0) throw new Error("host not found");
    if (addresses.some(isInternalAddress)) throw new Error("internal address");
  };

  const walk = async (start: string, form: Record<string, string> | undefined, headers: Record<string, string>, signal: AbortSignal): Promise<Answer> => {
    let url = new URL(start);
    for (let hop = 0; hop <= limits.maxRedirects; hop++) {
      await checkDestination(url);
      signal.throwIfAborted();
      const response = await fetch(url.href, {
        headers,
        redirect: "manual",
        signal,
        ...(form && { method: "POST", body: new URLSearchParams(form) }),
      });
      const location = response.headers.get("location");
      const redirected = [301, 302, 303, 307, 308].includes(response.status) && location !== null;
      // POST のまま運び直していいのは 307 と 308 だけ
      if (!redirected || (form && response.status < 307)) {
        const body = await readBody(response.body, limits.maxBytes);
        return {
          ok: true,
          status: response.status,
          url: url.href,
          headers: response.headers,
          text: decodeBody(body.bytes, response.headers.get("content-type")),
          truncated: body.truncated,
        };
      }
      await response.body?.cancel();
      url = new URL(location, url);
    }
    throw new Error("too many redirects");
  };

  return async (url, { accept = "*/*", form } = {}) => {
    const signal = AbortSignal.timeout(limits.timeoutMs);
    const timeout = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error(`no answer within ${limits.timeoutMs} ms`)), { once: true });
    });
    try {
      const headers = { accept, "user-agent": "Tsjebi (Webmention)" };
      return await Promise.race([walk(url, form, headers, signal), timeout]);
    } catch (error) {
      return { ok: false, reason: reasonOf(error) };
    }
  };
};

export const reasonOf = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
};

export const readBody = async (body: ReadableStream<Uint8Array> | null, maxBytes: number) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      break;
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return { bytes: bytes.subarray(0, maxBytes), truncated: size > maxBytes };
};

/** Shift_JIS や EUC-KR のままの、古いサイトの便りも読めるように */
const decodeBody = (bytes: Uint8Array, contentType: string | null) => {
  const named = /charset\s*=\s*["']?([\w-]+)/i;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  const charset = named.exec(contentType ?? "")?.[1] ?? /<meta[^>]*?charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
};

/**
 * Node.js、Deno、Bun では、その場の DNS を使う。
 * Cloudflare Workers には同じ働きをするものがないので undefined(名前だけの確認になります)。
 */
export const systemLookup = (): Lookup | undefined => {
  if (globalThis.navigator?.userAgent === "Cloudflare-Workers") return undefined;
  const { process } = globalThis as { process?: { getBuiltinModule?: (name: string) => unknown } };
  const dns = process?.getBuiltinModule?.("node:dns/promises") as
    | { lookup(hostname: string, options: { all: true }): Promise<{ address: string }[]> }
    | undefined;
  return dns && (async (hostname) => (await dns.lookup(hostname, { all: true })).map(({ address }) => address));
};
