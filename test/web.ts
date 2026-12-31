// テストのための、小さなうそのインターネット
import { createTsjebi, memoryStore, type Page, type TsjebiOptions } from "../src/index.ts";

type Route = Response | (() => Response | Promise<Response>);

export const html = (body: string, headers: Record<string, string> = {}) => () =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });
export const status = (code: number, headers: Record<string, string> = {}) => () => new Response(null, { status: code, headers });
export const down = () => {
  throw new TypeError("fetch failed");
};

export const fakeWeb = (routes: Record<string, Exclude<Route, Response>>) => {
  const posts: { to: string; source: string | null; target: string | null; body: string }[] = [];
  const visited: string[] = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    visited.push(url);
    if (init.method === "POST") {
      const form = init.body as URLSearchParams;
      posts.push({ to: url, source: form.get("source"), target: form.get("target"), body: form.toString() });
    }
    return (routes[url] ?? status(404))();
  };
  return { fetch, posts, visited, routes };
};

export const setup = (routes: Record<string, Exclude<Route, Response>>, options: Partial<TsjebiOptions> = {}) => {
  const web = fakeWeb(routes);
  const store = memoryStore();
  const tsjebi = createTsjebi({ store, fetch: web.fetch, lookup: () => ["93.184.215.14"], ...options });
  return { ...web, store, tsjebi };
};

export const page = (body: string, more: Partial<Page> = {}): Page => ({
  url: "https://me.example/1",
  body,
  author: "Me",
  visibility: "public",
  ...more,
});
