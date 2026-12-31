// HTML を前から一度だけ読む、小さな読み取り。木は作りません。
//
// 木を作る解析器は、わざと崩した数十 KB の HTML で何秒も止まることがあります。
// ここで読むのは知らない人のページなので、どんな入力でも長さに比例した時間で終わることを選びました。

export type Token =
  | { type: "open"; tag: string; attrs: Map<string, string> }
  | { type: "close"; tag: string }
  | { type: "text"; text: string };

const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
// 中身をタグとして読まない要素。template の中身も、画面には出てこないので同じ扱いにする
const RAW = new Set("script style textarea title xmp iframe noembed noframes template".split(" "));
const BREAKS = new Set("address article blockquote br dd div dt h1 h2 h3 h4 h5 h6 li ol p pre section td th tr ul".split(" "));

export const scan = (html: string): Token[] => {
  const tokens: Token[] = [];
  let at = 0;
  const text = (end: number) => {
    if (end > at) tokens.push({ type: "text", text: decode(html.slice(at, end)) });
  };
  const after = (mark: RegExp, from: number) => {
    mark.lastIndex = from;
    return mark.exec(html) ? mark.lastIndex : html.length;
  };

  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt < 0) {
      text(html.length);
      break;
    }
    const next = html[lt + 1] ?? "";
    if (/[a-z]/i.test(next)) {
      text(lt);
      const open = readTag(html, lt + 1);
      if (!open) break; // 閉じないまま終わったタグは、無かったことにする
      tokens.push({ type: "open", tag: open.tag, attrs: open.attrs });
      at = open.end;
      if (RAW.has(open.tag)) at = skipRaw(html, at, open.tag);
    } else if (next === "/" && /[a-z]/i.test(html[lt + 2] ?? "")) {
      text(lt);
      const close = readTag(html, lt + 2);
      if (!close) break;
      tokens.push({ type: "close", tag: close.tag });
      at = close.end;
    } else if (html.startsWith("<!--", lt)) {
      text(lt);
      const short = /^<!--(?:>|->)/.exec(html.slice(lt, lt + 6));
      at = short ? lt + short[0].length : after(/--!?>/g, lt + 4);
    } else if (next === "!" || next === "?" || next === "/") {
      text(lt);
      at = after(/>/g, lt);
    } else {
      text(lt + 1); // ただの「<」
      at = lt + 1;
    }
  }
  return tokens;
};

const readTag = (html: string, from: number) => {
  const name = /[^\t\n\f\r />]+/y;
  name.lastIndex = from;
  const tag = name.exec(html)![0].toLowerCase();
  const attrs = new Map<string, string>();
  const attr = /[\t\n\f\r /]*(?:(>)|([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >"'][^\t\n\f\r >]*))?)?)/y;
  attr.lastIndex = name.lastIndex;
  for (let m = attr.exec(html); m; m = attr.exec(html)) {
    if (m[1]) return { tag, attrs, end: attr.lastIndex };
    const key = m[2]!.toLowerCase();
    if (!attrs.has(key)) attrs.set(key, decode(m[3] ?? m[4] ?? m[5] ?? ""));
  }
  return undefined;
};

const skipRaw = (html: string, from: number, tag: string) => {
  const end = new RegExp(`</${tag}(?=[\\t\\n\\f\\r />])`, "gi");
  end.lastIndex = from;
  return end.exec(html)?.index ?? html.length;
};

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", middot: "·", copy: "©",
};

const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z]{2,6}));/gi, (whole, hex, dec, name) => {
    if (name) return Object.hasOwn(NAMED, name) ? NAMED[name]! : whole;
    const code = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "\ufffd" : String.fromCodePoint(code);
  });

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const hasClass = (token: Token, name: string) =>
  token.type === "open" && words(token.attrs.get("class")).includes(name);

export const words = (value: string | undefined) => (value ?? "").split(/[\t\n\f\r ]+/).filter(Boolean);

/** test に合う要素を、入れ子にせず前から順に切り出す */
export const regions = (tokens: Token[], test: (token: Token) => boolean): Token[][] => {
  const found: Token[][] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!test(tokens[i]!)) continue;
    const end = endOf(tokens, i);
    found.push(tokens.slice(i, end));
    i = end - 1;
  }
  return found;
};

/** test に合う要素を、中身ごと取り除く */
export const without = (tokens: Token[], test: (token: Token) => boolean): Token[] => {
  const kept: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (test(tokens[i]!)) i = endOf(tokens, i) - 1;
    else kept.push(tokens[i]!);
  }
  return kept;
};

const endOf = (tokens: Token[], start: number) => {
  const first = tokens[start]!;
  if (first.type !== "open" || VOID.has(first.tag)) return start + 1;
  let depth = 0;
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.type === "text" || token.tag !== first.tag) continue;
    depth += token.type === "open" ? 1 : -1;
    if (depth === 0) return i + 1;
  }
  return tokens.length;
};

/** 画面で読める文字だけを、一行にして取り出す */
export const readText = (tokens: Token[]) =>
  tokens
    .map((t) => {
      if (t.type === "text") return t.text;
      if (t.type === "open" && t.tag === "img") return t.attrs.get("alt") ?? "";
      return BREAKS.has(t.tag) ? " " : "";
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
