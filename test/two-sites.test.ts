import assert from "node:assert/strict";
import { test } from "node:test";
import { openSite } from "../examples/site.ts";

test("二つのサイトの間を、便りが本当の HTTP で行き来する", async () => {
  const neighbours: string[] = [];
  const alice = await openSite(neighbours);
  const bob = await openSite(neighbours);
  try {
    const target = `${bob.url}/hello`;
    const source = `${alice.url}/notes/1`;
    await bob.tsjebi.publishPage({ page: { url: target, body: "はじめまして", author: "Bob", visibility: "public" } });

    const publish = async (body: string, visibility: "public" | "private" = "public") => {
      const prevTargets = alice.store.pages.get(source)?.targets ?? [];
      const report = await alice.tsjebi.publishPage({ page: { url: source, body, author: "Alice", visibility }, prevTargets });
      alice.store.pages.get(source)!.targets = report.nextTargets;
      return report.deliveries.map(({ change, result }) => `${change} ${result}`);
    };
    const letters = () => [...bob.store.mentions.values()].map((m) => `${m.author}: ${m.excerpt}`);

    assert.deepEqual(await publish(`読みました ${target}`), ["new delivered"]);
    assert.deepEqual(letters(), [`Alice: 読みました ${target}`]);

    assert.deepEqual(await publish(`もう一度 ${target}`), ["update delivered"]);
    assert.deepEqual(letters(), [`Alice: もう一度 ${target}`]);

    assert.deepEqual(await publish("リンクを外しました"), ["cancel delivered"]);
    assert.deepEqual(letters(), []);

    await publish(`また ${target}`);
    assert.equal(letters().length, 1);
    assert.deepEqual(await publish(`また ${target}`, "private"), ["cancel delivered"], "非公開は 410 で伝わる");
    assert.deepEqual(letters(), []);
  } finally {
    await alice.close();
    await bob.close();
  }
});
