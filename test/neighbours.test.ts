import assert from "node:assert/strict";
import { test } from "node:test";
import { openSite } from "../examples/site.ts";
import { createTsjebi } from "../src/index.ts";
import { page, setup } from "./web.ts";

const home = "https://community.example/tsjebi";
const targets = async (body: string, home?: string) => {
  const { tsjebi } = setup({}, home === undefined ? {} : { home });
  return (await tsjebi.publishPage({ page: page(body, { url: "https://community.example/tsjebi/notes/1" }) })).nextTargets;
};
const at = (path: string) => `https://community.example${path}`;

test("家の中へは送らず、ご近所へは送る", async () => {
  const inside = [home, at("/tsjebi/"), at("/tsjebi/notes/2"), at("/tsjebi?page=2"), at("/tsjebi#top"), "https://COMMUNITY.example:443/tsjebi", at("/tabi/../tsjebi/x")];
  const outside = [at("/tabi"), at("/tsjebi2"), at("/tsjebi-old/1"), at("/Tsjebi"), at("/"), at("/tsjebi/../tabi/1"), "http://community.example/tsjebi", "https://tabi.example/tsjebi"];
  for (const written of [home, `${home}/`, "https://Community.example/tsjebi/?x#y"]) {
    assert.deepEqual(await targets([...inside, ...outside].join(" "), written), outside, written);
  }
});

test("home がなければ、同じオリジンの全部が自分の家", async () => {
  assert.deepEqual(await targets(`${at("/tabi")} https://tabi.example/`), ["https://tabi.example/"]);
  assert.deepEqual(await targets(`${at("/tabi")} https://tabi.example/`, "https://community.example"), ["https://tabi.example/"]);
});

test("家の外のページは、その家からは公開できない", async () => {
  const { tsjebi, store, visited } = setup({}, { home });
  for (const visibility of ["public", "private"] as const) {
    await assert.rejects(tsjebi.publishPage({ page: page("", { url: at("/tsjebi2/1"), visibility }), prevTargets: [at("/tabi")] }), TypeError);
  }
  assert.equal(store.pages.size, 0);
  assert.deepEqual(visited, []);
  assert.throws(() => setup({}, { home: "/tsjebi" }), TypeError);
});

test("一つの軒先の二軒: 新規、更新、取り消し、非公開が、同じサーバーと同じ Store の中で届く", async () => {
  const hosts: string[] = [];
  const site = await openSite(hosts);
  try {
    const house = (path: string) => createTsjebi({ store: site.store, internalHosts: hosts, home: site.url + path });
    const [tsjebi, tabi] = [house("/tsjebi"), house("/tabi")];
    const source = `${site.url}/tsjebi/notes/1`;
    const target = `${site.url}/tabi`;
    await tabi.publishPage({ page: { url: target, body: "旅のしおり", author: "Tabi", visibility: "public" } });

    const publish = async (body: string, visibility: "public" | "private" = "public") => {
      const prevTargets = site.store.pages.get(source)?.targets ?? [];
      const report = await tsjebi.publishPage({ page: { url: source, body, author: "Tsjebi", visibility }, prevTargets });
      site.store.pages.get(source)!.targets = report.nextTargets;
      return report.deliveries.map(({ change, result }) => `${change} ${result}`);
    };
    const letters = () => [...site.store.mentions.values()].map((m) => [m.author, m.target, m.excerpt.split(" ")[0]]);

    assert.deepEqual(await publish(`いいね ${target} ${site.url}/tsjebi`), ["new delivered"], "自分の家へは送らない");
    assert.deepEqual(letters(), [["Tsjebi", target, "いいね"]]);
    assert.deepEqual(await publish(`とてもいいね ${target}`), ["update delivered"]);
    assert.deepEqual(letters(), [["Tsjebi", target, "とてもいいね"]]);
    assert.deepEqual(await publish("リンクを外しました"), ["cancel delivered"]);
    assert.deepEqual(letters(), []);
    await publish(`また ${target}`);
    assert.equal(letters().length, 1);
    assert.deepEqual(await publish("", "private"), ["cancel delivered"]);
    assert.deepEqual(letters(), []);
  } finally {
    await site.close();
  }
});

test("自分で作った HTML の相対リンクでも、ご近所に届く", async () => {
  const hosts: string[] = [];
  const site = await openSite(hosts);
  try {
    const tsjebi = createTsjebi({ store: site.store, internalHosts: hosts, home: `${site.url}/tsjebi`, renderPage: ({ body }) => body });
    await site.tsjebi.publishPage({ page: { url: `${site.url}/tabi`, body: "", author: "Tabi", visibility: "public" } });
    const report = await tsjebi.publishPage({ page: page(`<a href="/tabi">お隣</a><a href="/tsjebi/about">うち</a>`, { url: `${site.url}/tsjebi` }) });
    assert.deepEqual(report.deliveries, [{ target: `${site.url}/tabi`, change: "new", result: "delivered" }]);
    assert.equal(site.store.mentions.size, 1);
  } finally {
    await site.close();
  }
});
