// 流れに出てくる言葉。sara の参照フロー v5 と手書きのノートから、ほぼそのまま写しています。
//
// 決めごとは一つ。
// 「いいえ」も「失敗」も値で返し、名前で見分けられるようにする。
// 例外になるのは自分の側だけ。足元(Store、renderPage)が壊れたときと、渡した値がおかしいとき。

export type Awaitable<T> = T | Promise<T>;

export type Visibility = "public" | "private";

export interface Page {
  url: string;
  body: string;
  author: string;
  visibility: Visibility;
  /** 返事の相手のページ(u-in-reply-to) */
  inReplyTo?: string;
}

/** IndieWeb の外へ流した「かもしれない」の旗 */
export type BridgeHistory = "not-bridged" | "maybe-bridged";

// --- 公開する側 ---

export interface PublishInput {
  page: Page;
  /** 前回の report.nextTargets。はじめての公開なら要りません */
  prevTargets?: readonly string[];
  /** 前回の report.nextBridged */
  prevBridged?: BridgeHistory;
}

/** 前回から今回へ、リンクがどう変わったか。0→1、1→1、1→0 */
export type Change = "new" | "update" | "cancel";

export type Delivery = { target: string; change: Change } & (
  | { result: "delivered" }
  /** いいえ: 相手は Webmention を受けていない */
  | { result: "no-endpoint" }
  /** 失敗: 相手のページを見に行けなかった */
  | { result: "discover-failed"; reason: string }
  /** 失敗: 受け口は見つかったのに、渡せなかった */
  | { result: "send-failed"; reason: string }
);

export type BridgeStatus =
  | { result: "not-used" }
  | { result: "sent" }
  | { result: "retracted" }
  | { result: "failed"; reason: string };

export interface PublishReport {
  url: string;
  html: string;
  deliveries: Delivery[];
  /** いまページにある、家の外へのリンク + 取り消しに失敗した相手 */
  nextTargets: string[];
  bridge: BridgeStatus;
  nextBridged: BridgeHistory;
}

// --- 受け取る側 ---

export interface Incoming {
  source: string;
  target: string;
}

/** 便りの鍵。ページの URL は入れないので、引っ越しても見失いません */
export type MentionKey = Incoming;

export interface Mention extends MentionKey {
  /** いまの置き場所(Store が返した Page の url) */
  pageUrl: string;
  kind: "reply" | "mention";
  /** 知らない人が書いた、ただの文字です。HTML に入れる前に必ずエスケープしてください */
  author: string;
  excerpt: string;
}

export type MentionOutcome =
  | { result: "saved"; mention: Mention }
  | { result: "removed"; key: MentionKey }
  /** いいえ: 便りとして受け取れない(v5 の VerifyErr) */
  | { result: "rejected"; reason: string }
  /** 失敗: 相手のページを確かめられなかった。何も消していません(v5 の FetchErr) */
  | { result: "unreachable"; reason: string; status?: number };

// --- 外から差し込むもの ---

/** 1 ページ分の記録。ばらばらにせず、一度に書いてください */
export interface SavedPage {
  page: Page;
  html: string;
  targets: string[];
  bridged: BridgeHistory;
}

export interface Store {
  /** 通知の前に呼ばれます。targets と bridged は「これから届くかもしれない分」まで含みます */
  savePage(saved: SavedPage): Awaitable<void>;
  /** 公開かどうかは Tsjebi が見るので、非公開のページもそのまま返してください */
  findPage(url: string): Awaitable<Page | undefined>;
  /** 同じ鍵の便りがあれば上書き */
  saveMention(mention: Mention): Awaitable<void>;
  /** 消したら true、もともと無ければ false */
  deleteMention(key: MentionKey): Awaitable<boolean>;
}

/** IndieWeb の外への橋。うまくいかないときは throw してください(記録に残り、便りは止まりません) */
export interface Bridge {
  send(post: { page: Page; html: string; prevBridged: BridgeHistory }): Awaitable<void>;
  retract(url: string): Awaitable<void>;
}
