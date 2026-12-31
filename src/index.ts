import { renderMicroformats2 } from "./microformats.ts";
import { publishPage, type PublishEnv } from "./publish.ts";
import { handleWebmention, receiveMention, type Later } from "./receive.ts";
import { parseHttpUrl } from "./url.ts";
import { createVisit, DEFAULT_LIMITS, systemLookup, type Limits, type Lookup } from "./visit.ts";
import type { Bridge, Incoming, MentionOutcome, PublishInput, PublishReport, Store } from "./types.ts";

export interface TsjebiOptions {
  store: Store;
  /**
   * 自分の家の範囲。一つのサーバーに何軒もあるときに "https://community.example/tsjebi" のように書くと、
   * その外へのリンクには、お隣でも便りが届きます。なければ、同じオリジンの全部が自分の家です
   */
  home?: string;
  /** Page から HTML を作る。なければ renderMicroformats2 */
  renderPage?: PublishEnv["renderPage"];
  bridge?: Bridge;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** 行き先の住所を確かめる方法。なければ、その場の DNS(あれば) */
  lookup?: Lookup;
  /** 内部でも行ってよい相手。手元で試すときに "localhost:3000" のように書きます */
  internalHosts?: readonly string[];
  limits?: Partial<Limits>;
}

export interface Tsjebi {
  publishPage(input: PublishInput): Promise<PublishReport>;
  receiveMention(incoming: Incoming): Promise<MentionOutcome>;
  handleWebmention(request: Request, later?: Later): Promise<Response>;
}

export const createTsjebi = (options: TsjebiOptions): Tsjebi => {
  const { store, home, bridge, renderPage = renderMicroformats2, internalHosts = [] } = options;
  if (home !== undefined && !parseHttpUrl(home)) throw new TypeError(`not an http(s) URL: ${home}`);
  const visit = createVisit({
    fetch: options.fetch ?? ((url, init) => globalThis.fetch(url, init)),
    lookup: options.lookup ?? systemLookup(),
    internalHosts,
    limits: { ...DEFAULT_LIMITS, ...options.limits },
  });
  return {
    publishPage: (input) => publishPage({ store, renderPage, bridge, home, visit }, input),
    receiveMention: (incoming) => receiveMention({ store, visit }, incoming),
    handleWebmention: (request, later) => handleWebmention({ store, visit }, request, later),
  };
};

export { memoryStore, type MemoryStore } from "./memory-store.ts";
export { hCard, hEntry, inReplyTo, renderMicroformats2 } from "./microformats.ts";
export { DEFAULT_LIMITS, type Limits, type Lookup } from "./visit.ts";
export type { Later } from "./receive.ts";
export type * from "./types.ts";
