// 手元で動く、いちばん小さなサイト。ページを出し、便りを受け取る口を一つ持ちます。
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createTsjebi, memoryStore } from "../src/index.ts";

export const openSite = async (internalHosts: string[]) => {
  const store = memoryStore();
  const tsjebi = createTsjebi({ store, internalHosts });

  const respond = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/webmention") return tsjebi.handleWebmention(request);
    const saved = store.pages.get(url.href);
    if (!saved) return new Response("not found", { status: 404 });
    // 非公開にしたページは 410。受け手が便りを片付ける合図になります
    if (saved.page.visibility === "private") return new Response("gone", { status: 410 });
    return new Response(saved.html, {
      headers: { "content-type": "text/html; charset=utf-8", link: `</webmention>; rel="webmention"` },
    });
  };

  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const response = await respond(
      new Request(`http://${incoming.headers.host}${incoming.url}`, {
        method: incoming.method ?? "GET",
        headers: incoming.headers as Record<string, string>,
        ...(chunks.length > 0 && { body: Buffer.concat(chunks) }),
      }),
    );
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  internalHosts.push(host);
  return {
    url: `http://${host}`,
    tsjebi,
    store,
    close: () => {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(resolve));
    },
  };
};
