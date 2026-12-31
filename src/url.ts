/** http(s) の URL だけを通す */
export const parseHttpUrl = (text: string, base?: string): URL | undefined => {
  if (!URL.canParse(text, base)) return undefined;
  const url = new URL(text, base);
  return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
};

/**
 * home から始まる URL を「自分の家の中」とする。
 * /tsjebi なら、/tsjebi と /tsjebi/notes/1 は中、/tsjebi2 や /Tsjebi はご近所です。
 */
export const houseAt = (home: string) => {
  const { origin, pathname } = new URL(home);
  const path = pathname.replace(/\/+$/, "");
  return (url: URL) => url.origin === origin && (url.pathname === path || url.pathname.startsWith(`${path}/`));
};

/**
 * 文章の中の URL を見つける。
 * 「https://b.example/を見て」のように日本語が続いても切れるよう、ASCII の範囲だけを URL とみなします。
 */
export const splitByUrl = (text: string): { text: string; isUrl: boolean }[] => {
  const parts: { text: string; isUrl: boolean }[] = [];
  let at = 0;
  for (const match of text.matchAll(/https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+/gi)) {
    const url = trimEnd(match[0]);
    if (!parseHttpUrl(url)) continue;
    if (match.index > at) parts.push({ text: text.slice(at, match.index), isUrl: false });
    parts.push({ text: url, isUrl: true });
    at = match.index + url.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), isUrl: false });
  return parts;
};

/** 文末の句読点と、開いていない「)」は URL に含めない */
const trimEnd = (url: string) => {
  let extra = url.split(")").length - url.split("(").length;
  let end = url.length;
  for (; end > 0; end--) {
    const last = url[end - 1]!;
    if (last === ")" && extra > 0) extra--;
    else if (!".,;:!?'".includes(last)) break;
  }
  return url.slice(0, end);
};
