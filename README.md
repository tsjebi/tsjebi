# Tsjebi · :져비 · 燕

日本語 | [한국어](README.ko.md)

> ひとりひとりの声と歩幅を大切にし、人と人とのやさしい繋がりが、これからも心地よく続いていく道具を届ける。

**Tsjebi**（ツョビ / ジェビ、:져비、燕）は、TypeScript で書く、独立した IndieWeb ライブラリです。  
個人のサイトや小さなサーバーが、Microformats2 と Webmention を通じて互いに直接便りを交わせる仕組みを、Web 標準（`Fetch`・`Request`・`Response`）の上で軽やかに提供します。

名前の由来は **TypeScript (`Ts`)** と、ツバメを意味する中世韓国語 **:져비 (`tsjebi`, 現代語: 제비)** の重ね合わせです。`:져비` は、ハングルを世に送り出した『訓民正音解例』（1446年）の用字例にも「:져비爲燕」（:져비は燕のこと）として記されている言葉です。頭の `:` は区切りではなく、上声という声の調子を示す点（方点）です。軒先から軒先へ静かに便りを運ぶツバメのように、言葉を書く人のそばで裏方として働く道具を目指しています。

> 最初の動く版ができました。npm にはまだ出していないので、いまは手元で試せます。

```sh
npm install
npm run example   # 二軒の家の間を、便りが行って、書き直されて、片付くまで
npm test
```

## 特徴

- **自分の歩幅で始められる独立コア**  
  Microformats2 の生成と読み取り、Webmention の送受信を単体で完結させています。ほかのパッケージには依存しません。Node.js（22.18 以上）、Deno、Bun、Cloudflare Workers（いまのところ、手元の実行環境で確認）で動き、`Request` を渡せるサイトやフレームワークへ必要な分だけ組み込めます。
- **つなぎたいときに差し込める橋（オプション連携）**  
  ActivityPub / Fediverse などとの連携は、コアの外側から差し込む `bridge` として設計しています。IndieWeb 単体で静かに使い続けることも、Fediverse へ窓をひらくことも自由に選べます。Fedify 用のアダプタ（`@tsjebi/fedify`）は、まだありません。
- **公開したあとの時間にも寄り添う**  
  ページの更新、リンクの削除、非公開への切り替えまで含めて、前回の送り先を次へ引き継ぎながらひとつの循環として扱います。

## 使い方

```ts
import { createTsjebi, memoryStore } from "tsjebi";

const store = memoryStore(); // 試すとき用。本番では、同じ 4 つの関数を自分のデータベースで
const tsjebi = createTsjebi({ store });

// ページを保存してから、リンク先へ Webmention を送る（更新・非公開化も同じ呼び方）
const url = "https://example.com/notes/1";
const report = await tsjebi.publishPage({
  page: { url, body: "https://b.example/ を読みました", author: "しろ", visibility: "public" },
  prevTargets: store.pages.get(url)?.targets ?? [],
});

// 次に公開・更新するときのために、送り先を覚えておく
store.pages.get(url)!.targets = report.nextTargets;

// 外部からの Webmention を受け取って検証・保存（または取り消し）する
app.post("/webmention", (c) => tsjebi.handleWebmention(c.req.raw));
```

`renderPage` を渡すと、HTML を自分で作れます。渡さなければ、`h-entry`、`h-card`、`u-in-reply-to` のついた小さな HTML になります。

### 同じ軒先に、何軒もあるとき

`https://community.example/tsjebi` と `/tabi` のように、一つのオリジンに何軒もあるなら、家ごとに `home` を書きます。家の外へのリンクには、お隣でも便りが届きます。

```ts
const house = (home: string) => createTsjebi({ store, home });

await house("https://community.example/tsjebi").publishPage({
  page: { url: "https://community.example/tsjebi/notes/1", body: "お隣の https://community.example/tabi へ", author: "しろ", visibility: "public" },
});
```

書かなければ、同じオリジンの全部が自分の家です。受け口は、軒先に一つあれば足ります。

### サイトの側でしてほしいこと

1. **受け口を知らせる:** ページに `Link: </webmention>; rel="webmention"` を付けてください。
2. **非公開にしたページは 410 で答える:** 404 のままだと、相手は「たまたま見えないだけ」と考えて、便りを残します。
3. **届いた名前と抜粋はエスケープする:** `author` と `excerpt` は、知らない人が書いた、ただの文字です。
4. **`savePage` では、渡されたものを一度に保存する:** 通知の途中で止まっても、次の公開で続きから届けられます。

先に返事をして、確かめるのを後にするなら、2 つ目に `waitUntil` を持つものを渡します。Workers では `c.executionCtx` がそのまま入ります。

```ts
app.post("/webmention", (c) => tsjebi.handleWebmention(c.req.raw, c.executionCtx));
```

## 設計について

「いいえ（未対応・非公開・取り消し）」と「失敗（一時的な通信エラーなど）」の分け方、公開と通知の順序、任意の Fedify 連携、安全な外部 URL 取得の考え方については、[docs/design.md](docs/design.md) にまとめています。

## ライセンス

[Blue Oak Model License 1.0.0](LICENSE)
