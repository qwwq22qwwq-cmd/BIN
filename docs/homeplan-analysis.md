# HomePlan（homeplan.tw/app）前端功能邏輯分析

> 分析日期：2026-12-18　分析對象：`https://homeplan.tw/app` 公開下載的前端程式碼（版本參數 `v=1547`）
> 方法：只做靜態分析。下載 HTML 與其引用的 147 個 JS、40 個 CSS 檔，以 webcrack 還原字串陣列混淆，再以自寫腳本解開 Base64 字串表，最後人工閱讀。
> 範圍限制：沒有對其後端 API 發送任何請求，所以伺服器端（`/api/*`、資料庫函式）的邏輯只能從前端呼叫方式推論。
> 著作權：每個檔案開頭都聲明「未經書面授權不得重製、散布、改作」。本報告是用自己的話描述運作原理，沒有收錄原始碼；還原後的程式碼只留在暫存區，沒有放進這個倉庫。

---

## 1. 產品定位

這是給台灣室內設計師與屋主用的**網頁版 2D 平面圖／施工圖繪製工具**，外加多個 AI 輔助功能。從同一套程式也服務 `interiorsolo.tw`（品牌 interiorSOLO／Renovi，資料表前綴 `renoplan_`）來看，是同一個團隊的多品牌產品。

主要能力：
- 畫牆、門窗、樑柱、樓梯 → 自動偵測房間、計算面積
- 依施工階段分圖層：現況、格局變更、地板、傢俱、水電、木作、天花、燈具
- 立面圖、櫃體立面與 3D 軸測、磁磚計畫、天花剖面
- 輸出 PDF（向量）、DXF（AutoCAD）、場景 JSON／glTF、出圖圖框
- 估價與數量計算、採購表
- AI：對話繪圖、讀丈量手稿、照片轉 3D、AI 渲染、AI 排格局、套用風格等
- 雲端存檔、分享牆、留言、多人即時共同編輯
- 提供 MCP 伺服器，讓 Claude／ChatGPT 直接讀寫使用者的圖

## 2. 技術架構

```mermaid
flowchart LR
  subgraph Browser["瀏覽器（純靜態網站，無打包框架）"]
    HTML["app.html<br/>123 個 script 標籤依序載入"]
    State["state.js<br/>文件模型／圖層／undo"]
    Geo["geometry.js / spaces.js<br/>幾何、房間偵測"]
    Canvas["canvas.js / tools.js<br/>Konva 畫布與繪圖工具"]
    Export["pdf-vector / dxf-export / scene-export"]
    AI["ai-*.js<br/>AI UI 與前端工具執行器"]
    Sync["sync.js / collab-*.js"]
  end
  subgraph Vercel["Vercel"]
    API["/api/homeplan-*<br/>Serverless 函式（AI 代理、計點、金流）"]
  end
  subgraph Supabase
    DB[("Postgres 資料表 + RPC")]
    Auth["Auth（Email OTP / Google）"]
    RT["Realtime（broadcast / presence）"]
  end
  LLM["LLM／影像模型供應商"]
  HTML --> State --> Canvas
  Geo --> Canvas
  AI -->|Bearer JWT| API --> LLM
  API --> DB
  Sync --> DB
  Sync --> Auth
  Sync <--> RT
```

| 項目 | 實作 |
|---|---|
| 主機 | Vercel（靜態檔 + `/api/*` serverless） |
| 畫布 | Konva 9.3.16（CDN）、canvas2svg |
| 後端 | Supabase：Auth、Postgres（約 20 張表、50 個 RPC）、Realtime |
| 模組化 | 沒有 bundler。每個檔案是一個 IIFE，把模組掛到 `window`（`State`、`Geo`、`Canvas`、`Tools`、`App`、`Elevation`、`AiChatTools`…），靠 `<script>` 的順序決定相依 |
| 環境切換 | `config.js` 依網域判斷：只有正式網域連正式資料庫，其他網域（preview、localhost）一律連測試庫，避免誤寫真實資料 |
| 混淆 | 多數檔案用 javascript-obfuscator（字串陣列 + RC4/Base64 解碼函式）；核心檔改用「Base64 JSON 字串表 + 索引」。webcrack 可以完整還原 |
| 功能旗標 | `features.js`：每個功能有 `free / premium / pro` 層級；可用網址 `?feat=-xxx` 或 localStorage `homeplan.flags` 關閉，未上線功能在正式環境自動關閉 |

## 3. 資料模型（state.js）

### 3.1 文件結構

一個平面圖就是一個 JSON 文件，大致是：

```
{
  version: 1,
  meta:       { name, createdAt, updatedAt, slabHCm },   // slabHCm＝樓板高
  background: { src, ... } | null,                      // 底圖（照片／CAD／PDF）
  stages:     { existing:{visible,locked}, layout:{...}, ... },
  activeStage: "existing",
  objects:    [ ...所有圖元（扁平陣列）... ],
  floors:     [ { id, bundle:{...} } ],                 // 多樓層
  variants / variantActive,                             // 同一案多套方案
  views, elevIdx, details, tilePlans, wallFinishes      // 立面索引、大樣、磁磚計畫、牆面材質
}
```

**單位是公分，y 軸向下、旋轉以順時針為正**。所有圖元放在同一個 `objects` 扁平陣列，用 `type` 和 `stage` 區分，不是巢狀樹狀結構。

### 3.2 九個施工圖層（stage）

圖層就是施工流程，也決定每種圖元能放在哪一層：

| # | key | 名稱 | 允許的物件類型 |
|---|---|---|---|
| 1 | base | 底圖&參考圖 | background |
| 2 | existing | 現在的樣子（丈量現況） | wall, opening, beam, column, stair, annoline… |
| 3 | layout | 格局變更 | wall, opening, wallcut, walldemo（拆牆）, opcut… |
| 4 | floor | 地板圖 | floorzone |
| 5 | plan | 傢俱&軟裝 | furniture, walkway, shape |
| 6 | mep | 水電插座與網路 | outlet |
| 7 | carpentry | 木櫃/系統櫃 | cabinet, wallset, wallpanel, wallfree |
| 8 | ceiling | 天花板與空調 | ceilingitem, ceilzone, duct |
| 9 | lighting | 燈具&開關 | light, lightwire |

畫牆時如果目前圖層不收牆，會自動歸到正確圖層。

### 3.3 主要圖元的設計

- **牆 `wall`**：`pts`（折線頂點）、`closed`、`thickness`（或每段各自的 `segT`）、`align`（`center/left/right`，決定厚度往哪側長，所以 `pts` 不一定是中線）、`mat`（材質，例如石膏磚、木作、矮牆）、`hCm`。
- **門窗 `opening`**：**參數式掛在牆上**，不存絕對座標，而是存 `wallId + segIndex + offset + width`。所以牆移動時門窗會跟著走。另外有 `kind`（door/window/sliding…）、`hand`（開門方向）、`dhMm`（門高）、`sillMm`（窗台高）等。
- **傢俱 `furniture` / 櫃體 `cabinet`**：中心點 `cx, cy`、`wCm × dCm`、`rot`、`sym`（符號庫代號）；櫃體另有 `elev`（立面參數：門片型式、層板等）。
- **地板 `floorzone`**：多邊形 + 材質 + 磚尺寸 + 拼法（例如人字拼、直鋪）。
- 物件 ID：`"o" + 時間戳(36進位) + 亂數`。

### 3.4 存檔

- 本機：localStorage `renoplan.autosave.v1`。底圖是大型 dataURL，序列化時先換成佔位符 `__RENOPLAN_BG_REF__` 另外存，避免整份 JSON 過大。
- 雲端：見第 6 節。

## 4. 幾何與房間偵測（geometry.js / spaces.js）

房間**不是使用者畫的**，是從牆自動算出來的，作法是**點陣化 + 洪水填充（flood fill）**，不是向量多邊形運算：

```mermaid
flowchart TD
  A["所有可見牆段<br/>（扣掉拆牆 walldemo、開口 wallcut）"] --> B["每段牆轉成「膠囊」<br/>線段 + 半徑 = 厚度/2"]
  B --> C["建網格：格子大小 = max(10cm, 範圍/400)<br/>格子中心落在任一膠囊內 → 標為阻擋"]
  C --> D["加入「橋」：門洞、使用者畫的空間分隔線<br/>也標成阻擋，把開放空間切開"]
  D --> E["從每個未阻擋格子做 4 鄰接洪水填充"]
  E --> F{"填到網格邊界？"}
  F -->|是| G["屬於室外，丟棄"]
  F -->|否| H["得到一個封閉房間"]
  H --> I["面積：格子數 × 格面積<br/>並沿牆邊做次格修正"]
```

好處是對「牆沒完全接上」、「斜牆」、「多段折線」都很穩健，代價是精度受格子大小限制（所以另外做了貼牆邊的修正）。

詳細拆解（自動封口、分界線吸附、色塊分區、一鍵切開）見 [區域自動劃分](homeplan-zoning.md)。

**房間自動命名**：掃描每個房間裡的傢俱與櫃體，用對照表推論用途（沙發→客廳、床/床頭櫃→臥室、馬桶/淋浴→衛浴、冰箱→廚房、鞋櫃→玄關、洗衣機→洗衣…），再建議名稱。

**健檢（health.js）**：用人體工學經驗規則檢查圖面，例如「門打不開」、「床邊下床空間不足」、「馬桶前空間太緊湊」、「插座太靠近水源」、「瓦斯爐與水槽太近」、「空間沒有照明」、「樓梯淨寬過窄」等數十條。

## 5. AI 功能

### 5.1 共通機制

- 所有 AI 呼叫都經過自家 Vercel 函式 `/api/homeplan-<功能>?op=<動作>`，帶 Supabase 登入的 JWT（`Authorization: Bearer`）。前端完全不持有 AI 供應商金鑰。
- 每個功能都有 `op=usage` 查剩餘點數。
- **點數制**（aipoints.js）：每月額度 Premium 300 點、Designer 800 點。

| 功能 | 代號 | 點數 | 端點 |
|---|---|---|---|
| 照片轉 3D | p3d | 40 | homeplan-photo3d |
| 讀丈量圖（手稿） | sk | 30 | homeplan-ai-sketch |
| AI 精修 | ptfine | 20 | homeplan-ai-render |
| AI 渲染 | render | 15 | homeplan-ai-render（create → status 輪詢） |
| 平面彩圖 | plan | 15 | homeplan-ai-render |
| AI 排格局 | layout | 10 | homeplan-ai-layout |
| 套用風格 | style | 10 | homeplan-ai-chat?op=style |
| 加強細節 | ptdetail | 10 | homeplan-ai-render |
| AI 對話 | chat | 每輪 2 | homeplan-ai-chat?op=turn |
| AI 生成物件 | obj | 2 | homeplan-ai-object |

- 失敗或逾時自動重試時「不另外扣點」，計點由伺服器發的 `ticket` 追蹤。

### 5.2 AI 對話繪圖：前端執行工具的 Agent 迴圈

這是最有參考價值的設計。從訊息格式（`tool_use`、`tool_result`、`thinking`、`redacted_thinking`、`stopReason`）看，底層是 **Anthropic Messages API 的工具呼叫**。

```mermaid
sequenceDiagram
  participant U as 使用者
  participant B as 瀏覽器（ai-chat + ai-chat-tools）
  participant S as /api/homeplan-ai-chat
  participant M as LLM
  U->>B: 「幫我把這張丈量照片畫成平面圖」
  loop 每一輪 turn
    B->>S: {sessionId, mode, turn, messages[全部歷史], ticket}
    S->>M: 加上系統提示與工具定義後轉送
    M-->>S: assistant（text / thinking / tool_use）
    S-->>B: 回應 + 新 ticket + usage
    B->>B: 在本機執行 tool_use（改圖、截圖、讀資料）
    B->>B: 把結果包成 tool_result 加入 messages
  end
  B-->>U: 圖畫好了
```

重點：
- **伺服器幾乎無狀態**：完整對話歷史存在前端，每輪整包送出；伺服器只負責注入系統提示、轉送、計點。每個工具結果超過 20,000 字元（`CAP`）會截斷，並附上 `{"truncated":true,"total":…}` 讓模型知道被截。
- 模式有 `chat`（一般對話）和 `sketch`（讀丈量圖，預設提示為「這是丈量圖，請讀尺寸畫進這張圖。」）等。
- **工具在瀏覽器執行**，直接操作 `State`，所以 AI 的改動能即時顯示、可 undo。工具大約 30 個，分為：
  - 讀取：`hp_read_plan`、`hp_get_entities`、`hp_look_plan`（截圖給模型看）、`hp_look_underlay`、`hp_get_underlay`、`hp_list_catalog`、`hp_check_plan`（跑健檢）
  - 描圖：`hp_set_underlay`、`hp_align_to_underlay`、`hp_rotate_sketch`、`hp_trace_outline`、`hp_pdf_vectors`、`hp_pdf_build`（從向量 PDF 直接取線）
  - 繪製：`hp_add_partitions`、`hp_place_openings`、`hp_place_columns`、`hp_place_beams`、`hp_place_stairs`、`hp_place_furniture`、`hp_place_cabinets`、`hp_add_symbol`、`hp_layout_plan`
  - 修改：`hp_update_objects`、`hp_remove_objects`、`hp_note_objects`、`hp_apply`
  - 互動：`hp_ask`（反問使用者）、`hp_report_gap`
- 有「防止模型只講不畫」的機制：如果模型回了幾輪都沒呼叫繪圖工具，前端會自動插入一則催促訊息（`DRAW_NOW_TEXT`），並限制次數。
- **背景工作模式**（aijob-core.js）：長任務可以改在伺服器跑，狀態存在 `hp_ai_jobs` 表（queued → running → done/failed/cancelled），有心跳 `beat_at`，超過 6 分鐘沒心跳會重新踢一次；完成後若雲端文件的 `doc_rev` 比本機新，就把結果接回來。分享、協作、唯讀等情況會強制退回瀏覽器模式。

### 5.3 AI 排格局：LLM 出拓撲，演算法落地

不是讓 LLM 直接畫牆，而是兩段式：

1. **LLM 用 JSON Schema 結構化輸出**抽象方案：最多 3 個方案，每個方案 8～12 間房，每間只給 `type`（玄關/客廳/主臥…）、所在的「排」（靠大門側或內側）、「欄」（左/右/跨欄）、面積百分比，以及房間之間的連接關係（門或開放）。
2. **前端求解器 `solve()`** 把這個拓撲放進實際的外殼幾何：反覆嘗試各種切割方式，用懲罰分數評估，取最低分。

懲罰項目包括：臥室或衛浴數量不對（3000）、缺廚房或客廳（3000）、無法落地（5000）、入口問題（1200）、走道寬度不足 90cm、房間小於最小面積或最短邊（例如主臥 9m²／280cm、衛浴 2.4m²／130cm）、衛浴離既有管道間超過 150cm、門離大門太近、門擋到開門弧線等。

這樣做讓 LLM 只負責它擅長的「語意規劃」，幾何正確性由確定性的程式保證。

完整的逐步拆解見 [homeplan-ailayout-deepdive.md](homeplan-ailayout-deepdive.md)。

空間健檢、工程估價、3D 互動的借鑑整理見 [homeplan-borrowable.md](homeplan-borrowable.md)。

### 5.4 其他 AI

- **照片轉 3D、AI 渲染、平面彩圖**：圖像生成類，非同步「create → status 輪詢」。圖片上傳前會壓到最長邊 3200px、檔案 3.9MB 以內。
- **讀丈量圖**：把手寫丈量稿轉成牆與尺寸，搭配 `sketch-underlay.js`、`underlay-snap.js` 做底圖對齊與吸附。
- **AI 生成物件**：產生傢俱符號／3D 模型存進個人圖庫。使用條款說預設會用這些產出改進服務，可以關閉。

## 6. 雲端、分享與協作

### 6.1 帳號與存檔
- Supabase Auth：Email OTP、Google 登入。
- 專案存在 `renoplan_projects`，欄位包含 `doc`（整份 JSON）、`rev`、分享 token、檢視／留言模式、縮圖。
- **樂觀鎖**：存檔時 `UPDATE ... SET rev = rev+1 WHERE id = ? AND rev = <本機版本>`；沒更新到任何列就代表別台裝置存過，回報衝突，讓使用者選擇。

### 6.2 多人即時協作（collab-sync.js）

自己寫的**欄位層級 LWW（Last-Writer-Wins）CRDT**：

- 把文件「攤平」成 `實體鍵 → 欄位 → {值 v, 時鐘 c, 作者 a}`，每種圖元會同步哪些欄位有白名單（例如牆同步 `pts, thickness, segT, closed, align, mat, hCm`）。
- 每次修改產生一個 batch `{a: 作者, c: Lamport 時鐘+1, o: [[鍵, 欄位, 值] 或 [鍵, 欄位]（刪除）]}`。
- 合併規則：時鐘較大者勝；時鐘相同就比作者 ID 字串，保證所有人收斂到同一結果。刪除用墓碑（`_del`），排序用 `_ord` 欄位。
- 有些欄位只屬於本機（目前圖層、目前樓層、目前方案），不會同步。
- 傳輸用 Supabase Realtime 的 broadcast 頻道；presence 顯示在線者；游標另開 `collabcursor` 事件。
- 可以用 `digest()` 對雙方狀態做穩定雜湊，檢查是否一致。
- 權限：viewer／editor，每份檔案最多 5 位協作者（Plus／Pro 方案）。Email 正規化時會把 Gmail 的點和 `+後綴` 去掉，避免同一人重複受邀。

### 6.3 分享牆
`hp_share_*` 一組 RPC：發布、撤回、檢舉、個人頁等，是作品展示的社群功能。

## 7. 輸出

| 輸出 | 實作重點 |
|---|---|
| PDF | 以 jsPDF 輸出向量 PDF，不是點陣截圖；`pdffont.js` 自己解析 TrueType 字型（cmap、glyf 表）做子集化，讓中文字可以嵌入又不會讓檔案太大；`printstudio` 負責排版、圖框（titleblock） |
| DXF | 自寫產生器，版本 AC1015（AutoCAD 2000），含 BLOCKS/INSERT（符號）、LWPOLYLINE、HATCH、MTEXT |
| 場景 JSON／glTF | `scene-export.js` 輸出一份有版本號的「場景契約」：牆、門窗、傢俱高度、天花高、列舉值清單，並附上到 glTF（+Y 朝上、公尺）和 Blender（+Z 朝上）的轉換矩陣與規則 |
| 給 AI 的說明檔 | 同時產生一份 Markdown，標題就是「給 AI：用這份場景建 3D 模型」，提醒座標系換手、牆 `align` 偏移、單位是公分等常見錯誤，讓外部 AI 照著建模 |
| SketchUp | `skpexport` 旗標（Pro） |

## 8. 估價與數量

- `takeoff.js`、`qty.js`：從圖元算出數量（拆除面積、新砌牆面積、地板面積、櫃體尺寸、燈具與插座數量等）。
- `rates.js`：工項單價表（拆除、泥作、木作、水電…），再乘上**等級係數**（經濟 0.7／標準 1／精緻 1.6）與**地區係數**（雙北 1、桃竹…）；市場行情由 RPC `renoplan_market_rates` 取得。
- `purchase*.js`：採購清單。

## 9. Pro MCP 伺服器

`/api/homeplan-pro-mcp` 是遠端 MCP 伺服器，使用 OAuth 授權。使用者可以在 Claude（設定 → 連接器 → 新增自訂連接器）或 ChatGPT（自訂 MCP server）加入後，直接用對話讀寫自己的 HomePlan 專案。

安全設計：
- AI 寫入的內容先存成**草稿**（`hp_mcp_drafts`），使用者在網頁上按接受（`hp_mcp_accept_draft`）才會套用。
- 每次套用前留**快照**（`hp_mcp_snapshots`），可以還原。
- 有操作紀錄（`hp_mcp_log`）和撤銷授權（`hp_oauth_revoke`）。

## 10. 值得借鏡的設計

1. **AI 只出語意、程式負責幾何**（排格局）：用 JSON Schema 限制 LLM 輸出抽象拓撲，再用懲罰分數搜尋落地，比讓模型直接輸出座標可靠很多。
2. **工具在前端執行的 Agent**：伺服器只做代理和計點，改圖即時、可 undo，也不用在伺服器上重建繪圖引擎。
3. **參數式門窗**：門窗用「牆 + 段落 + 偏移」定位，牆怎麼改都不會脫落。
4. **點陣洪水填充偵測房間**：對不完美的使用者輸入很穩健。
5. **欄位層級 LWW CRDT**：比 OT 簡單很多，對「每個欄位各自覆寫」的 CAD 資料已足夠。
6. **AI 寫入先草稿、再快照**：讓外部 AI（MCP）改使用者資料時仍有安全網。
7. **給 AI 讀的匯出說明檔**：把座標系約定寫成文件一起輸出，讓下游 AI 不會猜錯。
8. **依網域切換資料庫的 fail-safe**：沒有建置流程的純靜態站，用「只有正式網域才連正式庫」防止測試環境寫壞真實資料。

## 附錄：無法從前端得知的部分

- `/api/homeplan-*` 函式內部：系統提示、實際使用的模型、計點與 ticket 驗證邏輯、影像生成流程。
- 資料庫 RPC 的實作與 Row Level Security 政策。
- 這些都只能從前端的呼叫方式推論。如果要更深入，需要合法取得伺服器端程式碼，或是對方提供 API 文件。
