# reno-estimate：裝修估價模組（研究用原型）

這是自己寫的原型，參考的是 [借鑑整理](../docs/homeplan-borrowable.md) 第二節的思路，有四個原則：
- **報價是區間**；
- **每個數量都追得到來源**；
- **算不出來就明講**；
- **數量引擎和價目表分開**。

程式碼、工項字典和價目數字都是我自己定的。

> ⚠ 內建的示範價目（`DEMO_RATES`，`src/rates-demo.js`）是**示範用**的，只為了讓原型跑得起來，不是市場行情，不能拿去報價。
> 要實際使用，請換成自己收集的價目檔。

## 當作模組使用

整個估價是一個獨立的 ES module：沒有任何相依套件，`src/` 裡也沒有用到 Node 專用的 API，所以 Node（18 以上）和瀏覽器都能直接跑。
附有 TypeScript 型別（`index.d.ts`）。

### 安裝

還沒發佈到 npm（`package.json` 設了 `private`，避免不小心發佈）。有三種裝法：

```bash
npm pack            # 在 estimate/ 底下執行，產生 reno-estimate-0.1.0.tgz
```

```bash
npm install ../path/to/reno-estimate-0.1.0.tgz
```

或在同一個 repo 裡用相對路徑：`npm install ./estimate`。

### 一個函式就夠

```js
import { estimate, toJSON } from "reno-estimate";

const res = estimate(planDoc, {
  rates: myRates,            // 不給就用示範價目，res.rates.demo 會是 true
  region: "north", grade: "standard",   // 不給就用 planDoc.project 的設定
  management: 0.1, tax: true,
  qtyOverrides: { "paint.wall": 45 },  // 使用者手改的數量
});

if (!res.ok) {
  // 輸入有問題時不會丟例外，而是回傳每個錯誤和它的位置
  // [{ path: "walls[2].a", message: "要是 [x, y]" }, ...]
  showErrors(res.errors);
} else {
  res.total;      // { low, high }，單位是新台幣
  res.rows;       // 每一列：key、trade、label、qty、unit、band、status、sources
  res.unpriced;   // 還不能計價的項目和原因
  res.warnings;   // 不會擋計算，但值得提醒的事（例如新門沒指定種類）
  send(toJSON(res));  // 拿掉內部的 model，可以直接 JSON 序列化傳給前端或存檔
}
```

### 回傳值

- `schemaVersion` 是結果格式的版本號。格式有不相容的變動才會加一，呼叫端可以拿來判斷。
- 每一列的 `sources: [{ id, part, qty }]` 對應到平面圖裡的物件 id，前端用它在圖上把來源亮出來，例如接到 3D 的 highlight。
- `status` 有三種值：
  - `ok`：正常計價；
  - `estimate`：經驗值；
  - `needs_input`：缺資料，不計價，`missing` 會說缺什麼。

### 其他匯出

| 匯出 | 用途 |
|---|---|
| `validatePlan(doc)` | 只做輸入檢查，回傳 `{ ok, errors, warnings }`，適合在編輯器裡即時提示 |
| `renderHTML(res.model, res)` | 產生單一 HTML 報告，也可以從 `reno-estimate/report` 匯入 |
| `ITEMS`、`TRADES` | 工項字典和工種順序，用來做價目維護介面 |
| `DEMO_RATES` | 示範價目，可以當成自己價目檔的格式範本 |
| `ENUMS` | 各欄位允許的值 |
| `loadModel`、`takeoff`、`loadRates`、`price` | 分步驟呼叫。例如平面圖不變、只換價目時，只要重跑 `price` |

瀏覽器範例在 `examples/browser.html`。ES module 不能從 `file://` 載入，要先用任何靜態伺服器開 `estimate/` 資料夾，再打開這個頁面。

## 命令列

安裝後就有 `reno-estimate` 指令。在 repo 裡也可以直接執行 `node bin/estimate.js`。

結束代碼：
- `0`：正常；
- `1`：平面圖或價目有錯；
- `2`：指令參數有錯。

`--json` 會輸出和 `toJSON(res)` 一樣的內容。

## 跑起來

不需要安裝套件，Node 20 以上即可。

```bash
node bin/estimate.js examples/reno-a.json --out out
```

終端機會印出依工種分組的估價表。`out/` 會產生三個檔：
- `reno-a-estimate.html`：左邊平面圖、右邊估價表。**滑到任一列，平面圖就亮出那一列的數量從哪裡算來**；點一下可以固定，並看每個來源各算了多少。
- `.json`：完整結果。
- `.csv`：可以用 Excel 打開（UTF-8 BOM）。

換地區、等級，或手動改某項數量（算出來的值會保留在旁邊對照）：

```bash
node bin/estimate.js examples/reno-a.json --region south --grade fine --qty paint.wall=45
```

用自己的價目檔：

```bash
node bin/estimate.js examples/reno-a.json --rates my-rates.json
```

```bash
npm test
```

## 平面圖格式

基本格式和 `health-check` 一樣：walls、rooms、doors、items、points，單位公分。
另外加上估價需要的欄位，完整說明見 `src/model.js` 開頭：

| 欄位 | 用途 |
|---|---|
| `project` | `region`、`grade`、`management`（管理費比例）、`tax`（5% 營業稅） |
| `walls[].stage` | `keep`／`demolish`／`new`；新作牆要給 `build`：`brick` 或 `lightweight` |
| `windows` | 只用來從牆面積扣掉窗洞 |
| `doors[].stage` | `keep`／`new`／`replace`／`demolish`；新門要給 `spec`：`wood`／`slide`／`bath` |
| `rooms[].floor` | `finish`：`keep`／`tile`／`laminate`／`spc`，`demolish` 表示打到底 |
| `rooms[].ceiling` | `type: "flat"` 和完成高度 |
| `rooms[].walls` | `finish`：`paint`／`tile`／`keep`，貼磚高度、是否拆壁磚、防水高度 |
| `items[].build` | `carpentry`／`system`／`kitchen`；櫃體要給 `height` |
| `points[].stage` | `new`／`move` 才計價 |

## 怎麼算（`src/takeoff.js`）

- **面積用牆面內緣**：房間多邊形是牆中心線，會先往內縮半個牆厚（任意簡單多邊形都可以，L 形也行）。
- **牆面**：內緣周長 × 高度，扣掉門窗洞。**被拆掉的那一面不算油漆或磁磚**。油漆高度到天花完成面。
- **拆牆、新砌牆**：牆中心線長 × 牆高，扣掉門洞。在既有牆上開新門，會多一項「開門洞」。
- **浴室**：防水算地面＋牆面到指定高度；壁磚算到指定高度並加 8% 損耗；地磚、木地板加 5% 損耗。
- **櫃體**：沿牆寬度換算成台尺（30.3 cm），依高度分高櫃（≥200 cm）、中櫃、矮櫃（≤100 cm）。
- **單位換算**：坪 = 3.3058 m²。
- **清運**是經驗值（一車約 15 m² 磚牆或 40 m² 地坪），會標成「估」。
- 每一列都帶 `sources`：記錄是哪個物件的哪一部分（地坪、牆面、天花、牆、門、點位），以及各自的數量。
  測試會檢查每個來源都真的存在，而且各來源加總等於該列數量。

**缺資料不會被當成 0**：新門沒說種類、新牆沒說工法、櫃子沒給高度，這些會單獨成一列「待補資料」。
已知的數量照樣列出，但不計價，也不會連帶讓同一類的其他項目無法計價。
總計會寫明「已計價幾項、幾項待補」，頁面下方也有一個「還不能計價的項目」清單。

## 價目檔（`src/price.js`）

```json
{ "version": "...", "regions": { "north": { "label": "北部", "k": 1.0 } }, "grades": { "standard": { "label": "標準", "k": 1.0 } },
  "rows": { "paint.wall": { "unit": "坪", "low": 800, "high": 1400 } } }
```

- 小計區間 = 數量 × 單價區間 × 地區係數 × 等級係數，再依序加上管理費和營業稅。
- 載入價目檔時會檢查每一列，下列情況**直接略過並說明原因**，不會猜：
  - 工項字典沒有這個 key；
  - 區間不合理；
  - 單位和工項對不上，例如價目檔寫 m²、工項用坪。這是最常見的報價錯誤。
- 頁尾會印出價目版本、地區、等級。

## 範例的結果

`examples/reno-a.json` 是一間兩房的老屋翻新：
- 拆掉廚房牆改成開放式；
- 主臥隔出更衣室；
- 浴室全拆重做；
- 全室木地板、平頂天花、油漆；
- 新作櫃體與水電。

用示範價目，北部、標準等級，加 10% 管理費和 5% 稅，總計 **60.3–99.4 萬**。
有 26 項已計價，2 項待補：浴室門沒有指定種類、書桌沒有給高度。這兩處是故意留空的。

## 已知限制

- 門窗洞的扣除不分窗台高度（窗以高度計），貼磚高度內的窗洞會稍微多扣。
- 天花只有平頂；造型、燈槽、窗簾盒、包樑還沒有工項。
- 沒有地坪高程，所以架高地板、降板都還不能算。
- 廚具只用檯面長度計，不分 L 型、上下櫃。
- 價目檔是示範數字；地區、等級係數也是自訂的。
- 還沒和 `health-check` 接起來（例如健檢說門打不開，估價就把門改成拉門再算一次）。
