# BGM 项目代码评审报告（2026-12-28）

> **评审方法**：使用 `code-review-skill`（`awesome-skills/code-review-skill`）、`frontend-ai-review`（`RCopeland/ai-docs`）、`code-review-pro`（`onewave-ai/claude-skills`，对应需求中的 `review-pro`）三个技能与 `coding-discipline`（最小改动、简洁优先、目标驱动验证）规范执行。
> **评审对象**：`Excel加载项/BGM/` 下的主插件仓库 `My-Bangumi-Database-for-WPS`（重点：未发布提交 `92668ed`、本地 HEAD 提交 `9686ab5`、核心同步/分片/模板/更新链路及 UI/CSS）与同目录网页版 `bgm-web/`。
> **评审结论**：🔄 **Request Changes / Ship after fixes** —— 未发布变更引入存量用户默认同步 404、模板错发漫画数据包、lint 门禁失败三类阻断问题；分片解析存在可复现的静默错行写入缺陷。
> **Findings 统计**：1 Critical · 4 High · 5 Medium · 2 Low（共 12 项，另含设计草案勘误）。

---

## 一、评审范围与验证基线

### 1.1 代码与文档范围

- **未发布/未推送代码变更**：
  - `92668ed refactor: 默认同步源指向合并数据仓库`（已推 `origin/main`，未随 2.6.0 发版）
  - `9686ab5 fix(schemas): SyncStrategy 取值统一到单一来源`（仅本地 `main`，未推送）
  - 工作区未跟踪设计草案 `文档/数据分片拆分方案-formatVersion2.md`（明确标注「设计草案（待评审后实施）」）
- **核心模块审计**：`ts/sync/`（`github-config.ts`、`shard-manifest.ts`、`shard-fetch.ts`、`github-sync-diff.ts`）、`ts/tools/template-release.ts` 与 `ts/ui/handlers/template-file.ts`、`ts/schemas/plugin-storage.ts`、`ts/services/config-service.ts`、插件签名与更新链路、数据中心与条件格式页 HTML 注入面。
- **网页版 `bgm-web/`**（非 git 仓库，静态 HTML/JS/CSS）：`js/state.js`、`js/sync.js`、`js/grid.js`、`js/main.js`、`js/utils.js`、`index.html`、`css/app.css`。
- **非代码污染核查**：`git status` 显示的 `M ts/sync/shard-manifest.ts` 经核对索引与工作树 blob 哈希完全一致（`24df89a…`），仅为 stat 缓存脏标记，评审前无实质代码改动。

### 1.2 验证基线（评审当时）

- `npx tsc --noEmit`：通过（0 错误）。
- `npm run gate`：**在第一步 `lint:check` 失败退出**（`ts/services/config-service.ts` 2 个 eslint error）。
- lint 之外 13 项静态门禁单独执行全部通过（`check:cycles`、`check:csp`、`check:i18n`、`check:i18n-index`、`check:com-in-loop`、`check:boot-com`、`check:module-manifest`、`typecheck:tests` 等）。
- 目标单测 4 文件 115 用例全过（`github-config`、`template-release`、`shard-manifest`、`shard-fetch`），但用例未覆盖存量非空配置迁移、多类型 Release 资产排序、跨片独立丢坏行三类场景。
- 线上实测：
  - 合并仓 `data/anime/anime.manifest.json` 返回 200，`formatVersion=1`，所有分片首字段均为 `sid`，无 `subjectId` 字段。
  - 旧地址 `awujiana/Bangumi-Archive-Anime-Excel/main/data/anime.manifest.json` 跟随重定向后仍为 **404**；旧仓库名下的新路径 `.../data/anime/anime.manifest.json` 经 GitHub 改名重定向返回 **200**。
  - 合并仓 Latest Release（tag `2026.12.22`）含 5 个类型模板；首个 `type1` 模板实测 24.65 MiB、`dimension = A1:AP329695`（32.97 万行数据），`type2` 模板为 4.44 MiB、`A1:AP9898`（9,898 行数据），两者 42 列表头一致。
  - 匿名请求 `api.github.com/.../releases/latest` 当前出口 IP 触发 GitHub 60 次/小时限流返回 403；插件端对非 200 有 `TEMPLATE_FALLBACK` 页面兜底，属于既定设计。

---

## 二、Findings（按严重级别排序）

### Critical

#### C1. 跨分片静默丢弃坏行 + 纯行号拼接，错配数据会被静默写入工作簿

- **位置**：`ts/sync/shard-manifest.ts:395-418`（`parseShardText`）、`:308-346`（`joinShardRows`）、`ts/sync/shard-fetch.ts`（未校验 `manifest.recordCount`）；同源副本在 `bgm-web/js/sync.js:125-159`。
- **类别/置信度**：OWASP A08 软件与数据完整性失效 | 已复现。
- **证据**：`parseShardText` 对 JSON 解析失败或行长度不等于表头长度的行直接跳过，不记录行号也不抛错；`joinShardRows` 只比较各片 `rows.length` 是否相等，然后按 `rowIndex` 合并并用后片字段覆盖前片字段（包括 `sid`），从不核对同一行位置的 `sid` 是否一致，也不核对 `manifest.recordCount`。
- **实测复现**：`base` 第 2 行坏 JSON 被跳过（剩 `sid` `[1,3,4]`），`meta` 第 3 行长度不符被跳过（剩 `sid` `[1,2,4]`），两片行数恰好都是 3，`joinShardRows` 零报错返回 `{ sid: "2", name: "Anime3", score: 20 }`（`sid=2` 配上了 `Anime3`）。下载期若发生部分截断/缓存错配且行数巧合相等，会把错误字段写入错误番剧所在行。
- **修复方案**：`parseShardText` 遇坏数据行直接抛出含分片名与 1-based 行号的错误；`joinShardRows` 校验同行各片 `sid` 一致；`loadEntriesFromPath` 校验拼接后行数等于 `manifest.recordCount`；`bgm-web` 副本同步修复。

### High

#### H1. `92668ed` 只改默认配置未迁移存量 `PluginStorage`，老用户升级后默认同步 404

- **位置**：`ts/sync/github-config.ts`（`getGithubConfig` 非空分支无迁移）。
- **证据**：插件首次读取会把当时的默认 `owner/repo/path`（旧仓库 `Bangumi-Archive-Anime-Excel` + 旧路径 `data/anime.manifest.json`）写入 `PluginStorage`。`92668ed` 只改 `DEFAULT_GITHUB_CONFIG`，存量用户存储里的旧组合不会更新，而旧清单 URL 实测返回 404。
- **附带残留**：错误提示仍写 `默认应为 data/anime.manifest.json`（`ts/sync/shard-fetch.ts`、`github-sync.ts:103`、`gitlab-sync.ts:77`、`gitee-sync.ts:77`）；`ui/sync-panel.html` 静态兜底文本与 placeholder 仍是旧仓库/旧路径；`github-sync.ts:117` 与 `shard-fetch.ts:17` 注释引用了不存在的「`github-config.ts` 路径迁移表」。
- **修复方案**：在 `getGithubConfig` 非空分支对 `owner === 'awujiana'` 且 `path === 'data/anime.manifest.json'` 的存量配置定向改写为新路径（旧仓库因 GitHub 改名重定向可正常访问新路径，是否改仓库名保持最小改动只改路径或同时改官方仓库名需测试锁定）并回写存储；补预置旧存储值的单测；同步清理残留文案与注释。

#### H2. `bgm-web` 默认与存量配置均指向 404 旧清单，开箱即同步失败

- **位置**：`bgm-web/js/state.js:31-36`（`DEFAULT_SETTINGS`）与 `load()` 的合并逻辑。
- **证据**：默认 `repo: 'Bangumi-Archive-Anime-Excel'`、`path: 'data/anime.manifest.json'` 实测 404；`load()` 以 `{ ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) }` 合并，老用户存储中的旧值会覆盖新默认值。
- **修复方案**：更新 `DEFAULT_SETTINGS` 为新仓库新路径，并在 `load()` 中对旧官方默认组合做定向迁移改写。

#### H3. 模板下载在合并仓下命中 `type1` 漫画模板（24.65 MiB / 32.97 万行）

- **位置**：`ts/tools/template-release.ts` `pickTemplateAsset` 与 `TEMPLATE_REPO`。
- **证据**：`pickTemplateAsset` 返回第一个以 `-template.xlsx` 结尾的资产。合并仓 Latest Release 里 5 个类型的模板按字母序排列，`type1` 恒在 `type2` 之前。实测首个资产是含 32.97 万行漫画数据的 24.65 MiB 工作簿，而注释宣称提供的是「42 列精简模板」。另外 `handlers.template.unresolved` 兜底文案（三语）仍写「挑最新的 `-template.xlsx` 即可」，在 5 个类型模板并存时有歧义。
- **修复方案**：`pickTemplateAsset` 优先挑选 `type2` 模板（`-type2-` + `-template.xlsx`），无匹配才退回首个模板；三语 `unresolved` 文案明确提示挑选 `type2`（动漫）模板；补多类型资产顺序单测。

#### H4. 提交 `9686ab5` 破坏 `npm run gate` 的 lint 门禁，阻塞合并与发版

- **位置**：`ts/services/config-service.ts:318-325`。
- **证据**：`9686ab5` 统一 `SyncStrategySchema` 类型来源后，`FullConfigSchema` 中 `strategy` 经 `as ZodSchema<SyncStrategy>` 与 `.default('add-update')` 推断为非空 `SyncStrategy`，导致 `config-service.ts` 原有 `if (gc.strategy)` 触发 `no-unnecessary-condition`、`sResult.data as unknown as SyncStrategy` 触发 `no-unnecessary-type-assertion`。`npm run gate` 在第一步即退出。
- **修复方案**：`FullConfigSchema.safeParse` 已通过并填充默认值，删除冗余的 `safeParse` 二次校验与双重断言，直接 `setSyncStrategy(gc.strategy)`（并移除随之未使用的 import），补 `CHANGELOG.md`。

### Medium

#### M1. `9686ab5` 未重建提交 `dist-ts/` 与 `dist/`，运行时改动缺失

- **位置**：`main.js` 直接加载 `dist-ts/*.js`，`vite.config.mjs` 将 `dist-ts/` 原样复制进发布包（不重新编译 TS）。
- **证据**：实测 `dist-ts/sync/github-sync-diff.js`、`dist-ts/schemas/plugin-storage.js`（及 `.d.ts`）和 `dist/dist-ts/` 均无 `SYNC_STRATEGIES` 导出，文件时间停留在 11 月 23 日。当前仅因枚举值未变而行为暂时等价。
- **修复方案**：运行 `npm run build:ts` 并提交对应 `dist-ts/` 编译产物（必要时同步核对 `dist` 构建或发布前按发布流程重打 zip）。

#### M2. `9686ab5` 分层倒置，「单一来源」未闭环

- **位置**：`ts/schemas/plugin-storage.ts` 值导入 `../sync/github-sync-diff.js`；`ts/sync/github-config.ts` `VALID_STRATEGIES` 仍硬编码；`ui/sync-panel.html` `<option value="...">` 为第三份硬编码；`SYNC_STRATEGIES` 无 UI 消费者；`SYNC_STRATEGY_LABELS` 硬编码中文且无非 re-export 消费者。
- **修复方案**：将 `SYNC_STRATEGIES` 与 `SyncStrategy` 类型下沉到 `schemas/plugin-storage.ts`（或 `core/`），由 `github-sync-diff.ts` re-export 保持外部导入兼容；`github-config.ts` `VALID_STRATEGIES` 直接 `new Set(SYNC_STRATEGIES)`；删除死代码 `SYNC_STRATEGY_LABELS`（若无外部公开 API 依赖）；修正注释使其与实际消费者一致。

#### M3. `formatVersion 2` 设计草案存在三处实现级错误

- **位置**：`文档/数据分片拆分方案-formatVersion2.md` §6.1、§6.2、§8。
- **证据**：
  1. §6.2 声称 `joinShardRows()` 会按 `recordCount` 报错——实际它只拿 `shards[0].rows.length` 互相比较，从不读取 `recordCount`。
  2. §6.2 代码片段直接访问 `parseShardText()` 返回值（类型 `ShardData | null`）的 `.fields` 未判空，TS 无法通过编译；且只把首个 part 表头存入 `fields`，未比较后续 part 表头是否一致（第 213 行正文说要加，代码片段没写）。
  3. `shard-manifest.ts` `parseShardManifest` 只拦 `version > SUPPORTED_FORMAT_VERSION`，接受 `0`、负数与非整数版本；草案 §6.1 未提一并收紧。拆成多 part 后若不校验 `sha256`/`bytes`，仅靠拼接后总行数无法识别「part 顺序颠倒 / 同长度串期」。
- **修复方案**：勘误设计草案相应段落与代码片段（补 `null` 判断、逐 part 表头一致性校验、`bytes` 累加与 `recordCount` 显式校验说明），并将 `recordCount`/`sha256` 校验纳入消费端改造范围而非可选延后；修正 `parseShardManifest` 版本号为正整数。

#### M4. `bgm-web` 存储配额超限静默失败 + 大表全量 DOM 渲染无分页

- **位置**：`bgm-web/js/state.js:116-121`（`saveNow` catch 只 `console.warn`）、`bgm-web/index.html:37`（`#storage-hint` 永远写死「数据保存在本机浏览器」，无任何 JS 更新它）、`bgm-web/js/grid.js:69-89`（无分页/虚拟化一次性拼接全部 `<input>` 到 `innerHTML`）。
- **修复方案**：`saveNow` 返回布尔或记录持久化失败状态并更新 `#storage-hint` 与 toast 告警；表格增加最小化分页（如每页固定行数或「加载更多」窗口渲染），保持既有 `data-*` 事件委托与行索引语义不变。

#### M5. 三语 `shardFormatHint` / `shardHint` 用 `subjectId` 误导用户自建分片

- **位置**：`locales/{zh-CN,zh-TW,en}/locale.js` 的 `syncPanel.remote.shardFormatHint` / `shardHint` 及 `ui/sync-panel.html` 静态兜底文本；`shard-manifest.ts` 文件头与注释中的 `subjectId` 表述。
- **证据**：线上清单每片键都是 `sid`（无 `subjectId`），提示却写「各片都含 `subjectId`」「基础字段：`subjectId`（必填）」「SID 只在 base 片里」，与同段示例 `["sid",...]` 自相矛盾。用户照提示自建分片会因 `subjectId` 重复或缺 `sid` 导致同步失败。
- **修复方案**：三语文案与静态 HTML 统一改为 `sid`（线上键名）并说明线上 `sid` 在同步时映射为模型 `subjectId`、`sid` 每片都有（必选锚点是 `updatedAt` 与 `name`）；按 i18n 规范 bump 三语 `updatedAt` 并跑 `npm run i18n:index`。

### Low

#### L1. 无障碍与 HTML 语义（WCAG 2.1 AA）

- `ts/panel/conditional-format-table.ts:369`：`stop` checkbox 外包 `<label title="...">` 无文本内容，可访问名为空 → 给 input 补 `aria-label`。
- `ui/data-center.html`：页面标题用 `<span class="brand-title">`，正文直接 `<h2>`，无 `<h1>` → 标题改为 `<h1 class="brand-title">`（样式类不变，检查 `.brand-title` 是否依赖 `span` 标签选择器）。
- `bgm-web/js/grid.js`：单元格 `<input>` 补带列名与行号的 `aria-label`，表头改名框 `aria-label` 带列序号；`bgm-web/index.html` 补最小 CSP `<meta>`（注意内联脚本/样式与 vendor 脚本兼容性，先验证再启用）。

#### L2. `bgm-web` 同步收尾语义瑕疵

- `bgm-web/js/sync.js`：`getState()` 被当作「触发保存」调用（纯 getter 空操作），同步仅更新已有行时不触发 `emit()`，失去 250ms 防抖落盘与订阅者刷新（仅靠 `beforeunload → saveNow` 兜底）；另外 `if (value === '') continue` 在 `overwrite` 模式下也跳过空值，导致覆盖模式无法清空本地单元格。
- **修复方案**：从 `state.js` 导出 `notifyChange()`（复用 `emit`），同步实际产生变更时显式触发；仅 `mode === 'fill'` 时跳过空值（如需保护本地手填空列可在注释说明覆盖语义）。

---

## 三、做得好的地方（What is solid）

1. **XSS 防线扎实**：数据中心在线搜索/推荐、条件格式规则行与色块、`bgm-web` 表格与同步结果渲染中，外部/宿主可控字符串均经 `escapeHtml` 或 `sanitizeHtml`；版本元信息用 `textContent` 写入，未发现可注入的未转义外部数据流。
2. **签名与更新链路设计严谨**：插件市场使用内置可信公钥表 + ECDSA P-256/SHA-256 验签，无 WebCrypto 时明确返回 `unsupported` 不冒充已验证；在线更新包按 `version.json` 的 `sha256`/`size` 拒装不一致包，模板下载避开 `objects.githubusercontent.com` 跨域雷区并保留页面兜底。
3. **新模块样式规范落地好**：`css/data-center.css` 0 个硬编码十六进制色值、0 个 `!important`，颜色全部走 token。

---

## 四、执行计划与跟踪记录

> 执行约定：严格按批做最小外科手术式修改，不改无关代码、不 bump 插件版本号、不推远端；每批验证后本地提交。`bgm-web/` 不属于 git 仓库，修改前后做字节级备份与 diff 核对，不伪造提交。

| 批次                           | 覆盖 Finding                                  | 验证方式                                                                                    | 状态   |
| ------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------- | ------ |
| 第 1 批：门禁恢复与产物同步    | H4、M1（`CHANGELOG.md`）                      | eslint 改动文件、`npm run build:ts`、核对 `SYNC_STRATEGIES` 进 `dist-ts`、本地提交          | 已完成（`603cec7`） |
| 第 2 批：配置迁移、模板与 i18n | H1、H2、H3、M5、M2（`VALID_STRATEGIES` 同源） | 新增/更新 vitest 用例、三语 `updatedAt` bump + `npm run i18n:index`、`check:i18n`、本地提交 | 已完成（`c25c1f7`） |
| 第 3 批：分片数据完整性        | C1、M3（草案勘误）                            | 新增坏行拒收/错 `sid`/`recordCount` 单测与复现脚本回归、相关 vitest、本地提交               | 已完成（`f60bf01`） |
| 第 4 批：无障碍与收尾项        | L1、L2、M4、`bgm-web` 路径核对                | DOM/纯逻辑 Node 脚本验证 `bgm-web`、vitest 相关用例、全量 `npm run gate`、本地提交          | 已完成（本地已提交，见下方序列） |

### 执行补充记录

- **提交序列（均只在本地 `main`，未推送远端）**：评审文档 `4de1f16` → 第 1 批 `603cec7` → 第 2 批 `c25c1f7` → 第 3 批 `f60bf01` → 第 4 批（`git log` 中紧随 `f60bf01` 之后、含本跟踪表收尾的提交）。
- **`bgm-web/`（不在任何 git 仓库内，未伪造提交）**：修改前原始备份存于 `%TEMP%\bgm-web-prefill-backup\`（批次 1–2 前备份）。各批改动：
  - 批次 2：`js/state.js`（`DEFAULT_SETTINGS` 改新仓库新路径 + `migrateLegacyDefaultSettings` 迁移官方旧默认清单路径）、`js/main.js`（设置表单兜底路径更新）；Node mock `localStorage` 验证默认/迁移/自定义三场景通过。
  - 批次 3：`js/sync.js`（`parseShardText` 坏行/列数不符抛错、`joinShards` 同行 `sid` 一致性、`runSync` 表头判空与 `recordCount` 核对）；Node gzip 夹具 + mock `fetch` 4 场景全部通过。
  - 批次 4：`js/state.js`（`saveNow` 捕获配额错误更新 `#storage-hint` 警示并返回布尔，恢复后还原）、`js/grid.js`（分页切片默认每页 200 行、可选 100/200/500/1000，保持 `data-row`/`data-r`/`data-del-row` 为全表绝对行索引；单元格/表头输入框与删除按钮补 `aria-label`；`+ 行` 自动跳末页）、`js/sync.js`（同步结束显式 `emit()` + `saveNow()`，`if (value === '') continue` 仅在 `fill` 模式生效，`overwrite` 允许远端空值清空本地旧值）、`index.html`（补分页容器 `#grid-pager` 与最小 CSP `<meta>`）、`css/app.css`（`.grid-pager` 样式）。全部经 Node stub DOM/localStorage/fetch 脚本验证通过。
- **`文档/数据分片拆分方案-formatVersion2.md`**：M3 勘误已落盘（正整数版本约束、`shardFiles` 去 `!` 非空断言、`joinShardRows` 同行 `sid` 预检说明、§6.2 补 `parseShardText` 返回 `null` 判空与逐 part 表头对清单比对、`recordCount` 由 `loadEntriesFromPath` 核对而非 `joinShardRows`、坏行不再静默跳过的边界说明、§8/§10 关于 `bytes` 为压缩字节数需在 `arrayBuffer` 阶段比对的说明）；已随文档更新一并纳入版本控制。

### 未纳入本次代码改动的说明

- **`bgm-web` 表格复杂虚拟滚动/筛选分页联动**：采用简单分页最小实现（绝对行索引不变，`highlight.js` 按 `data-r` 读取 `sheet.rows[r]` 天然兼容）；筛选结果计数在启用分页时统计当前已渲染页可见行，未重构全局筛选索引（避免扩大交互改动面）。
- **`bgm-web/index.html` CSP**：已核实页面无内联 `<script>`、无 `onclick=`/`onchange=` 内联事件，`vendor/xlsx.full.min.js` 不含 `eval(`/`new Function(`，网络请求仅访问 `https://raw.githubusercontent.com`，因此已加入最小 CSP（`script-src 'self'`、`object-src 'none'`、`connect-src` 白名单仅 raw CDN，`style-src` 保留 `'unsafe-inline'` 以兼容内联空态样式）。若未来在本地 `file://` 下直接双击打开，浏览器本身对 ESM 的 CORS 限制仍需用本地 HTTP 静态服务器访问（与本次改动无关）。

---

_评审执行人：WorkBuddy AI · 评审工具链：`npx skills` 全局安装的上述三技能 + 项目 `coding-discipline`。_
