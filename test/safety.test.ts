import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { isInternalAddress, isInternalHost } from "../src/address.ts";
import { collectLinks, readMention } from "../src/microformats.ts";
import { houseAt } from "../src/url.ts";
import { createVisit, DEFAULT_LIMITS, systemLookup } from "../src/visit.ts";
import { fakeWeb, html, status } from "./web.ts";

test("内部の住所を見分ける", () => {
  const host = (url: string) => new URL(url).hostname;
  for (const url of [
    "http://localhost/", "http://LOCALHOST./", "http://a.localhost/", "http://127.0.0.1/", "http://127.1/", "http://2130706433/", "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://0/",
    "http://10.0.0.1/", "http://172.31.255.255/", "http://192.168.1.1/", "http://169.254.169.254/", "http://100.64.0.1/", "http://255.255.255.255/",
    "http://[::1]/", "http://[::]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:a00:1]/", "http://[64:ff9b::7f00:1]/", "http://[fe80::1]/", "http://[fd00::1]/", "http://[2002:7f00:1::]/", "http://[2001:db8::1]/",
    "http://redis/", "http://nas.local/", "http://metadata.google.internal/", "http://router.lan/", "http://pi.home.arpa/",
  ]) assert.equal(isInternalHost(host(url)), true, url);
  for (const url of ["http://example.com/", "http://8.8.8.8/", "http://172.32.0.1/", "http://100.128.0.1/", "http://[2606:4700::1111]/", "http://[::ffff:8.8.8.8]/", "http://[64:ff9b::808:808]/", "http://mylocal.example/"])
    assert.equal(isInternalHost(host(url)), false, url);
  assert.equal(isInternalAddress("fe80::1%eth0"), true);
});

const visitor = (routes: Parameters<typeof fakeWeb>[0], lookup = (_: string) => ["93.184.215.14"], internalHosts: string[] = []) => {
  const web = fakeWeb(routes);
  return { ...web, visit: createVisit({ fetch: web.fetch, lookup, internalHosts, limits: DEFAULT_LIMITS }) };
};
const reason = async (work: ReturnType<ReturnType<typeof createVisit>>) => {
  const answer = await work;
  return answer.ok ? `HTTP ${answer.status}` : answer.reason;
};

test("内部へは、直接でも、転送でも、DNS 越しでも行かない", async () => {
  const { visit, visited } = visitor(
    { "https://ok.example/": status(302, { location: "http://169.254.169.254/latest" }) },
    (name) => (name === "sneaky.example" ? ["93.184.215.14", "10.0.0.5"] : name === "nobody.example" ? [] : ["93.184.215.14"]),
  );
  assert.equal(await reason(visit("http://127.0.0.1/")), "internal address");
  assert.equal(await reason(visit("https://sneaky.example/")), "internal address");
  assert.equal(await reason(visit("https://nobody.example/")), "host not found");
  assert.equal(await reason(visit("https://user:pass@ok.example/")), "URL has credentials");
  assert.deepEqual(visited, []);
  assert.equal(await reason(visit("https://ok.example/")), "internal address");
  assert.deepEqual(visited, ["https://ok.example/"]);
});

test("internalHosts は、書いた host:port だけを通す", async () => {
  const { visit } = visitor({ "http://localhost:3000/": html("") }, undefined, ["localhost:3000"]);
  assert.equal(await reason(visit("http://localhost:3000/")), "HTTP 200");
  assert.equal(await reason(visit("http://localhost:3001/")), "internal address");
});

test("転送は 20 回まで", async () => {
  const routes: Parameters<typeof fakeWeb>[0] = { "https://ok.example/20": html("") };
  for (let i = 0; i < 20; i++) routes[`https://ok.example/${i}`] = status(301, { location: `/${i + 1}` });
  assert.equal(await reason(visitor(routes).visit("https://ok.example/0")), "HTTP 200");
  const loop = visitor({ "https://ok.example/": status(301, { location: "/" }) });
  assert.equal(await reason(loop.visit("https://ok.example/")), "too many redirects");
  assert.equal(loop.visited.length, 21);
});

test("終わらないページ、だまったままのサーバー(本物の HTTP で)", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/silent") return;
    response.writeHead(200, { "content-type": "text/html" });
    if (request.url === "/drip") return void response.write("ぽた");
    const pour = () => { while (!response.destroyed && response.write("x".repeat(65_536))); };
    response.on("drain", pour);
    pour();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const visit = createVisit({ fetch: (url, init) => fetch(url, init), lookup: undefined, internalHosts: [host], limits: { ...DEFAULT_LIMITS, timeoutMs: 300 } });
  const endless = await createVisit({ fetch: (url, init) => fetch(url, init), lookup: undefined, internalHosts: [host], limits: DEFAULT_LIMITS })(`http://${host}/endless`);
  assert.ok(endless.ok && endless.truncated && endless.text.length === 1_000_000);
  assert.equal(await reason(visit(`http://${host}/silent`)), "no answer within 300 ms");
  assert.equal(await reason(visit(`http://${host}/drip`)), "no answer within 300 ms");
  server.closeAllConnections?.();
  server.close();
});

test("その場の DNS が使える(localhost を引いてみる)", async () => {
  const lookup = systemLookup();
  assert.ok(lookup);
  assert.ok((await lookup("localhost")).every(isInternalAddress));
});

test("古い文字コードのページも読める", async () => {
  const bytes = new Uint8Array([0x82, 0xb1, 0x82, 0xf1]); // Shift_JIS の「こん」
  const { visit } = visitor({
    "https://ok.example/header": () => new Response(bytes, { headers: { "content-type": "text/html; charset=Shift_JIS" } }),
    "https://ok.example/meta": () => new Response(new Blob([`<meta charset="shift_jis">`, bytes]), { headers: { "content-type": "text/html" } }),
  });
  for (const path of ["header", "meta"]) {
    const answer = await visit(`https://ok.example/${path}`);
    assert.ok(answer.ok && answer.text.endsWith("こん"));
  }
});

test("わざと崩した 1 MB の HTML でも、すぐ読み終わる", () => {
  const fill = (piece: (i: number) => string) => {
    let text = "";
    for (let i = 0; text.length < 1_000_000; i++) text += piece(i);
    return text;
  };
  const nasty: Record<string, string> = {
    深い入れ子: fill(() => "<div class=h-entry>"),
    書式の積み重ね: fill((i) => `<p><b id=${i}>`),
    閉じるだけ: fill(() => "<div>").slice(0, 500_000) + fill(() => "</x>").slice(0, 500_000),
    属性だらけ: `<a ${fill((i) => `a${i}=1 `)}`,
    閉じない引用符: fill(() => `<a href="' `),
    閉じないコメント: fill(() => "<!-- <a "),
    小なりだらけ: fill(() => "<"),
    著者だらけ: "<i class=h-entry>" + fill(() => `<b class="p-author u-in-reply-to e-content">`),
    "script だらけ": fill(() => "<script></scrip>"),
    実体参照: fill(() => "&#x26;&amp"),
    空白だらけ: `<a class="${fill(() => " ")}">`,
  };
  for (const [name, text] of Object.entries(nasty)) {
    const start = performance.now();
    collectLinks(text, "https://me.example/1", houseAt("https://me.example/"));
    readMention(text + `"'--><a href=https://me.example/1>`, "https://you.example/", "https://me.example/1");
    const ms = performance.now() - start;
    assert.ok(ms < 1_500, `${name}: ${Math.round(ms)} ms`);
  }
});
