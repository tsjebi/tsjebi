import { escapeHtml, hasClass, readText, regions, scan, without, type Token } from "./html.ts";
import { parseHttpUrl, splitByUrl } from "./url.ts";
import type { Mention, Page } from "./types.ts";

// --- 書く: h-entry、h-card、u-in-reply-to。どれも、ただの文字列です ---

export const hCard = (name: string) => `<span class="p-author h-card">${escapeHtml(name)}</span>`;

export const inReplyTo = (url: string) =>
  `<a class="u-in-reply-to" href="${escapeHtml(url)}">${escapeHtml(url)}</a>`;

/** body は HTML ではなく、ただの文章として扱います。空行で段落になり、URL はリンクになります */
export const hEntry = (page: Page) =>
  [
    `<article class="h-entry">`,
    page.inReplyTo && `<p>↩ ${inReplyTo(page.inReplyTo)}</p>`,
    `<div class="e-content">${paragraphs(page.body)}</div>`,
    `<p>${hCard(page.author)} <a class="u-url" href="${escapeHtml(page.url)}">${escapeHtml(page.url)}</a></p>`,
    `</article>`,
  ]
    .filter(Boolean)
    .join("\n");

export const renderMicroformats2 = hEntry;

const paragraphs = (body: string) =>
  body
    .split(/\n[ \t]*\n/)
    .filter((block) => block.trim())
    .map((block) => `<p>${linked(block.trim()).replaceAll("\n", "<br>\n")}</p>`)
    .join("\n");

const linked = (text: string) =>
  splitByUrl(text)
    .map((part) => (part.isUrl ? `<a href="${escapeHtml(part.text)}">${escapeHtml(part.text)}</a>` : escapeHtml(part.text)))
    .join("");

// --- 読む ---

const isEntry = (t: Token) => hasClass(t, "h-entry");
const isAuthor = (t: Token) => hasClass(t, "p-author");

/**
 * ページから外へのリンクを集める。
 * h-entry があればその中だけを見るので、ヘッダーやフッターのリンクへは便りが飛びません。
 * 相手が文字どおりに照合できるよう、書いてあるままの形で返します。
 */
export const collectLinks = (html: string, pageUrl: string): string[] => {
  const tokens = scan(html);
  const entry = without(regions(tokens, isEntry)[0] ?? tokens, isAuthor);
  const here = new URL(pageUrl).origin;
  const links = new Set<string>();
  for (const token of entry) {
    if (token.type !== "open" || token.tag !== "a") continue;
    const href = token.attrs.get("href")?.trim();
    const url = href && parseHttpUrl(href, pageUrl);
    if (url && url.origin !== here) links.add(URL.canParse(href) ? href : url.href);
  }
  return [...links];
};

const linkTo = (target: string, base: string) => {
  const wanted = parseHttpUrl(target)?.href;
  return (token: Token) =>
    token.type === "open" &&
    ["href", "src"].some((name) => {
      const value = token.attrs.get(name)?.trim();
      return value !== undefined && parseHttpUrl(value, base)?.href === wanted;
    });
};

/** target への本物のリンクがあれば、書いた人と抜粋を添えて返す。なければ undefined */
export const readMention = (html: string, base: string, target: string): Pick<Mention, "kind" | "author" | "excerpt"> | undefined => {
  const tokens = scan(html);
  const isLink = linkTo(target, base);
  if (!tokens.some(isLink)) return undefined;

  const entry = regions(tokens, isEntry).find((e) => e.some(isLink)) ?? [];
  const first = (within: Token[], name: string) => regions(within, (t) => hasClass(t, name))[0];
  const author = first(entry, "p-author") ?? [];
  const content = first(entry, "p-summary") ?? first(entry, "e-content") ?? first(entry, "p-name") ?? [];
  return {
    kind: regions(entry, (t) => hasClass(t, "u-in-reply-to")).some((r) => r.some(isLink)) ? "reply" : "mention",
    author: shorten(readText(first(author, "p-name") ?? author), 100),
    excerpt: shorten(readText(content), 200),
  };
};

const shorten = (text: string, max: number) => {
  const chars = [...text.slice(0, max * 2 + 2)];
  return chars.length > max ? chars.slice(0, max).join("") + "…" : text;
};
