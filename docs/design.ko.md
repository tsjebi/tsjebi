# Tsjebi의 설계

[日本語](design.md) | 한국어

`sara`로 쓴 참조 흐름 v5와 손으로 쓴 노트를 TypeScript로 옮겼습니다.
상대 사이트에서 보이는 부분은 [W3C Webmention](https://www.w3.org/TR/webmention/)을, 나머지는 노트를 따릅니다.

## 공개하기: `publishPage`

```
렌더링 → 저장 → 공개?
                ├ 공개   → (Webmention | 취소 | 다리)
                └ 비공개 → (             취소 | 다리)
       → 보고 (deliveries | nextTargets | bridge | nextBridged)
```

누구에게 무엇을 할지는 지난번 링크와 이번 링크를 나란히 놓기만 하면 정해집니다.

| 상대 | 이전 → 지금 | 할 일 | `change` |
|---|---|---|---|
| b.example | 1 → 1 | 소식(수정) | `"update"` |
| c.example | 0 → 1 | 소식(신규) | `"new"` |
| a.example | 1 → 0 | 취소 | `"cancel"` |

셋 다 보내는 내용은 똑같이 `source`와 `target`입니다. 소식을 받은 상대가 이쪽 페이지를 직접 보러 와서, 링크가 있으면 남기고 없으면 지웁니다. 그래서 **저장이 먼저, 알림은 나중**입니다.

`nextTargets`에는 ‘지금 페이지에 있는, 집 밖으로 나가는 링크’와 ‘취소에 실패한 상대’가 들어갑니다. `h-entry`가 있으면 그 안만 보고, 글쓴이 자신을 가리키는 `p-author` 안의 링크는 뺍니다.

### 어디까지가 우리 집인가

‘밖’은 내 집의 바깥을 말합니다. `home`에 적은 URL로 시작하는 곳이 집 안입니다.

| `home`이 `https://community.example/tsjebi`일 때 | |
|---|---|
| `/tsjebi`, `/tsjebi/`, `/tsjebi/notes/1`, `/tsjebi?page=2` | 집 안. 소식을 보내지 않는다 |
| `/tabi`, `/tsjebi2`, `/Tsjebi`, `/` | 이웃. 소식을 보낸다 |

- **적지 않으면 오리진 전체가 한 집:** 혼자 도메인 하나를 쓰는 사이트라면 아무것도 적지 않아도 됩니다.
- **집 밖의 페이지는 공개할 수 없음:** `page.url`이 `home`과 맞지 않으면 저장하기 전에 `TypeError`가 납니다.
- **받는 쪽은 집을 구분하지 않음:** 소식의 키가 `target` URL이라서, 엔드포인트 하나와 `Store` 하나로 몇 집 몫이든 받을 수 있습니다.

설정을 아예 없애고 ‘그 페이지 자신만 빼고 전부 밖’으로 치는 방법도 있었습니다. 하지만 그러면 내 글에서 내 글로 건 링크에도 소식이 날아가고, 노트에 적힌 ‘external link’와도 멀어지기에 고르지 않았습니다. 어디까지가 한 집인지는 URL만 봐서는 알 수 없으니, 집주인이 직접 적도록 했습니다.

### 잊느니 넘치게 기억하기

알리기 전에 `savePage`로 ‘소식이 닿을지도 모르는 상대’(지금 링크 + 지난번 상대)와 `"maybe-bridged"` 플래그를 페이지와 함께 저장합니다. 보내고 나서 받는 `report`는 이 기억을 실제 모습에 맞게 줄이는 데 씁니다.

도중에 죽더라도 필요한 것보다 더 많이 기억하고 있을 뿐입니다. `publishPage`를 다시 부르면 같은 소식이 한 번 더 가거나, 취소가 갑니다. Webmention은 두 번 도착해도 하나로 남으니 곤란해질 사람은 없습니다.

## 받기: `receiveMention` / `handleWebmention`

```
source = target ?       예     → rejected
target은 공개 페이지?   아니요 → rejected
source를 보러 간다
  ├ 읽을 수 없다        → unreachable (아무것도 지우지 않는다)
  ├ 410                 → 지운다
  └ 읽었다 → 링크는?   있다 → saved
                       없다 → 지운다
```

지울 것이 있었으면 `removed`, 처음부터 없었으면 `rejected`(400)입니다.

- **지우는 것은 410이거나 ‘끝까지 읽었는데 링크가 없었을’ 때뿐:** 404나 500, 시간 초과, 너무 커서 끝까지 읽지 못한 페이지를 만났을 때는 지우지 않습니다.
- **`target`은 받은 그대로 대조:** 쿼리와 `#` 뒤까지 봅니다. 달라도 되는 것은 `https://b.example`과 `https://b.example/`처럼 같은 URL을 다르게 적은 경우뿐입니다(HTML일 때의 이야기입니다. JSON과 일반 텍스트에서는 글자까지 똑같은 것을 찾습니다).
- **비공개 페이지에는 ‘없다’와 같은 답:** 페이지가 있다는 사실도 밖으로 새지 않습니다.
- **키는 `(source, target)`뿐:** 페이지 URL이 바뀌어도 소식은 길을 잃지 않습니다.

## ‘아니요’와 ‘실패’

둘 다 값으로 돌려줍니다. 예외는 내 쪽에 문제가 있을 때만 납니다. 발밑(`Store`나 `renderPage`)이 무너졌거나, `page.url`처럼 넘긴 값이 잘못됐을 때입니다.

| | 아니요(원래 그런 상태) | 실패(나중에 다시) |
|---|---|---|
| 보낼 때 | `no-endpoint` | `discover-failed`, `send-failed` |
| 받을 때 | `rejected`, `removed` | `unreachable` |

취소는 실패한 것만 다음으로 넘어갑니다. 상대가 계속 거절하면 공개할 때마다 한 번씩 다시 시도하게 됩니다.

## 모르는 URL을 보러 갈 때

`source`도 엔드포인트도 모르는 사람이 건넨 URL입니다. 그래서 밖으로 나가는 길은 `src/visit.ts` 하나만 두고, 거기서 다음을 지킵니다.

- 5초, 1 MB, 리다이렉트 20번까지(W3C 4.2에 예로 나온 숫자이며, `limits`로 바꿀 수 있습니다)
- `http`와 `https`만. 내부 주소, `localhost`, `.local`, 점이 없는 이름으로는 가지 않는다
- 리다이렉트될 때마다 목적지를 다시 확인한다
- Node.js, Deno, Bun에서는 DNS를 조회해서, 내부 주소가 하나라도 나오면 가지 않는다

HTML은 길이에 비례하는 시간 안에 다 읽는 작은 리더(`src/html.ts`)로 읽습니다. 트리를 만드는 파서는 일부러 망가뜨린 50 KB짜리 페이지에서 6초쯤 멈춰 버렸기 때문입니다.

### 내 서버로 소식을 보낼 때

이웃이 같은 서버에 살아도 소식은 평범한 HTTP로 갑니다. 조심할 곳은 두 군데입니다.

- **내 도메인이 내부 주소로 보일 때:** 서버 안에서 내 도메인을 조회하면 `127.0.0.1` 같은 주소가 나오는 환경이라면 `internalHosts: ["community.example"]`이라고 적어 주세요.
- **Cloudflare Workers:** 내 존(zone)으로 보내는 `fetch`는 그대로 두면 Worker를 거치지 않고 원본 서버로 갑니다. `global_fetch_strictly_public`을 붙이면 Worker에 닿습니다(Cloudflare의 설명을 따른 것이고, 진짜 Workers에서는 아직 시험해 보지 않았습니다).

### 다 막지는 못하는 것

- **DNS의 답이 도중에 바뀌는 경우:** 확인을 마치고 `fetch`가 다시 조회하기 전에 누군가 답을 바꾸면 내부까지 닿을 수 있습니다. 웹 표준 `fetch`만으로는 막을 수 없습니다. 내부에 중요한 것이 있다면 내부로 나갈 수 없는 곳에서 돌리거나, 나가는 길을 좁혀 둔 `fetch`를 넘겨 주세요.
- **Cloudflare Workers:** DNS를 조회하지 않고 이름만 봅니다.
- **한꺼번에 몰려오는 소식:** 횟수는 제한하지 않습니다. `handleWebmention` 앞단에서 제한해 주세요.

## 다리: IndieWeb 바깥으로

```ts
interface Bridge {
  send(post: { page: Page; html: string; prevBridged: BridgeHistory }): Awaitable<void>;
  retract(url: string): Awaitable<void>;
}
```

`"maybe-bridged"`는 ‘닿았을지도 모른다’는 플래그입니다. `send`가 실패해도 내리지 않고 두어서, 비공개로 돌릴 때 `retract`를 부를 수 있게 합니다. 다리를 쓸 때는 `prevTargets`와 마찬가지로 `prevBridged`에 지난번 `report.nextBridged`를 넘겨 주세요. 다리가 무너져도 Webmention은 멈추지 않습니다.

모양은 Fedify 2.4.7의 타입에 맞춰 두었습니다. `send`는 `Create`나 `Update`를, `retract`는 `Tombstone`을 넣은 `Delete`를 같은 `orderingKey`로 `followers`에게 보내면 들어맞습니다. 어댑터를 만들 때 정해야 할 것은 세 가지입니다.

- Fedify에 큐를 붙이면 `sendActivity`는 ‘도착했다’가 아니라 ‘줄을 세웠다’는 뜻으로 돌아옵니다.
- `"maybe-bridged"`만으로는 첫 `Create`가 닿았는지 알 수 없습니다.
- 한 번 `Delete`한 id는 상대가 다시 받아 주지 않을 수 있습니다. 다시 공개할 때는 새 id를 쓰는 편이 안전해 보입니다(아직 확인하지 않았습니다).

## v5에서 바꾼 것

| v5 | 지금 | 이유 |
|---|---|---|
| `StoreErr`를 값으로 돌려준다 | 예외 | README의 `report.nextTargets`를 그대로 쓸 수 있도록 |
| 링크가 없으면 언제나 `MentionRemoved` | 남아 있던 것이 없으면 `rejected` | W3C: 링크가 없는 소식에는 400 |
| 상대 페이지가 사라지면 `PageGone` | 410만 | 노트와 W3C |
| 페이지의 모든 링크 | 집 밖으로 나가는 링크만 | 노트의 ‘external link’. 집의 범위는 `home`으로 정하고, 같은 오리진의 이웃에게도 간다 |
| `Env`의 렌더링, 저장, 통신 | `renderPage`, `store`, `fetch` 세 가지 | 나머지는 어느 사이트나 같으니 안에 둔다 |
| | `inReplyTo`, `Mention.kind` | 노트의 `u-in-reply-to` |

## 아직 하지 않는 것

- Micropub, Microsub, WebSub, IndieAuth(노트의 ‘optional, future’)
- 페이지 URL이 이사했다고 예전 상대에게 알리기
- 같은 페이지를 동시에 두 번 공개했을 때의 순서 정리
- 상대의 `h-entry`를 자세히 읽기. 지금은 이름, 발췌, 답글인지 아닌지만 봅니다
