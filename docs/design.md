# Tsjebi の設計

日本語 | [한국어](design.ko.md)

`sara` の参照フロー v5 と、手書きのノートを TypeScript に移したものです。  
相手のサイトから見える所は [W3C Webmention](https://www.w3.org/TR/webmention/) に、それ以外はノートに合わせています。

## 公開する: `publishPage`

```
描画 → 保存 → 公開?
              ├ 公開   → (Webmention | 取り消し | 橋)
              └ 非公開 → (            取り消し | 橋)
     → 報告 (deliveries | nextTargets | bridge | nextBridged)
```

どの相手に何をするかは、前回と今回のリンクを並べるだけで決まります。

| 相手 | 前 → 今 | すること | `change` |
|---|---|---|---|
| b.example | 1 → 1 | 便り（更新） | `"update"` |
| c.example | 0 → 1 | 便り（新規） | `"new"` |
| a.example | 1 → 0 | 取り消し | `"cancel"` |

三つとも、送るものは同じ `source` と `target` です。受け取った相手がこちらのページを見に来て、リンクがあれば残し、なければ片付けます。だから**保存が先、通知が後**です。

`nextTargets` は「いまページにある、家の外へのリンク」と「取り消しに失敗した相手」です。`h-entry` があればその中だけを見て、書いた人自身の `p-author` のリンクは除きます。

### 家の範囲

「外」とは、自分の家の外のことです。`home` に書いた URL から始まる所が家の中になります。

| `home` が `https://community.example/tsjebi` のとき | |
|---|---|
| `/tsjebi`、`/tsjebi/`、`/tsjebi/notes/1`、`/tsjebi?page=2` | 家の中。便りは出さない |
| `/tabi`、`/tsjebi2`、`/Tsjebi`、`/` | ご近所。便りを出す |

- **書かなければ、オリジン全体が一軒:** ひとりで一つのドメインを使うサイトでは、何も書かなくて済みます。
- **家の外のページは公開できない:** `home` と合わない `page.url` は、保存する前に `TypeError` になります。
- **受け取る側に家の区別はない:** 便りの鍵が `target` の URL なので、一つの受け口と一つの `Store` で何軒分でも受け取れます。

設定をなくして「そのページ自身のほかは全部外」とする手もありました。けれど、自分の記事から自分の記事へのリンクにも便りが飛び、ノートの「external link」から離れるので選びませんでした。どこまでが一軒かは URL からは分からないので、家の人に書いてもらいます。

### 忘れるより、覚えすぎる

知らせる前に、`savePage` で「届くかもしれない相手」（今のリンク + 前の相手）と `"maybe-bridged"` の旗を、ページと一緒に保存します。送ったあとの `report` は、それを本当の姿まで減らすためのものです。

途中で落ちても、余分に覚えているだけで済みます。もう一度 `publishPage` を呼べば、同じ便りがもう一度届くか、取り消しが届きます。Webmention は二度届いても一通なので、困る人はいません。

## 受け取る: `receiveMention` / `handleWebmention`

```
source = target ?        はい → rejected
target は公開のページ?     いいえ → rejected
source を見に行く
  ├ 読めない             → unreachable（何も消さない）
  ├ 410                 → 片付ける
  └ 読めた → リンクは? ある → saved
                       ない → 片付ける
```

片付けるものがあれば `removed`、もともと無ければ `rejected`（400）です。

- **消すのは、410 か「最後まで読んで、リンクがなかった」ときだけ:** 404 や 500、時間切れ、大きすぎて読み切れなかったページでは消しません。
- **`target` は届いたとおりに照合:** クエリや `#` 以降も含めて見ます。違っていてよいのは、`https://b.example` と `https://b.example/` のような、同じ URL の書き方だけです（HTML のとき。JSON と文章では、文字まで同じものを探します）。
- **非公開のページは「ない」と同じ返事:** ページがあることも外には漏れません。
- **鍵は `(source, target)` だけ:** ページの URL が変わっても、便りは迷子になりません。

## 「いいえ」と「失敗」

どちらも値で返ります。例外になるのは、自分の側だけです。足元（`Store` や `renderPage`）が壊れたときと、`page.url` のような渡した値がおかしいときです。

| | いいえ（そういう状態） | 失敗（またあとで） |
|---|---|---|
| 送る | `no-endpoint` | `discover-failed`、`send-failed` |
| 受け取る | `rejected`、`removed` | `unreachable` |

取り消しは、失敗したものだけが次へ残ります。相手がずっと断り続けると、公開のたびに一度ずつ試すことになります。

## 知らない URL を見に行くとき

`source` も受け口も、知らない人が渡した URL です。外へ出る道は `src/visit.ts` の一つだけにして、次を守ります。

- 5 秒、1 MB、転送 20 回まで（W3C 4.2 の例の数字。`limits` で変えられます）
- `http` と `https` だけ。内部の住所、`localhost`、`.local`、点のない名前へは行かない
- 転送されるたびに、行き先を確かめ直す
- Node.js、Deno、Bun では DNS を引いて、一つでも内部の住所なら行かない

HTML は、長さに比例した時間で読み終わる小さな読み取り（`src/html.ts`）を使います。木を作る解析器は、わざと崩した 50 KB のページで約 6 秒止まったためです。

### 自分のサーバーへ便りを出すとき

お隣が同じサーバーにいても、便りは普通の HTTP で届きます。二つだけ、気をつける所があります。

- **自分のドメインが内部の住所に見えるとき:** サーバーの中から自分のドメインを引くと `127.0.0.1` などになる環境では、`internalHosts: ["community.example"]` と書いてください。
- **Cloudflare Workers:** 自分のゾーンへの `fetch` は、そのままだと Worker を通らずに元のサーバーへ向かいます。`global_fetch_strictly_public` を付けると Worker に届きます（Cloudflare の説明による。まだ本物の Workers では試していません）。

### 防ぎきれないこと

- **DNS の答えが途中で変わる:** 確かめたあと、`fetch` がもう一度引くまでの間に答えを変えられると、内部へ届くことがあります。Web 標準の `fetch` だけでは塞げません。内部に大事なものがあるなら、内部へ出られない場所で動かすか、出口を絞った `fetch` を渡してください。
- **Cloudflare Workers:** DNS を引かず、名前だけを見ます。
- **たくさんの便り:** 回数の制限はしていません。`handleWebmention` の手前で絞ってください。

## 橋: IndieWeb の外へ

```ts
interface Bridge {
  send(post: { page: Page; html: string; prevBridged: BridgeHistory }): Awaitable<void>;
  retract(url: string): Awaitable<void>;
}
```

`"maybe-bridged"` は「届いたかもしれない」の旗です。`send` が失敗しても立てたままにして、非公開にしたとき `retract` を呼べるようにします。橋を使うときは `prevTargets` と同じように、`prevBridged` に前回の `report.nextBridged` を渡してください。橋が壊れても、Webmention は止まりません。

形は Fedify 2.4.7 の型に合わせてあります。`send` は `Create` か `Update`、`retract` は `Tombstone` を入れた `Delete` を、同じ `orderingKey` で `followers` へ送れば収まります。アダプタを作るときに決めることは三つです。

- Fedify にキューを付けると、`sendActivity` は「届いた」ではなく「並べた」で返ります。
- `"maybe-bridged"` だけでは、最初の `Create` が届いたかは分かりません。
- 一度 `Delete` した id は、相手が受け取り直さないことがあります。公開し直すときは、新しい id が安全そうです（まだ確かめていません）。

## v5 から変えた所

| v5 | いま | 理由 |
|---|---|---|
| `StoreErr` を値で返す | 例外 | README の `report.nextTargets` をそのまま書けるように |
| リンクがなければ、いつも `MentionRemoved` | 何も残っていなければ `rejected` | W3C: リンクのない便りには 400 |
| 相手のページが消えたら `PageGone` | 410 だけ | ノートと W3C |
| ページのリンク全部 | 家の外へのリンクだけ | ノートの「external link」。家の範囲は `home` で決め、同じオリジンのご近所にも届く |
| `Env` の描画、保存、通信 | `renderPage`、`store`、`fetch` の三つ | 残りはどのサイトでも同じなので、中に持つ |
| | `inReplyTo`、`Mention.kind` | ノートの `u-in-reply-to` |

## まだしないこと

- Micropub、Microsub、WebSub、IndieAuth（ノートの「optional, future」）
- ページの URL の引っ越しを、前の相手へ知らせること
- 同じページを同時に二度公開したときの順番の整理
- 相手の `h-entry` の細かい読み取り。いまは名前、抜粋、返事かどうかだけです
