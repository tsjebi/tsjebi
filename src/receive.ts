import { parseHttpUrl } from "./url.ts";
import { readBody, type Visit } from "./visit.ts";
import { checkSource } from "./webmention.ts";
import type { Incoming, MentionOutcome, Store } from "./types.ts";

export interface ReceiveEnv {
  store: Store;
  visit: Visit;
}

/** 返事を先に返して、確かめるのは後にするための口。Cloudflare Workers の ctx がそのまま入ります */
export interface Later {
  waitUntil(work: Promise<MentionOutcome>): void;
}

type Rejected = Extract<MentionOutcome, { result: "rejected" }>;
const reject = (reason: string): Rejected => ({ result: "rejected", reason });

/** 自分から自分へ? → 公開のページ宛て? → 相手のページを見に行く → 残す、または片付ける */
export const receiveMention = async (env: ReceiveEnv, incoming: Incoming): Promise<MentionOutcome> => {
  const accepted = await accept(env, incoming);
  return "result" in accepted ? accepted : verify(env, incoming, accepted.pageUrl);
};

/** 外へ出かけずに分かること */
const accept = async ({ store }: ReceiveEnv, { source, target }: Incoming): Promise<Rejected | { pageUrl: string }> => {
  const from = parseHttpUrl(source);
  const to = parseHttpUrl(target);
  if (!from || !to) return reject("source and target must be http(s) URLs");
  if (from.href === to.href) return reject("source and target must differ");
  to.hash = "";
  const page = await store.findPage(to.href);
  // 非公開のページが「ある」ことも、外には知らせない
  if (page?.visibility !== "public") return reject("target does not accept webmentions");
  return { pageUrl: page.url };
};

const verify = async ({ store, visit }: ReceiveEnv, { source, target }: Incoming, pageUrl: string): Promise<MentionOutcome> => {
  const key = { source, target };
  const check = await checkSource(visit, source, target);
  switch (check.result) {
    case "failed":
      return { result: "unreachable", reason: check.reason, ...(check.status && { status: check.status }) };
    case "found": {
      const mention = { ...key, pageUrl, ...check.about };
      await store.saveMention(mention);
      return { result: "saved", mention };
    }
    case "gone":
    case "absent":
      return (await store.deleteMention(key)) ? { result: "removed", key } : reject("source does not link to target");
  }
};

export const handleWebmention = async (env: ReceiveEnv, request: Request, later?: Later): Promise<Response> => {
  if (request.method !== "POST") return new Response("Send a Webmention with POST\n", { status: 405, headers: { allow: "POST" } });
  const incoming = await readForm(request);
  if (!incoming) return reply(reject("expected form-encoded source and target"));

  const accepted = await accept(env, incoming);
  if ("result" in accepted) return reply(accepted);
  const work = verify(env, incoming, accepted.pageUrl);
  if (!later) return reply(await work);
  later.waitUntil(work);
  return new Response("Thank you. The mention will be checked soon\n", { status: 202 });
};

const readForm = async (request: Request): Promise<Incoming | undefined> => {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return undefined;
  const { bytes, truncated } = await readBody(request.body, 16_384);
  if (truncated) return undefined;
  const form = new URLSearchParams(new TextDecoder().decode(bytes));
  const source = form.get("source");
  const target = form.get("target");
  return source && target ? { source, target } : undefined;
};

const reply = (outcome: MentionOutcome) => {
  switch (outcome.result) {
    case "saved":
      return new Response("Mention saved\n");
    case "removed":
      return new Response("Mention removed\n");
    case "rejected":
      return new Response(`${outcome.reason}\n`, { status: 400 });
    case "unreachable":
      // 相手のサーバーが「ない」と答えたなら送り主の側の間違い、返事がないなら、こちらでは分からない
      return new Response("source could not be fetched\n", { status: outcome.status && outcome.status < 500 ? 400 : 502 });
  }
};
