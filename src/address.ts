// 自分の家の中(内部ネットワーク)の住所かどうか。迷ったら「内部」と答えます。

const V4_INTERNAL: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

const isV4 = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
const v4Number = (ip: string) => ip.split(".").reduce((sum, part) => sum * 256 + Number(part), 0);

const isInternalV4 = (n: number) =>
  V4_INTERNAL.some(([base, bits]) => {
    const size = 2 ** (32 - bits);
    return Math.floor(n / size) === Math.floor(v4Number(base) / size);
  });

const isInternalV6 = (ip: string) => {
  if (!URL.canParse(`http://[${ip}]/`)) return true;
  const [head = "", tail] = new URL(`http://[${ip}]/`).hostname.slice(1, -1).split("::");
  const left = head.split(":").filter(Boolean);
  const right = (tail ?? "").split(":").filter(Boolean);
  const g = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right].map((x) => parseInt(x, 16));
  const prefix = g.slice(0, 6).join(":");
  // ::ffff:0:0/96 (v4 を包んだ形) と 64:ff9b::/96 (NAT64) は、中の v4 で決める
  if (prefix === "0:0:0:0:0:65535" || prefix === `${0x64}:${0xff9b}:0:0:0:0`) return isInternalV4(g[6]! * 65536 + g[7]!);
  const isGlobal = (g[0]! & 0xe000) === 0x2000; // 2000::/3
  const isSpecial =
    (g[0] === 0x2001 && (g[1]! < 0x200 || g[1] === 0xdb8)) || // Teredo など、文書用
    g[0] === 0x2002 || // 6to4
    g[0] === 0x3fff; // 文書用
  return !isGlobal || isSpecial;
};

/** DNS が返した住所を見る */
export const isInternalAddress = (ip: string) => (isV4(ip) ? isInternalV4(v4Number(ip)) : isInternalV6(ip));

export const isAddress = (hostname: string) => isV4(hostname) || hostname.startsWith("[");

/** URL の hostname だけで分かる範囲を見る */
export const isInternalHost = (hostname: string) => {
  if (isV4(hostname)) return isInternalAddress(hostname);
  if (hostname.startsWith("[")) return isInternalAddress(hostname.slice(1, -1));
  const name = hostname.replace(/\.$/, "");
  return !name.includes(".") || /\.(localhost|local|internal|lan|intranet|home\.arpa)$/.test(name);
};
