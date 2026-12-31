# Tsjebi · :져비 · 燕

[日本語](README.md) | 한국어

> 한 사람 한 사람의 목소리와 걸음을 소중히 여기고, 사람과 사람 사이의 다정한 인연이 앞으로도 편안히 이어지게 하는 도구를 전합니다.

**Tsjebi**(:져비, 燕)는 TypeScript로 쓴 독립적인 IndieWeb 라이브러리입니다.
개인 사이트나 작은 서버가 Microformats2와 Webmention으로 서로 직접 소식을 주고받게 해 줍니다. 웹 표준(`Fetch`, `Request`, `Response`) 위에서 가볍게 돌아갑니다.

이름은 TypeScript의 `Ts`와 제비의 15세기 표기 **:져비**를 겹쳐 지었습니다. 『훈민정음 해례본』(1446)의 용자례에 가운뎃소리 ㅕ의 예로 “:져비爲燕”, 곧 ‘:져비’는 제비라는 구절이 나옵니다. 앞에 붙은 `:`은 문장 부호가 아니라 글자 왼쪽에 찍던 방점이고, 두 점은 상성을 나타냅니다. 15세기의 ㅈ은 혀끝과 잇몸 사이에서 나는 소리였다가 17세기쯤부터 지금 자리로 옮겨 갔다는 설도 있습니다(한국민족문화대백과사전 ‘ㅈ’ 항목). 그 설을 떠올리면 `Ts`와 꽤 잘 어울리는 이름입니다. 읽을 때는 ‘져비’라고 해도 되고, 그냥 ‘제비’라고 불러도 됩니다.

처마에서 처마로 조용히 소식을 나르는 제비처럼, 글 쓰는 사람 곁에서 말없이 거드는 도구가 되고 싶습니다. 박씨는 물어 오지 않습니다. 나르는 것은 소식뿐입니다.

> 동작하는 첫 버전이 나왔습니다. npm에는 아직 올리지 않았으니, 지금은 로컬에서 실행해 볼 수 있습니다.

```sh
npm install
npm run example   # 두 집 사이로 소식이 가고, 고쳐지고, 지워질 때까지
npm test
```

`npm run example`의 출력은 지금 일본어로 나옵니다. `はじめ`는 처음, `新しい便り`는 새 소식, `書き直し`는 고쳐 쓰기, `取り消し`는 취소, `軒先はしずか`는 ‘처마 밑이 조용하다’는 뜻입니다.

## 특징

- **내 걸음에 맞춰 시작하는 독립 코어**  
  Microformats2를 만들고 읽는 일, Webmention을 보내고 받는 일을 코어 혼자서 해냅니다. 다른 패키지에는 의존하지 않습니다. Node.js(22.18 이상), Deno, Bun, Cloudflare Workers(아직은 로컬 실행 환경에서만 확인)에서 동작하고, `Request`를 넘길 수 있는 사이트나 프레임워크라면 필요한 만큼만 붙여 쓸 수 있습니다.
- **잇고 싶을 때 놓는 다리(선택 연동)**  
  ActivityPub / Fediverse 등과의 연동은 코어 밖에서 끼우는 `bridge`로 설계했습니다. IndieWeb만으로 조용히 써도 좋고, Fediverse 쪽으로 창을 내도 좋습니다. Fedify용 어댑터(`@tsjebi/fedify`)는 아직 없습니다.
- **공개한 뒤의 시간도 함께**  
  페이지를 고치고, 링크를 지우고, 비공개로 돌리는 일까지 하나의 순환으로 다룹니다. 지난번에 소식을 보낸 상대를 다음번으로 넘겨 가며 이어 갑니다.

## 사용법

```ts
import { createTsjebi, memoryStore } from "tsjebi";

const store = memoryStore(); // 시험용. 실제 서비스에서는 같은 함수 4개를 내 데이터베이스로 구현
const tsjebi = createTsjebi({ store });

// 페이지를 저장한 뒤, 링크한 곳으로 Webmention을 보낸다 (수정과 비공개 전환도 같은 방법으로)
const url = "https://example.com/notes/1";
const report = await tsjebi.publishPage({
  page: { url, body: "https://b.example/ 잘 읽었습니다", author: "시로", visibility: "public" },
  prevTargets: store.pages.get(url)?.targets ?? [],
});

// 다음에 공개하거나 고칠 때를 위해, 보낸 상대를 기억해 둔다
store.pages.get(url)!.targets = report.nextTargets;

// 밖에서 온 Webmention을 받아 확인하고 저장(또는 취소)한다
app.post("/webmention", (c) => tsjebi.handleWebmention(c.req.raw));
```

`renderPage`를 넘기면 HTML을 직접 만들 수 있습니다. 넘기지 않으면 `h-entry`, `h-card`, `u-in-reply-to`가 붙은 작은 HTML이 나옵니다.

### 한 처마 밑에 여러 집이 살 때

`https://community.example/tsjebi`와 `/tabi`처럼 한 오리진에 여러 집이 산다면, 집마다 `home`을 적어 줍니다. 집 밖으로 건 링크라면 바로 옆 이웃집에도 소식이 갑니다.

```ts
const house = (home: string) => createTsjebi({ store, home });

await house("https://community.example/tsjebi").publishPage({
  page: { url: "https://community.example/tsjebi/notes/1", body: "이웃집 https://community.example/tabi 에 다녀왔습니다", author: "시로", visibility: "public" },
});
```

적지 않으면 같은 오리진 전체가 내 집입니다. 엔드포인트는 처마마다 하나씩만 있으면 충분합니다.

### 사이트 쪽에서 챙길 일

1. **엔드포인트 알리기:** 페이지에 `Link: </webmention>; rel="webmention"` 헤더를 붙여 주세요.
2. **비공개로 돌린 페이지는 410으로 답하기:** 404로 두면 상대는 ‘어쩌다 안 보이는 것뿐’이라고 여기고 소식을 그대로 남겨 둡니다.
3. **받은 이름과 발췌는 이스케이프하기:** `author`와 `excerpt`는 모르는 사람이 쓴 텍스트일 뿐입니다.
4. **`savePage`에서는 받은 것을 한 번에 저장하기:** 알리는 도중에 멈추더라도, 다음에 공개할 때 이어서 보낼 수 있습니다.

응답을 먼저 보내고 확인은 나중에 하고 싶다면, 두 번째 인자로 `waitUntil`이 있는 객체를 넘깁니다. Workers에서는 `c.executionCtx`를 그대로 넣으면 됩니다.

```ts
app.post("/webmention", (c) => tsjebi.handleWebmention(c.req.raw, c.executionCtx));
```

## 설계

‘아니요(미지원, 비공개, 취소)’와 ‘실패(일시적인 통신 오류 등)’를 나누는 법, 공개와 알림의 순서, Fedify 선택 연동, 외부 URL을 안전하게 가져오는 방식은 [docs/design.ko.md](docs/design.ko.md)에 정리했습니다.

## 라이선스

[Blue Oak Model License 1.0.0](LICENSE)
