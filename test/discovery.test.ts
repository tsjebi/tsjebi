// webmention.rocks の Discovery Test 1–23 の題を、手元で組み立て直したもの(本物のサイトへは行きません)
import assert from "node:assert/strict";
import { test } from "node:test";
import { html, page, setup, status } from "./web.ts";

const T = "https://rocks.example/test/1";
const E = "https://rocks.example/test/1/webmention";
const cases: [string, ReturnType<typeof html>, string?][] = [
  ["1 Link ヘッダー、引用符なし、相対", html("", { link: "</test/1/webmention>; rel=webmention" })],
  ["2 Link ヘッダー、引用符なし、絶対", html("", { link: `<${E}>; rel=webmention` })],
  ["3 link 要素、相対", html(`<link rel="webmention" href="/test/1/webmention">`)],
  ["4 link 要素、絶対", html(`<link rel="webmention" href="${E}">`)],
  ["5 a 要素、相対", html(`<a rel="webmention" href="/test/1/webmention">x</a>`)],
  ["6 a 要素、絶対", html(`<a href="${E}" rel="webmention">x</a>`)],
  ["7 ヘッダー名の大文字小文字", html("", { LinK: `<${E}>; rel=webmention` })],
  ["8 Link ヘッダー、引用符つき", html("", { link: `<${E}>; rel="webmention"` })],
  ["9 link 要素に rel が複数", html(`<link rel="webmention somethingelse" href="${E}">`)],
  ["10 Link ヘッダーに rel が複数", html("", { link: `<${E}>; rel="webmention somethingelse"` })],
  ["11 ヘッダー、link、a のうちヘッダーが先", html(`<link rel=webmention href=/bad><a rel=webmention href=/bad>`, { link: `<${E}>; rel=webmention` })],
  ["12 rel は完全一致", html(`<link rel="not-webmention" href="/bad"><link rel="webmention" href="${E}">`)],
  ["13 コメントの中は数えない", html(`<!-- <a href="/bad" rel="webmention"></a> --><a href="${E}" rel="webmention">x</a>`)],
  ["14 エスケープされた HTML は数えない", html(`<code>&lt;a href="/bad" rel="webmention"&gt;</code><a href="${E}" rel="webmention">x</a>`)],
  ["15 href が空なら、そのページ自身", html(`<link rel="webmention" href="">`), T],
  ["16 a が先、link が後", html(`<a href="${E}" rel="webmention">x</a><link rel="webmention" href="/bad">`)],
  ["17 link が先、a が後", html(`<link rel="webmention" href="${E}"><a href="/bad" rel="webmention">x</a>`)],
  ["18 Link ヘッダーが複数本", () => {
    const headers = new Headers({ "content-type": "text/html" });
    headers.append("link", "</bad>; rel=other");
    headers.append("link", `<${E}>; rel=webmention`);
    return new Response("", { headers });
  }],
  ["19 一本の Link ヘッダーに複数の値", html("", { link: `</bad>; rel="other", <${E}>; rel="webmention"` })],
  ["20 href のない link は飛ばす", html(`<link rel="webmention"><a href="${E}" rel="webmention">x</a>`)],
  ["21 クエリは URL に残し、本文には混ぜない", html(`<link rel="webmention" href="${E}?query=yes">`), `${E}?query=yes`],
  ["22 今の場所からの相対パス", html(`<link rel="webmention" href="1/webmention">`)],
  ["引用符の中にまぎれた rel", html(`<link rel=webmention href=${E}>`, { link: `</bad>; title="a, b; rel=webmention"` })],
  ["script と textarea の中は数えない", html(`<script>"<a rel=webmention href=/bad>"</script><textarea><a rel=webmention href=/bad></textarea><a rel=webmention href=${E}>`)],
  ["&amp; を含む受け口", html(`<link rel=webmention href="${E}?a=1&amp;b=2">`), `${E}?a=1&b=2`],
];

for (const [name, route, endpoint = E] of cases) {
  test(name, async () => {
    const { tsjebi, posts } = setup({ [T]: route, [endpoint]: endpoint === T ? route : status(202) });
    const { deliveries } = await tsjebi.publishPage({ page: page(T) });
    assert.equal(deliveries[0]?.result, "delivered");
    assert.deepEqual(posts, [{ to: endpoint, source: "https://me.example/1", target: T, body: new URLSearchParams({ source: "https://me.example/1", target: T }).toString() }]);
  });
}

test("23 転送された先からの相対 URL。target は書いたとおりのまま", async () => {
  const from = "https://rocks.example/test/23/page";
  const { tsjebi, posts } = setup({
    [from]: status(302, { location: "/test/23/page/abc" }),
    "https://rocks.example/test/23/page/abc": html(`<link rel="webmention" href="abc/webmention">`),
    "https://rocks.example/test/23/page/abc/webmention": status(200),
  });
  await tsjebi.publishPage({ page: page(from) });
  assert.deepEqual(posts.map((p) => [p.to, p.target]), [["https://rocks.example/test/23/page/abc/webmention", from]]);
});

test("受け口が http(s) でなければ、受け口なしと同じ", async () => {
  const { tsjebi } = setup({ [T]: html(`<a rel=webmention href="mailto:hi@example.com">`) });
  assert.equal((await tsjebi.publishPage({ page: page(T) })).deliveries[0]?.result, "no-endpoint");
});

test("受け口への 307 は POST のまま運び直し、302 は失敗にする", async () => {
  const { tsjebi, posts } = setup({
    [T]: html("", { link: "</moved>; rel=webmention" }),
    "https://rocks.example/moved": status(307, { location: E }),
    [E]: status(202),
  });
  assert.equal((await tsjebi.publishPage({ page: page(T) })).deliveries[0]?.result, "delivered");
  assert.equal(posts[1]?.target, T);
  const other = setup({ [T]: html("", { link: "</moved>; rel=webmention" }), "https://rocks.example/moved": status(302, { location: E }), [E]: status(202) });
  assert.equal((await other.tsjebi.publishPage({ page: page(T) })).deliveries[0]?.result, "send-failed");
});

test("大きすぎて最後まで読めないページは、「受け口なし」と言い切らない", async () => {
  const { tsjebi } = setup({ [T]: html(" ".repeat(1_000_001) + `<link rel=webmention href="${E}">`) });
  assert.equal((await tsjebi.publishPage({ page: page(T) })).deliveries[0]?.result, "discover-failed");
});
