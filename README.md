# cidr-calc

ブラウザだけで動く **IPv4 CIDR 計算機**。`10.0.0.0/16` のような CIDR を入力すると、その範囲の **network / broadcast / first/last usable / host 数 / mask / wildcard** が即出る。**分割 (subdivide)** で小さい prefix への分け方も。

![cidr-calc の画面: 上に CIDR 入力欄 "10.0.0.0/16"。下に 9 行の情報テーブル (CIDR / network 10.0.0.0 / broadcast 10.0.255.255 / first usable 10.0.0.1 / last usable 10.0.255.254 / total addresses 65,536 / usable hosts 65,534 / subnet mask 255.255.0.0 / wildcard 0.0.255.255)。さらに下に分割セクションで /24 prefix を指定して 256 個の /24 (10.0.0.0/24, 10.0.1.0/24, ... 10.0.255.0/24) がグリッド表示されている](./assets/screenshot.png)

## ローカル起動

```sh
npm run serve        # python3 -m http.server 8097
# open http://localhost:8097
```

入力欄に CIDR を貼ると、80 ms debounce で再計算 → 全項目が更新される。

## 何をしているか

1. **CIDR をパース** (`a.b.c.d/n`) して、IP は uint32、prefix は 0..32 の整数に分解
2. **mask = `0xFFFFFFFF << (32 - prefix)`** をビット演算で生成 (`>>> 0` で uint32 に強制)
3. **network = `ip & mask`** / **broadcast = `network | ~mask`** で範囲計算
4. **usable host 範囲** は prefix によって 3 通りに分岐:
   - `/32` → ホスト 1 個 (single-host route)
   - `/31` → ホスト 2 個 (RFC 3021: point-to-point links)
   - その他 → `network+1` から `broadcast-1` まで、total - 2 が usable host 数
5. **分割 (subdivide)** は `1 << (newPrefix - prefix)` 個のサブネットを `step = 1 << (32 - newPrefix)` ずつ刻んで列挙

## なぜ JS で uint32 ビット演算が難しいか

JavaScript の数値は **IEEE 754 double**。32-bit 整数の bit shift をそのままやると、**最上位ビットが立ったときに「負数として解釈」される**:

```js
0xFFFFFFFF << 8        // → -256 (符号付き解釈)
0xFFFFFFFF << 8 >>> 0  // → 4294967040 (uint32 強制)
```

なので **このコードベースの全ビット演算は `>>> 0` で uint32 強制** している:

```js
export function maskFor(prefix) {
  if (prefix === 0) return 0;
  return (0xFFFFFFFF << (32 - prefix)) >>> 0;
}
```

`prefix = 0` を別分岐にしているのも JS の罠で、**`x << 32` は `x << 0`** (シフト量は 32 で mod を取られる) になるため。`maskFor(0)` をナイーブに計算すると `0xFFFFFFFF` になってしまう (実際は 0 が正解)。

## 純粋ロジックの分離

`cidr.js` は DOM 非依存:

- `ipToInt(ip)` / `intToIp(n)` — dotted-quad ↔ uint32 変換 (malformed は null)
- `parseCidr(str)` — `"a.b.c.d/n"` → `{ip, prefix}` or null
- `maskFor(prefix)` — uint32 サブネットマスク (`/0` を別分岐)
- `cidrInfo(ip, prefix)` — 全派生値 (network / broadcast / usable / mask / wildcard / counts)
- `subdivide(ip, prefix, newPrefix, limit)` — 子サブネット列挙、limit で truncate
- `contains(cidrIp, prefix, testIp)` — 包含判定
- `formatCidr` / `formatCount` — 表示用 string

`script.js` は DOM I/O だけで、計算は全部 `cidr.js` 経由。

## テスト

```sh
npm test
```

22 ケース、テストフレームワーク不要 (`node --test`):

- **ipToInt**: dotted-quad パース、4 octet 厳密、各 octet 0..255、malformed の rejection
- **ipToInt ↔ intToIp** round-trip
- **parseCidr**: 妥当な形、prefix 範囲、whitespace trim、malformed の rejection
- **maskFor**: `/0` (= 0)、`/32` (= 0xFFFFFFFF)、`/24`, `/16`, `/8`, `/1` の境界値
- **cidrInfo**:
  - 標準 `/24` の network / broadcast / usable / mask / wildcard
  - 非アライン入力 (`10.0.5.7/24` → network 10.0.5.0)
  - **`/31` の RFC 3021** (network/broadcast 予約なし、usable = 2)
  - **`/32` の単一ホスト** (usable = 1、network = broadcast = first = last)
  - **`/0` の全 IPv4 空間** (total = 2^32)
- **subdivide**:
  - `/16` → 256 個の `/24`
  - limit 超過時の `truncated: true`
  - `/30` → 4 個の `/32`
  - 不正な newPrefix で throw
- **contains**: 範囲内外、boundary
- **formatCount**: グルーピングカンマ、非有限 → "—"

## やらなかったこと

- **IPv6** — IPv6 (128-bit) は uint32 1 個に収まらず、`BigInt` ベースの別実装が必要。スコープ外
- **CIDR overlap detection** — 複数の CIDR が重なるかの判定。1 個入力 → 1 個情報のシンプルさを優先
- **VLSM (可変長サブネット計画)** — 異なるサイズの subnet を組み合わせる計画ツール。別エントリの仕事

## ライセンス

MIT — see [LICENSE](./LICENSE).

<!-- sen-publish:links -->
## Links

- 🌐 Demo: https://sen.ltd/portfolio/cidr-calc/
- 📝 記事: https://qiita.com/sen-ltd/items/6bd807046f11940dcb67
- 📝 dev.to: https://dev.to/sendotltd/a-browser-ipv4-cidr-calculator-three-javascript-gotchas-uint32-coercion-0-shift-trap-rfc-3021-5h1m
<!-- /sen-publish:links -->
