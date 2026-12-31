import assert from "node:assert/strict";
import { test } from "node:test";
import { createTsjebi, memoryStore, type Bridge } from "../src/index.ts";
import { down, html, page, setup, status } from "./web.ts";

const withEndpoint = html("", { link: "</wm>; rel=webmention" });
const abc = {
  "https://a.example/": withEndpoint,
  "https://b.example/": withEndpoint,
  "https://c.example/": withEndpoint,
  "https://a.example/wm": status(202),
  "https://b.example/wm": status(200),
  "https://c.example/wm": status(201),
};

test("ノートの例: b は 1→1 で更新、c は 0→1 で新規、a は 1→0 で取り消し", async () => {
  const { tsjebi, posts } = setup(abc);
  const report = await tsjebi.publishPage({
    page: page("https://b.example/ と https://c.example/"),
    prevTargets: ["https://a.example/", "https://b.example/"],
  });
  assert.deepEqual(
    report.deliveries.map(({ target, change, result }) => [target, change, result]),
    [
      ["https://b.example/", "update", "delivered"],
      ["https://c.example/", "new", "delivered"],
      ["https://a.example/", "cancel", "delivered"],
    ],
  );
  assert.deepEqual(report.nextTargets, ["https://b.example/", "https://c.example/"]);
  assert.deepEqual(posts.map((p) => p.source), Array(3).fill("https://me.example/1"));
});

test("非公開にすると、前の相手みんなへ取り消しだけが飛ぶ", async () => {
  const { tsjebi, posts, store } = setup(abc);
  const report = await tsjebi.publishPage({
    page: page("https://c.example/", { visibility: "private" }),
    prevTargets: ["https://a.example/", "https://b.example/", "https://a.example/"],
  });
  assert.deepEqual(posts.map((p) => p.target).sort(), ["https://a.example/", "https://b.example/"]);
  assert.ok(report.deliveries.every((d) => d.change === "cancel"));
  assert.deepEqual(report.nextTargets, []);
  assert.equal(store.pages.get("https://me.example/1")?.page.visibility, "private");
});

test("はじめから非公開なら、どこへも行かない", async () => {
  const { tsjebi, visited } = setup(abc);
  await tsjebi.publishPage({ page: page("https://a.example/", { visibility: "private" }) });
  assert.deepEqual(visited, []);
});

test("「いいえ」と「失敗」が分かれ、失敗した取り消しだけが次に残る", async () => {
  const targets = ["none", "gone", "down", "missing", "refuses", "ok"].map((name) => `https://${name}.example/`);
  const { tsjebi } = setup({
    "https://none.example/": html("<p>hi</p>"),
    "https://gone.example/": status(410),
    "https://down.example/": down,
    "https://refuses.example/": withEndpoint,
    "https://refuses.example/wm": status(500),
    "https://ok.example/": withEndpoint,
    "https://ok.example/wm": status(200),
  });
  const report = await tsjebi.publishPage({ page: page("もう何もない"), prevTargets: targets });
  assert.deepEqual(
    report.deliveries.map((d) => [d.result, "reason" in d ? d.reason : undefined]),
    [
      ["no-endpoint", undefined],
      ["no-endpoint", undefined],
      ["discover-failed", "fetch failed"],
      ["discover-failed", "HTTP 404"],
      ["send-failed", "HTTP 500"],
      ["delivered", undefined],
    ],
  );
  assert.deepEqual(report.nextTargets, ["https://down.example/", "https://missing.example/", "https://refuses.example/"]);
});

test("ページにあるリンクは、送れなくても次に残る", async () => {
  const { tsjebi } = setup({ "https://none.example/": html("") });
  const report = await tsjebi.publishPage({ page: page("https://none.example/ https://down.example/") });
  assert.deepEqual(report.nextTargets, ["https://none.example/", "https://down.example/"]);
});

test("保存が先。通知が始まるときには、届くかもしれない相手がもう書かれている", async () => {
  const store = memoryStore();
  let seen: unknown;
  const tsjebi = createTsjebi({
    store,
    lookup: () => ["93.184.215.14"],
    bridge: { send() {}, retract() {} },
    fetch: async () => {
      const saved = store.pages.get("https://me.example/1");
      seen ??= saved && { targets: [...saved.targets], bridged: saved.bridged };
      return new Response();
    },
  });
  await tsjebi.publishPage({ page: page("https://b.example/"), prevTargets: ["https://a.example/"] });
  assert.deepEqual(seen, { targets: ["https://b.example/", "https://a.example/"], bridged: "maybe-bridged" });
});

test("保存に失敗したら、だれにも知らせずに throw する", async () => {
  const { tsjebi, visited } = setup(abc, {
    store: { ...memoryStore(), savePage: () => Promise.reject(new Error("disk full")) },
  });
  await assert.rejects(tsjebi.publishPage({ page: page("https://a.example/") }), /disk full/);
  assert.deepEqual(visited, []);
});

test("通知の途中で落ちても、次の公開で取り消しまで届く", async () => {
  const store = memoryStore();
  let sent = false;
  const bridge: Bridge = { send: () => void (sent = true), retract: () => void (sent = false) };
  // b へ渡した直後に電源が落ちる: 返事は永遠に来ず、report も受け取れない
  const dying = createTsjebi({ store, bridge, fetch: () => new Promise(() => {}), lookup: () => ["93.184.215.14"], limits: { timeoutMs: 1e9 } });
  void dying.publishPage({ page: page("https://b.example/"), prevTargets: ["https://a.example/"] });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(sent, true);

  // 起き直して、保存してあった分だけを頼りに非公開にする
  const saved = store.pages.get("https://me.example/1")!;
  const { tsjebi, posts } = setup(abc, { store, bridge });
  const report = await tsjebi.publishPage({
    page: page("", { visibility: "private" }),
    prevTargets: saved.targets,
    prevBridged: saved.bridged,
  });
  assert.deepEqual(posts.map((p) => p.target).sort(), ["https://a.example/", "https://b.example/"]);
  assert.equal(sent, false);
  assert.equal(report.nextBridged, "not-bridged");
});

test("橋: 使う、使わない、失敗する、取り消す", async () => {
  const calls: string[] = [];
  const good: Bridge = { send: ({ prevBridged }) => void calls.push(`send ${prevBridged}`), retract: (url) => void calls.push(`retract ${url}`) };
  const bad: Bridge = { send: () => { throw new Error("send broke"); }, retract: async () => { throw new Error("retract broke"); } };
  const run = async (bridge: Bridge | undefined, visibility: "public" | "private", prevBridged: "not-bridged" | "maybe-bridged") => {
    const report = await setup({}, bridge && { bridge }).tsjebi.publishPage({ page: page("", { visibility }), prevBridged });
    return [report.bridge, report.nextBridged];
  };
  assert.deepEqual(await run(undefined, "public", "maybe-bridged"), [{ result: "not-used" }, "maybe-bridged"]);
  assert.deepEqual(await run(undefined, "private", "maybe-bridged"), [{ result: "not-used" }, "maybe-bridged"]);
  assert.deepEqual(await run(good, "public", "not-bridged"), [{ result: "sent" }, "maybe-bridged"]);
  assert.deepEqual(await run(good, "private", "maybe-bridged"), [{ result: "retracted" }, "not-bridged"]);
  assert.deepEqual(await run(good, "private", "not-bridged"), [{ result: "not-used" }, "not-bridged"]);
  assert.deepEqual(await run(bad, "public", "not-bridged"), [{ result: "failed", reason: "send broke" }, "maybe-bridged"]);
  assert.deepEqual(await run(bad, "private", "maybe-bridged"), [{ result: "failed", reason: "retract broke" }, "maybe-bridged"]);
  assert.deepEqual(calls, ["send not-bridged", "retract https://me.example/1"]);
});

test("橋が壊れていても、Webmention は届く", async () => {
  const { tsjebi } = setup(abc, { bridge: { send: () => Promise.reject(new Error("no")), retract() {} } });
  const report = await tsjebi.publishPage({ page: page("https://a.example/") });
  assert.equal(report.deliveries[0]?.result, "delivered");
});

test("http(s) でない URL のページは公開できない", async () => {
  const { tsjebi, store } = setup({});
  await assert.rejects(tsjebi.publishPage({ page: page("", { url: "/notes/1" }) }), TypeError);
  await assert.rejects(tsjebi.publishPage({ page: page("", { inReplyTo: "javascript:alert(1)" }) }), TypeError);
  assert.equal(store.pages.size, 0);
});
