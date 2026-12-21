# health-check：平面圖空間健檢（研究用原型）

這是自己寫的原型，參考的是 [借鑑整理](../docs/homeplan-borrowable.md) 第一節的思路：**規則是資料，檢查方式是少數幾個通用模板**。
程式碼、規則數值和文字都是我重新寫的，數值採用台灣住宅常見的經驗值，當作預設值，可以再調整。

## 跑起來

需要 Node 20 以上。

```bash
npm install
```

```bash
node bin/health.js examples/home-a.json --out out
```

終端機會印出分數和問題清單。`out/` 會產生 `home-a-health.svg`（平面圖加編號標記，旁邊附清單）和 `home-a-health.json`。

套用自己的規則設定（關掉某條規則、改數字、加自訂規則）：

```bash
node bin/health.js examples/home-a.json --rules examples/my-rules.json
```

用一句話讓 Claude 寫規則，驗證後直接在圖上試跑；加 `--save` 會存進規則檔：

```bash
node bin/health.js examples/home-a.json --author "我們的走道一律 90 公分" --save my-rules.json
```

`--author` 需要 Anthropic API 憑證：

```bash
ant auth login   # 或設定 ANTHROPIC_API_KEY
```

如果 Claude Code 提示它自己的 `/login` 快過期或已經過期，請先執行 `/login`。
不然 Claude Code 可能會自動改用這組登入，而這組是另一個（Console）帳號，費用會記在那裡。

測試不會連網，Claude 的部分用假的 client 模擬回覆：

```bash
npm test
```

## 平面圖格式

單位是公分，y 軸朝下。詳細欄位見 `src/plan.js` 開頭的註解。

| 欄位 | 內容 |
|---|---|
| `walls` | 牆的中心線 `a`、`b`，加上厚度 `t` |
| `rooms` | 空間多邊形與種類（living、kitchen、bath、master、bedroom…） |
| `doors` | 門洞兩端、`swing`／`slide`／`open`、鉸鏈在哪端、往哪側開；`entry: true` 標示大門 |
| `items` | 家具外框 `box`、種類 `sym`、面向 `facing`（`front` 就是面向的那一面）；馬桶可以加 `roughIn` 管距 |
| `points` | 插座、220V、網路、燈、排水孔、瓦斯、給水的位置 |
| `beams` | 樑的中心線、寬度、樑底高度 |

## 檢查模板（`src/templates.js`）

| 模板 | 檢查什麼 |
|---|---|
| `clearance` | 物件某幾面要留出多少空地（全部或至少一面），並說出被什麼擋住 |
| `distance` | 兩類物件邊到邊的距離上下限 |
| `size` | 門寬、家具寬深的範圍 |
| `perRoom` | 每個空間的數量下限，或每幾 m² 一個 |
| `needsNearby` | 某些設備附近要有插座、給排水等點位 |
| `doorSwing` | 平開門的開啟範圍內不能有家具 |
| `underBeam` | 床、書桌等物件上方的低樑 |
| `drainAlign` | 馬桶管距對不對得上排水孔；對不上時，建議換成合用的標準管距或移位 |
| `reach` | 從大門出發，用指定淨寬的通道走得到每一道門 |

`reach` 的做法：把地板切成 5 cm 格子，牆和家具算障礙，再用距離轉換把每格離障礙的距離算出來。
距離不到通道寬一半的格子就不能走，然後從大門做洪水填充。門洞本身不受寬度限制。

## 規則（`src/rules.js`）

規則是一筆資料：

```json
{ "id": "bed-side", "template": "clearance", "severity": "warn",
  "title": "床邊下床空間不夠", "advice": "床邊要留 60 cm 左右……",
  "params": { "target": { "syms": ["bed"] }, "sides": ["left", "right"], "min": 60, "mode": "any", "ignore": ["nightstand"] } }
```

內建 25 條，涵蓋動線、門、臥室、客餐廳、廚房、浴室、水電與照明。
使用者規則檔可以：
- 用 `overrides` 對內建規則個別關閉、改嚴重度、改參數；
- 用 `custom` 加入新規則。新規則會先經過 `validateRule` 檢查，不合格的會被略過並說明原因。
- 規則執行時拋錯，只會記錄在 `failed`，不影響其他規則。

**分數**：100 分起算，每條**觸發的規則**扣一次（要改 12、建議改 4、參考 1）。
同一條規則在很多地方觸發也只扣一次，避免同一個習慣問題把分數拉到底。

## Claude 寫規則（`src/author.js`）

- 系統提示詞會列出所有模板、參數和可用的家具、點位、空間種類；輸出用 JSON Schema 約束。
- 回來的規則只保留該模板用得到的參數，再交給 `validateRule` 檢查。所有量測都由程式做，Claude 只負責寫規則。
- 如果描述的條件沒有可量測的對應（例如「風水要好」），Claude 會回 `ok: false` 並說明原因，不會硬湊。
- 模型 `claude-opus-5-5`，effort 明確設成 `medium`。**已開啟拒答備援**（`fallbacks: "default"`）：
  模型拒答時，API 會在同一次呼叫內改由備援模型重跑。不想要的話，拿掉那兩行即可。

## 範例的結果

`examples/home-a.json` 是一間兩房一廳約 63 m² 的合成平面，故意放了幾個常見問題。
跑出來是 11 分：要改 4、建議改 12、參考 2。抓到的問題包括：
- 沙發擋住主臥門口，從大門走不到主臥；
- 床頭櫃擋住主臥門的開啟範圍；
- 馬桶管距 30 對不上排水孔，建議換成管距 40；
- 次臥沒有燈；
- 床尾貼著衣櫃、床壓樑、插座太靠近水槽和洗手台。

測試 `fixing the plan raises the score` 會把這幾處改掉，確認所有「要改」都消失。

## 已知限制

- 家具都是軸對齊的矩形；斜放家具、L 型沙發還不支援。
- 牆和空間是手寫 JSON，還沒有和 `layout-solver` 的輸出或任何繪圖工具接起來。
- 樓梯、架高地板、天花高度、迴路負載這類需要高度或電力資料的檢查還沒做。
- `reach` 只檢查能不能走到每一道門，不檢查房間裡面的每個角落。
- 規則數值是一般經驗值，不是法規；用在實際案子前請依事務所標準調整。
