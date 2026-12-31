import assert from "node:assert/strict";
import { test } from "node:test";
import type { MentionOutcome } from "../src/index.ts";
import { down, html, page, setup, status } from "./web.ts";

const source = "https://you.example/post";
const target = "https://me.example/1";
const letter = html(`<article class="h-entry"><a class="u-in-reply-to" href="${target}">↩</a>
  <a class="p-author h-card" href="/"><img src="/me.png" alt="">You &amp; Co</a><div class="e-content"><p>とても</p><p>よかった</p></div></article>`);

const ready = async (route: ReturnType<typeof html>) => {
  const env = setup({ [source]: route });
  await env.store.savePage({ page: page("hi"), html: "", targets: [], bridged: "not-bridged" });
  await env.store.savePage({ page: page("ひみつ", { url: "https://me.example/secret", visibility: "private" }), html: "", targets: [], bridged: "not-bridged" });
  const post = (form: Record<string, string>, later?: { waitUntil(work: Promise<MentionOutcome>): void }) =>
    env.tsjebi.handleWebmention(new Request("https://me.example/webmention", { method: "POST", body: new URLSearchParams(form) }), later);
  return { ...env, post };
};

test("リンクがあれば残す", async () => {
  const { tsjebi, store } = await ready(letter);
  const mention = { source, target, pageUrl: target, kind: "reply", author: "You & Co", excerpt: "とても よかった" };
  assert.deepEqual(await tsjebi.receiveMention({ source, target }), { result: "saved", mention });
  await tsjebi.receiveMention({ source, target });
  assert.deepEqual([...store.mentions.values()], [mention], "二度届いても一通");
});

test("リンクが消えていれば、あるいは 410 なら片付ける", async () => {
  for (const later of [html("<p>もうない</p>"), status(410)]) {
    const { tsjebi, store, routes } = await ready(letter);
    await tsjebi.receiveMention({ source, target });
    routes[source] = later;
    assert.deepEqual(await tsjebi.receiveMention({ source, target }), { result: "removed", key: { source, target } });
    assert.equal(store.mentions.size, 0);
  }
});

test("404、500、返事なし、大きすぎるページでは、何も消さない", async () => {
  for (const [later, code] of [[status(404), 400], [status(503), 502], [down, 502], [html(" ".repeat(1_000_001)), 502]] as const) {
    const { tsjebi, store, routes, post } = await ready(letter);
    await tsjebi.receiveMention({ source, target });
    routes[source] = later;
    assert.equal((await tsjebi.receiveMention({ source, target })).result, "unreachable");
    assert.equal((await post({ source, target })).status, code);
    assert.equal(store.mentions.size, 1);
  }
});

test("自分から自分へ、知らないページ、非公開のページは、見に行く前に断る", async () => {
  const { tsjebi, visited, post } = await ready(letter);
  assert.equal((await tsjebi.receiveMention({ source: target, target })).result, "rejected");
  const missing = await post({ source, target: "https://me.example/none" });
  const secret = await post({ source, target: "https://me.example/secret" });
  assert.deepEqual([missing.status, await missing.text()], [secret.status, await secret.text()], "非公開と「ない」は見分けられない");
  assert.equal(missing.status, 400);
  assert.deepEqual(visited, []);
});

test("リンクのない便りは 400、はじめから何も残らない", async () => {
  const { post, store } = await ready(html("<p>関係ない話</p>"));
  assert.equal((await post({ source, target })).status, 400);
  assert.equal(store.mentions.size, 0);
});

test("入り口: 形の合わない頼みは 400、POST 以外は 405", async () => {
  const { tsjebi, post } = await ready(letter);
  for (const form of [{}, { source }, { target }, { source: "ftp://x.example/", target }, { source: "なにか", target }]) assert.equal((await post(form as Record<string, string>)).status, 400);
  assert.equal((await post({ source, target, padding: "x".repeat(20_000) })).status, 400);
  const json = new Request("https://me.example/webmention", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  assert.equal((await tsjebi.handleWebmention(json)).status, 400);
  assert.equal((await tsjebi.handleWebmention(new Request("https://me.example/webmention"))).status, 405);
});

test("waitUntil があれば先に 202 を返し、あとで確かめる", async () => {
  const { post, store } = await ready(letter);
  let work: Promise<MentionOutcome> | undefined;
  const response = await post({ source, target }, { waitUntil: (w) => void (work = w) });
  assert.equal(response.status, 202);
  assert.equal(store.mentions.size, 0);
  assert.equal((await work)?.result, "saved");
  assert.equal(store.mentions.size, 1);
});

test("target は届いたとおりに照合する", async () => {
  const link = (href: string) => html(`<a href="${href}">x</a>`);
  const check = async (href: string, wanted: string) => {
    const { tsjebi } = await ready(link(href));
    return (await tsjebi.receiveMention({ source, target: wanted })).result;
  };
  assert.equal(await check(target, target), "saved");
  assert.equal(await check(`${target}#top`, target), "rejected");
  assert.equal(await check(`${target}#top`, `${target}#top`), "saved", "フラグメントは、受け付けるかを決めるときだけ無視する");
  assert.equal(await check(`${target}0`, target), "rejected");
  assert.equal(await check("https://ME.example/1", target), "saved", "同じ URL を指す書き方の違い");
  assert.equal(await check("/1", target), "rejected", "相対 URL は、相手のサイトの中を指す");
});

test("HTML 以外: JSON は値の一致、文章は URL の一致、画像は「分からない」", async () => {
  const as = async (type: string, body: string) => (await (await ready(() => new Response(body, { headers: { "content-type": type } }))).tsjebi.receiveMention({ source, target })).result;
  assert.equal(await as("application/json", JSON.stringify({ a: [{ b: target }] })), "saved");
  assert.equal(await as("application/ld+json", JSON.stringify({ a: `${target}0` })), "rejected");
  assert.equal(await as("application/json", "{こわれた"), "unreachable");
  assert.equal(await as("text/plain", `見て → ${target}。`), "saved");
  assert.equal(await as("text/plain", `${target}0`), "rejected");
  assert.equal(await as("image/png", target), "unreachable");
});

test("コメントや script の中のリンクは、リンクではない", async () => {
  for (const body of [`<!-- <a href="${target}"> -->`, `<script>'<a href="${target}">'</script>`, `<template><a href="${target}"></a></template>`, target]) {
    const { tsjebi } = await ready(html(body));
    assert.equal((await tsjebi.receiveMention({ source, target })).result, "rejected");
  }
});

test("保存に失敗したら throw する", async () => {
  const { store, fetch } = await ready(letter);
  const { tsjebi } = setup({}, { fetch, store: { ...store, saveMention: () => Promise.reject(new Error("disk full")) } });
  await assert.rejects(tsjebi.receiveMention({ source, target }), /disk full/);
});
