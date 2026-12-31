import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMicroformats2 } from "../src/index.ts";
import { collectLinks, readMention } from "../src/microformats.ts";
import { houseAt } from "../src/url.ts";
import { page } from "./web.ts";

const links = (html: string) => collectLinks(html, "https://me.example/1", houseAt("https://me.example/"));

test("書いた文字は、ぜんぶ文字のまま出る", () => {
  const html = renderMicroformats2(page(`<script>alert("x")</script> & 'y'`, { author: `"><img onerror=x>`, inReplyTo: `https://b.example/"onclick="x` }));
  assert.doesNotMatch(html, /<script|<img|"onclick/);
  assert.match(html, /class="p-author h-card"/);
  assert.match(html, /class="u-in-reply-to"/);
});

test("文章の中の URL がリンクになる。日本語や句読点は巻き込まない", () => {
  const html = renderMicroformats2(page("https://a.example/を見て。(https://b.example/x) https://c.example/A_(b)、https://d.example/?q=1&r=2."));
  assert.deepEqual(links(html), ["https://a.example/", "https://b.example/x", "https://c.example/A_(b)", "https://d.example/?q=1&r=2"]);
});

test("集めるのは h-entry の中の、外へのリンクだけ", () => {
  assert.deepEqual(
    links(`<nav><a href="https://nav.example/">n</a></nav>
      <article class="post h-entry"><article><a href=//b.example/x>b</a></article>
        <a class="p-author h-card" href="https://author.example/">me</a>
        <a href="/about">about</a><a href="https://me.example/2">2</a><a href="#x">x</a><a href="mailto:x@y.example">m</a>
        <a href=" https://c.example ">c</a><a href="https://c.example">c</a></article>
      <a href="https://footer.example/">f</a>`),
    ["https://b.example/x", "https://c.example"],
    "書いてあるままの形で、重ならずに",
  );
  assert.deepEqual(links(`<a href="https://a.example/">h-entry がなければ全部</a>`), ["https://a.example/"]);
});

test("自分の書いたページを、自分で読み戻せる", () => {
  const html = renderMicroformats2(page("こんにちは", { author: "しろ & くろ", inReplyTo: "https://b.example/" }));
  assert.deepEqual(readMention(html, "https://me.example/1", "https://b.example/"), { kind: "reply", author: "しろ & くろ", excerpt: "こんにちは" });
});

test("長い便りは短くする。絵文字は割らない", () => {
  const html = `<div class=h-entry><p class=e-content>${"🐦".repeat(300)}<a href=https://b.example/></a></p></div>`;
  assert.equal(readMention(html, "https://me.example/1", "https://b.example/")?.excerpt, "🐦".repeat(200) + "…");
});

test("最後の / があってもなくても、同じサイトの入り口", () => {
  for (const [href, target] of [["https://b.example", "https://b.example/"], ["https://b.example/", "https://b.example"]] as const)
    assert.ok(readMention(`<a href="${href}">b</a>`, "https://me.example/1", target));
});
