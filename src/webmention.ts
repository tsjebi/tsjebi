// W3C Webmention の、相手から見える所だけを集めた場所。
// https://www.w3.org/TR/webmention/

import { scan, words } from "./html.ts";
import { readMention } from "./microformats.ts";
import { parseHttpUrl, splitByUrl } from "./url.ts";
import type { Change, Delivery, Mention } from "./types.ts";
import type { Answer, Visit } from "./visit.ts";

type Reached = Extract<Answer, { ok: true }>;

const mediaType = (answer: Reached) => (answer.headers.get("content-type") ?? "text/html").split(";")[0]!.trim().toLowerCase();
const isHtml = (type: string) => type === "text/html" || type === "application/xhtml+xml";
const isOk = (status: number) => status >= 200 && status < 300;

// --- 送る ---

/** 受け口を探す: Link ヘッダー、次に HTML の最初の <link> か <a> */
export const findEndpoint = (answer: Reached): URL | undefined => {
  const endpoint = fromHeader(answer.headers.get("link") ?? "") ?? (isHtml(mediaType(answer)) ? fromHtml(answer.text) : undefined);
  return endpoint === undefined ? undefined : parseHttpUrl(endpoint, answer.url);
};

const isWebmention = (rel: string | undefined) => words(rel?.toLowerCase()).includes("webmention");

const fromHeader = (header: string) => {
  for (const [, url, params] of header.matchAll(/<([^<>]*)>((?:"[^"]*"|[^",])*)/g)) {
    const rel = [...params!.matchAll(/;\s*([^\s=;]+)\s*=\s*(?:"([^"]*)"|([^\s;",]+))/g)].find(([, name]) => name!.toLowerCase() === "rel");
    if (isWebmention(rel?.[2] ?? rel?.[3])) return url!.trim();
  }
  return undefined;
};

const fromHtml = (html: string) => {
  for (const token of scan(html)) {
    if (token.type !== "open" || (token.tag !== "link" && token.tag !== "a")) continue;
    const href = token.attrs.get("href");
    if (href !== undefined && isWebmention(token.attrs.get("rel"))) return href.trim();
  }
  return undefined;
};

/** 一つの相手へ便りを届ける。新しい便りも、更新も、取り消しも、送るものは同じです */
export const deliver = async (visit: Visit, source: string, target: string, change: Change): Promise<Delivery> => {
  const page = await visit(target, { accept: "text/html, */*;q=0.1" });
  if (!page.ok) return { target, change, result: "discover-failed", reason: page.reason };
  if (page.status === 410) return { target, change, result: "no-endpoint" };
  if (!isOk(page.status)) return { target, change, result: "discover-failed", reason: `HTTP ${page.status}` };

  const endpoint = findEndpoint(page);
  if (!endpoint && page.truncated) return { target, change, result: "discover-failed", reason: "page is too large" };
  if (!endpoint) return { target, change, result: "no-endpoint" };

  const sent = await visit(endpoint.href, { form: { source, target } });
  if (!sent.ok) return { target, change, result: "send-failed", reason: sent.reason };
  if (!isOk(sent.status)) return { target, change, result: "send-failed", reason: `HTTP ${sent.status}` };
  return { target, change, result: "delivered" };
};

// --- 受け取る ---

export type SourceCheck =
  | { result: "found"; about: Pick<Mention, "kind" | "author" | "excerpt"> }
  | { result: "absent" }
  | { result: "gone" }
  | { result: "failed"; reason: string; status?: number };

/**
 * 相手のページを見に行き、target へのリンクが本当にあるかを確かめる。
 * 「ない」と言い切れるのは、最後まで読めたときだけ。途中までしか読めなければ「失敗」です。
 */
export const checkSource = async (visit: Visit, source: string, target: string): Promise<SourceCheck> => {
  const answer = await visit(source, { accept: "text/html, application/json;q=0.9, text/plain;q=0.8, */*;q=0.1" });
  if (!answer.ok) return { result: "failed", reason: answer.reason };
  if (answer.status === 410) return { result: "gone" };
  if (!isOk(answer.status)) return { result: "failed", reason: `HTTP ${answer.status}`, status: answer.status };

  const type = mediaType(answer);
  const plain = { kind: "mention", author: "", excerpt: "" } as const;
  if (isHtml(type)) {
    const about = readMention(answer.text, answer.url, target);
    if (about) return { result: "found", about };
  } else if (type === "application/json" || type.endsWith("+json")) {
    const found = jsonHas(answer.text, target);
    if (found) return { result: "found", about: plain };
    if (found === undefined) return { result: "failed", reason: "could not read JSON" };
  } else if (type.startsWith("text/")) {
    if (splitByUrl(answer.text).some((part) => part.isUrl && part.text === target)) return { result: "found", about: plain };
  } else {
    return { result: "failed", reason: `cannot read ${type}` };
  }
  return answer.truncated ? { result: "failed", reason: "page is too large" } : { result: "absent" };
};

const jsonHas = (text: string, target: string): boolean | undefined => {
  let found = false;
  try {
    JSON.parse(text, (_, value) => {
      found ||= value === target;
      return undefined;
    });
    return found;
  } catch {
    return undefined;
  }
};
