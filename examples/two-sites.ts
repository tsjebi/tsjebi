// node examples/two-sites.ts
// 二軒の家を建てて、便りが行って、書き直されて、片付くまでを見ます。
import { openSite } from "./site.ts";

const neighbours: string[] = [];
const alice = await openSite(neighbours);
const bob = await openSite(neighbours);

const bobPage = `${bob.url}/hello`;
await bob.tsjebi.publishPage({ page: { url: bobPage, body: "はじめまして", author: "Bob", visibility: "public" } });

const note = `${alice.url}/notes/1`;
const lookAtBob = (when: string) => {
  const mentions = [...bob.store.mentions.values()];
  console.log(when, mentions.length === 0 ? "(軒先はしずか)" : mentions.map((m) => `[${m.kind}] ${m.author}「${m.excerpt}」`).join(" "));
};
const publish = async (body: string, visibility: "public" | "private" = "public") => {
  const saved = alice.store.pages.get(note);
  const report = await alice.tsjebi.publishPage({
    page: { url: note, body, author: "Alice", visibility, ...(body.includes(bobPage) && { inReplyTo: bobPage }) },
    ...(saved && { prevTargets: saved.targets }),
  });
  alice.store.pages.get(note)!.targets = report.nextTargets;
  for (const { change, result, target } of report.deliveries) console.log(`  ${change} → ${target}: ${result}`);
};

lookAtBob("はじめ      ");
await publish(`読みました ${bobPage}`);
lookAtBob("0→1 新しい便り");
await publish(`もう一度読みました ${bobPage}`);
lookAtBob("1→1 書き直し ");
await publish("リンクを外しました");
lookAtBob("1→0 取り消し ");

await alice.close();
await bob.close();
