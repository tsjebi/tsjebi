import { collectLinks } from "./microformats.ts";
import { houseAt, parseHttpUrl } from "./url.ts";
import { reasonOf, type Visit } from "./visit.ts";
import { deliver } from "./webmention.ts";
import type { Awaitable, Bridge, BridgeHistory, BridgeStatus, Change, Delivery, Page, PublishInput, PublishReport, Store } from "./types.ts";

export interface PublishEnv {
  store: Store;
  renderPage: (page: Page) => Awaitable<string>;
  bridge: Bridge | undefined;
  home: string | undefined;
  visit: Visit;
}

/** 描画 → 保存 → 公開かどうか → 知らせる → 報告 */
export const publishPage = async (env: PublishEnv, input: PublishInput): Promise<PublishReport> => {
  const { page, prevTargets = [], prevBridged = "not-bridged" } = input;
  for (const url of [page.url, page.inReplyTo]) {
    if (url !== undefined && !parseHttpUrl(url)) throw new TypeError(`not an http(s) URL: ${url}`);
  }
  const isInside = houseAt(env.home ?? new URL("/", page.url).href);
  if (!isInside(new URL(page.url))) throw new TypeError(`${page.url} is outside home ${env.home}`);
  const isPublic = page.visibility === "public";

  const html = await env.renderPage(page);
  const links = isPublic ? collectLinks(html, page.url, isInside) : [];
  const removed = [...new Set(prevTargets)].filter((target) => !links.includes(target));

  // 知らせる前に、届くかもしれない相手を全部書いておく。
  // ここから先のどこで落ちても、覚えすぎることはあっても、忘れることはない。
  await env.store.savePage({
    page,
    html,
    targets: [...links, ...removed],
    bridged: isPublic && env.bridge ? "maybe-bridged" : prevBridged,
  });

  const send = (change: Change) => (target: string) => deliver(env.visit, page.url, target, change);
  const [active, cancelled, bridged] = await Promise.all([
    Promise.all(links.map((target) => send(prevTargets.includes(target) ? "update" : "new")(target))),
    Promise.all(removed.map(send("cancel"))),
    isPublic ? bridgePublish(env.bridge, prevBridged, page, html) : bridgeRetract(env.bridge, prevBridged, page.url),
  ]);

  return {
    url: page.url,
    html,
    deliveries: [...active, ...cancelled],
    nextTargets: [...links, ...cancelled.filter(isFailure).map(({ target }) => target)],
    ...bridged,
  };
};

const isFailure = ({ result }: Delivery) => result === "discover-failed" || result === "send-failed";

type Bridged = { bridge: BridgeStatus; nextBridged: BridgeHistory };

const bridgePublish = async (bridge: Bridge | undefined, prevBridged: BridgeHistory, page: Page, html: string): Promise<Bridged> => {
  if (!bridge) return { bridge: { result: "not-used" }, nextBridged: prevBridged };
  try {
    await bridge.send({ page, html, prevBridged });
    return { bridge: { result: "sent" }, nextBridged: "maybe-bridged" };
  } catch (error) {
    // 途中で切れただけで、届いているかもしれない
    return { bridge: { result: "failed", reason: reasonOf(error) }, nextBridged: "maybe-bridged" };
  }
};

const bridgeRetract = async (bridge: Bridge | undefined, prevBridged: BridgeHistory, url: string): Promise<Bridged> => {
  if (!bridge || prevBridged === "not-bridged") return { bridge: { result: "not-used" }, nextBridged: prevBridged };
  try {
    await bridge.retract(url);
    return { bridge: { result: "retracted" }, nextBridged: "not-bridged" };
  } catch (error) {
    return { bridge: { result: "failed", reason: reasonOf(error) }, nextBridged: "maybe-bridged" };
  }
};
