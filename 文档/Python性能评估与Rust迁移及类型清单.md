# Python 清洗工具性能评估 · Rust 迁移可行性 · 全仓库类型清单

> 分析对象：`clean/`（Python 独立清洗工具）与 `ts/`（WPS 加载项前端源码）
> 结论先行：**不建议整体重写为 Rust**。先做 Python 侧 5 处针对性优化即可拿到大部分收益；Rust 只用于「读取 / 分组去重」这类纯计算热点（PyO3 原生扩展），而不是替换整个工具。
> 本文只做分析，不修改业务代码。
>
> **进度更新（2026-11-24）**：方案 B1 已实施，`SyncStrategy` 重复定义已修复。详见文末「五、已实施的改动」。
> **源码位置说明**：可运行的 Python 工程位于 `D:\编程\awujiana\Archive`（含 `utils/`、`yaml_loader.py`、`pyproject.toml`、`.venv`）；本文提到的 `clean/` 路径相对该工程根目录。

---

## 一、Python 项目为什么慢

### 1.1 执行链路总览

`clean/clean_xlsx.py` 的 `main()` 按阶段串行执行：

| 阶段 | 职责 | 主要实现文件 |
| --- | --- | --- |
| 0.4 | 读取工作簿、定位表头、读入 DataFrame | `clean_xlsx.py` / `excel_io.py` |
| 1 | 过滤空名称 | `clean_stages.py` |
| 2 | 类别列清洗（去 `12\|` 前缀） | `clean_stages.py` / `cleaning_rules.py` |
| 3 | 播出方式 / 改编类型 / 国家提取 | `clean_stages.py` |
| 4 | 标签 + 别名清洗 | `clean_stages.py` / `cleaning_rules.py` |
| 5 | 原作标签归一化 / 国家推断 / 语言填充 | `clean_stages.py` / `cleaner.py` |
| 6 | 去重与增量合并 | `dedup_stages.py` / `incremental_merge.py` |
| 7 | 写回 Excel + 日志 | `result_writer.py` |

耗时分布大致是 **写回 > 清洗 > 读取**，且随行数增长近似线性甚至超线性（`delete_rows` 是 O(n) 行移位）。

### 1.2 热点一：逐行 / 逐单元格的 Python 循环

| 位置 | 代码形态 | 为什么慢 |
| --- | --- | --- |
| `clean/result_writer.py:171` | `for idx, row_data in df_final.iterrows():` 内再 `ws.cell(...).value = val`（`:178`） | `iterrows()` 每行构造 Series；openpyxl 每次 `ws.cell()` 都是对象查找 + 属性写入，N 行 × M 列 = N×M 次 Python 调用 |
| `clean/result_writer.py:194` | `ws.delete_rows(start_row, count)` | openpyxl 删除行需整体移动后续行，删除 k 行是 O(n·k)，删除分散时接近 O(n²) |
| `clean/excel_io.py:65-92` | `for row in tqdm(range(...))` 中 `ws.cell(row, col_idx)` 逐行读写，并清理 `hyperlink` | 整列扫描，每行一次 Python 调用；tqdm 包装本身也有开销 |
| `clean/clean_xlsx.py:240-247` | 循环内 `ws.cell(...)` 判定后 `ws.delete_rows(row)` | 循环中删行 + 行号漂移，既慢又易错 |
| `clean/dedup_stages.py:157` | `for _idx, row in alias_url_df[...].iterrows():` | 同上，`iterrows()` 逐行 |
| `clean/clean_stages.py`（161/181/185/189/192/194/229/254/259/263/268/274/281/283/286 等） | 大量 `df_valid.at[idx, col]` 读写 | `.at[]` 是单元素访问，Python 层逐次调用，无法向量化 |
| `clean/clean_stages.py:396` | `df_valid.apply(_build_protected_set, axis=1)` | `axis=1` 的 `apply` 等价于 Python 逐行循环，且每次都重建 Series/Index |

### 1.3 热点二：读取路径没有全部吃到 Rust

`clean/clean_xlsx.py:267-284`：

- `.xlsx` 且安装了 `python-calamine` 时 → `engine='calamine'`（Calamine 是 Rust 实现的只读引擎，**这部分已经很快**）。
- `.xlsm`（保留 VBA）→ 强制 `openpyxl`（纯 Python + lxml，慢）。
- 未安装 `python-calamine` → 回落到 pandas 默认引擎（`openpyxl`），并在终端提示可安装。

即：**读取快慢取决于用户是否装了 calamine，以及文件是否为 xlsm**。

### 1.4 热点三：纯 Python 的文本规则计算

- `cleaning_rules.py` 中每个 `*_row` 函数都是「单值 → 单值」的纯函数，被 `Series.apply()` 逐元素调用（注释里也说明「无变化时返回原值以保持类型一致，便于 pandas .apply() 调用」）。
- `cleaner.py:68 normalize_original_tags`、`:522 apply_tag_merge_rules` 内部是字符串 `split` / `set` 运算，单次开销小，但 N 行 × 多列 × 多规则后总量可观。
- 这类逻辑**天然适合向量化或下沉到 Rust**，因为无副作用、输入输出都是字符串。

### 1.5 不是瓶颈的部分

- `find_header_row`（`excel_io.py:26`）只扫前 50 行，开销可忽略。
- 规则 YAML 加载（`rules_loader.py`）一次性，可忽略。
- 统计 / 日志（`result_writer.py` 的 `print_*`、`write_session_log`）是 IO 追加，量级小。

---

## 二、能不能用 Rust

### 2.1 结论

**能，但要分层。** 分三档：

| 档位 | 做法 | 预期收益 | 成本 | 风险 | 建议 |
| --- | --- | --- | --- | --- | --- |
| A. 零代码改动 | 装 `python-calamine`；xlsx 一律走 calamine | 读取环节 3-10× | 极低（`pip install`） | 无 | **立刻做** |
| B1. Python 侧改写 | 去掉 `iterrows()`/`.at[]`/`apply(axis=1)`；写回改用 `to_excel`/`xlsxwriter`；批量 `delete_rows` | 写回 5-20×，清洗 2-5× | 中（改 3 个文件） | 低（行为需回归测试） | **优先做** |
| B2. 热点 Rust 扩展 | PyO3 + maturin 封装「分组去重 + 标签归一化」纯函数 | 该阶段 10-50× | 中高（需 Rust 工具链、CI 交叉编译） | 中（发布/兼容） | 视行数规模决定 |
| C. 全量 Rust CLI | 完全重写读写 + 清洗为 Rust 二进制 | 整体 10× 以上 | 很高（复刻全部规则 + GUI） | 高（规则漂移） | **不建议** |

### 2.2 各档位具体方案

**A. 读取提速（已有基础设施）**

- 打包时声明依赖 `python-calamine`，让 xlsx 默认走 Rust 引擎。
- xlsm 无法用 calamine（需保留 VBA）时，可「calamine 读数据 + openpyxl 只写回」，避免 openpyxl 全量读。

**B1. Python 侧改写（性价比最高）**

1. 写回：
   - `save_xlsx_result` 已经用 `to_excel(..., engine='openpyxl')`，进一步可换 `engine='xlsxwriter'`（C 加速，快 2-5×）。
   - `save_xlsm_result` 的 `iterrows()` → 按列切片一次性赋值，或改用「读原表 → 只改变动单元格」的批量 `ws.cell` 循环并去掉内层 `try/except`。
   - 行删除：先用 mask 标记，最后**一次性** `delete_rows` 从下往上合并连续区间（当前已是合并区间，但仍是多次调用）。
2. 清洗：
   - `df_valid.at[idx, col]` → 构造 Series 后用 `Series.map()` / `str` 向量化赋值。
   - `df.apply(func, axis=1)` → 拆成按列的 `Series.map`（每列一个纯函数），复杂度从「行×列」降到「列」。
   - `iterrows()` → `itertuples()` 或直接向量化。
3. 超链接清理（`clean_hyperlinks_in_column`）：
   - 先只读 `ws._hyperlinks` 集合做批量判断，再一次性清空；避免逐行 `ws.cell()`。
   - 或用 openpyxl 的 `ws.iter_rows(min_col=col, max_col=col)` 只遍历目标列。

**B2. 热点下沉 Rust（PyO3 + maturin）**

候选内核（纯函数、易测试、无 Excel 依赖）：

| 内核 | 输入 → 输出 | 对应 Python 现状 |
| --- | --- | --- |
| `dedup_by_name` | `Vec<Row>` → 保留行索引 + 合并后标签 | `dedup_stages.py:308 dedup_duplicate_names` |
| `dedup_by_url` | 同上 | `dedup_stages.py:463 url_cross_name_dedup` |
| `fill_urls` | 名称/别名 → URL 映射填充 | `dedup_stages.py:126 fill_urls_by_name` |
| `normalize_original_tag` | 标签串 → 归一化串 + 国家 | `cleaner.py:68`、`cleaning_rules.py:234` |
| `clean_tags` | 标签串 + 噪声词表 → 清洗串 | `clean_stages.py:309` |

工程要点：

- 用 `maturin` 构建 wheel，`pyproject.toml` + `[tool.maturin]`；保留纯 Python 兜底实现，扩展不可用时自动降级。
- 数据交换用 `Vec<Option<String>>` 或 Arrow（`arrow-rs` / `polars`）避免逐行序列化开销。
- CI 需覆盖 `windows/linux/macos` × `cp39-cp313` 的 abi3 wheel（`abi3-py39` 可大幅减少矩阵）。

**Reader 强化（可选）**

- `calamine`（Rust crate）+ `rust_xlsxwriter` 可组成「读-算-写」全 Rust 管线，用 PyO3 暴露单一 `clean_file(path, opts)` 入口。这是 B2 的极端形态，仍保留 Python CLI/GUI 外壳。

**C. 全量 Rust 为什么不划算**

- 规则全在 YAML（`config/*.yaml`）+ Python 字符串逻辑里，重写等于把 3000+ 行 Python 逐条翻译，回归成本极高。
- 已有 40+ 条清洗规则与别名/国家/语言推断，任何细微差异都会造成数据不一致。
- GUI（`gui.py` / `gui_helpers.py`）用 Tkinter，Rust 重写无收益。
- 收益上限受 IO 限制（Excel 文件读写），纯计算占比没那么高。

### 2.3 推荐落地顺序

```
① 装 python-calamine（今天就能做，零代码）
② 改 result_writer.py 写回路径（iterrows/delete_rows/超链接）→ 最大收益
③ 改 clean_stages.py 的 .at[] / apply(axis=1) → 次大收益
④ 用真实大文件（建议 2 万行以上 xlsx + xlsm 各一份）跑 before/after 计时
⑤ 若仍不达标，再用 PyO3 下沉 dedup + 标签归一化
```

> 关键提醒：**没有实测就没有结论**。上表倍数是基于代码形态的经验估计，落地前必须用真实文件做 baseline（`time.time()` 已埋在 `print_final_summary` 的 `elapsed`）。

---

## 三、全仓库枚举类型清单

说明：
- 「字面量联合」= `type X = 'a' | 'b'`。
- 「const 派生」= `const ARR = [...] as const; type X = (typeof ARR)[number]`。
- 「zod 派生」= `type X = zInfer<typeof XSchema>`。
- 行号以当前源码为准。

### 3.1 字面量联合类型（可直接枚举取值）

| 类型 | 取值 | 位置 |
| --- | --- | --- |
| `SyncSourceType` | `'github' \| 'gitlab' \| 'gitee' \| 'local' \| 'gist'` | `ts/sync/github-config.ts:25` |
| `SyncStrategy` | `'add-update' \| 'add-only' \| 'update-only' \| 'mirror' \| 'force-overwrite'` | `ts/sync/github-sync-diff.ts:377` |
| `CleanRisk` | `'low' \| 'medium' \| 'high'` | `ts/panel/clean-rules.ts:22` |
| `CleanKind` | `'duplicateNameRows' \| 'duplicateUrlRows' \| 'emptyNameRows' \| 'noiseRows' \| 'cellTransform'` | `ts/panel/clean-rules.ts:28` |
| `CellTransformId` | `'stripNoiseTags' \| 'normalizeTagSeparator' \| 'stripCategoryNumberPrefix' \| 'dedupAliasAgainstName' \| 'normalizeOriginalTag'` | `ts/panel/clean-rules.ts:41` |
| `matchType`（`MatchResult` 字段） | `'exact' \| 'alias' \| 'unmatched' \| 'error'` | `ts/sync/enrich-types.ts:35` |
| `kind`（`EnrichResultItem` 字段） | `'matched' \| 'unmatched' \| 'error'` | `ts/sync/enrich-types.ts:74` |
| `PluginSourceKind` | `'github' \| 'api' \| 'local'` | `ts/plugins/plugin-types.ts:131` |
| `PluginSignatureStatus` | `'verified' \| 'unsigned' \| 'untrusted-key' \| 'invalid' \| 'unsupported'` | `ts/plugins/plugin-types.ts:96` |
| `PluginUpdateStatus` | `'updated' \| 'up-to-date' \| 'failed' \| 'needs-permission' \| 'needs-trust' \| 'skipped'` | `ts/plugins/plugin-updater.ts:20` |
| `SearchKind` | `'all' \| 'anime' \| 'tv' \| 'movie'` | `ts/services/data-center-search.ts:11` |
| `SearchScope` | `'local' \| 'online' \| 'both'` | `ts/services/data-center-search.ts:14` |
| `DiffRowKind` | `'keep' \| 'delete' \| 'insert' \| 'context'` | `ts/ui/diff-view.ts:30` |
| `StatTone` | `'default' \| 'success' \| 'warning' \| 'error' \| 'accent'` | `ts/ui/stat-cards.ts:23` |
| `ProgressMode` | `'modal' \| 'inline' \| 'detach'` | `ts/ui/components/progress.ts:25` |
| `DetachableMode` | `'float' \| 'native'` | `ts/ui/components/detachable-panel.ts:283` |
| `LogLevel` | `'INFO' \| 'WARN' \| 'ERROR' \| 'DEBUG'` | `ts/tools/logger.ts:14` |
| `OperationLogLevel` | `'info' \| 'ok' \| 'warn' \| 'error'` | `ts/tools/operation-log.ts:21` |
| `HttpMethod` | `'GET' \| 'POST' \| 'PUT' \| 'DELETE' \| 'PATCH'` | `ts/tools/http.ts:14` |
| `ExportFormat` | `'csv' \| 'txt'` | `ts/tools/file-export.ts:21` |
| `AutoInstallStatus` | `'launched' \| 'unsupported' \| 'failed'` | `ts/tools/update-install.ts:38` |
| `IntegrityStatus` | `'verified' \| 'mismatch' \| 'skipped'` | `ts/tools/update-check.ts:415` |
| `WebDialogStrategy` | `'web-dialog' \| 'show-dialog'` | `ts/tools/wps-web-dialog.ts:31` |
| `TargetCachePurpose` | `'sync-panel' \| 'enrich'` | `ts/tools/target-detect-cache.ts:29` |
| `GithubConfigMissingField` | `'path' \| 'gistId' \| 'ownerRepoPath' \| null` | `ts/ui/handlers/github-settings.ts:406` |
| `PreviewView` | `'table' \| 'card'` | `ts/panel/highlight-preview-render.ts:32` |
| `SeasonMonth` | `1 \| 4 \| 7 \| 10`（数字字面量） | `ts/panel/highlight-season.ts:30` |
| `SeasonFilterRange` | `'all' \| 'year' \| 'quarter' \| 'month' \| 'future'` | `ts/panel/highlight-season.ts:189` |
| `SyncMappingGroup` | `'basic' \| 'meta' \| 'stats' \| 'relations' \| 'alias'` | `ts/sync/sync-mapping.ts:23` |
| `ManifestOrigin` | `'remote' \| 'bundled' \| 'none'` | `ts/i18n/locale-manifest.ts:268` |
| `PackState` | `'missing' \| 'outdated' \| 'current'` | `ts/i18n/locale-manifest.ts:352` |
| `RuleIssueCode` | `'range-empty' \| 'range-unparsable' \| 'range-sheet-prefix' \| 'range-out-of-sheet' \| 'formula-empty' \| 'formula-redundant-equals' \| 'formula-quote-unbalanced' \| 'formula-other-sheet'` | `ts/panel/conditional-format-check.ts:38` |
| `BgmMeResult` / `BgmMeRawResult` | 判别联合（`ok: true/false` 分支） | `ts/tools/util/bgm-me.ts:38` / `:55` |
| `PluginActivateResult` | `{ ok: true; plugin } \| { ok: false; reason }` | `ts/plugins/plugin-runtime.ts:34` |
| `PluginManifestResult` | `{ ok: true; manifest } \| { ok: false; errors }` | `ts/plugins/plugin-types.ts:178` |
| `PluginManifestFetchResult` | `PluginOperationFailure \| { ok: true; manifest; baseUrl; signatureStatus }` | `ts/plugins/plugin-market.ts:43` |
| `PluginInstallResult` | `PluginOperationFailure \| { ok: true; manifest; pendingPermissions; signatureStatus }` | `ts/plugins/plugin-market.ts:52` |
| `ClipboardCopyResult` | `{ ok: true } \| { ok: false; kind: 'unsupported' \| 'error'; message }` | `ts/tools/util/index.ts:749` |
| `ContextMenuItem` | `ContextMenuAction \| ContextMenuSeparator` | `ts/ui/components/context-menu.ts:68` |
| `CellValue` | `string \| number \| boolean \| null` | `ts/plugins/host-api.ts:21` |
| `StandardRecord` | `Record<string, CellValue>` | `ts/plugins/host-api.ts:24` |
| `WpsCellValue` | `string \| number \| boolean \| Date \| null` | `ts/tools/wps.ts:18` |
| `WpsFormula` | `string \| WpsCellValue[][] \| null` | `ts/tools/wps.ts:24` |
| `WpsSelection` | `WpsRange \| null` | `ts/tools/wps.ts:31` |
| `ExportCell` | `string \| number \| boolean \| null \| undefined` | `ts/tools/file-export.ts:33` |
| `NameUrlMap` | `Record<string, string>` | `ts/tools/auto-fill-url.ts:15` |

### 3.2 `as const` 数组派生的枚举类型

| 类型 | 底层常量 | 取值 | 位置 |
| --- | --- | --- | --- |
| `PluginPermission` | `PLUGIN_PERMISSIONS` | `sheet.read / sheet.write / data.read / data.write / net.fetch / storage / ui.toast / ui.pane / log` | `ts/plugins/plugin-types.ts:17-29` |
| `LocaleCode` | `LOCALE_CODES` | `'zh-CN' / 'zh-TW' / 'en'` | `ts/i18n/translate.ts:14-17` |
| `ThemeMode` | `THEME_MODES` | `'dark' / 'light' / 'system' / 'schedule'` | `ts/tools/config.ts:245-246` |
| `ModalButtonsPosition` | `MODAL_BUTTON_POSITIONS` | `'inside' / 'outside'` | `ts/tools/config.ts:350-356` |
| `ClusterMode` | `CLUSTER_MODES` | `'formula' / 'range-formula' / 'column' / 'row'` | `ts/tools/config.ts:378-387` |
| `MergeMode` | `MERGE_MODES` | `'adjacent' / 'union'` | `ts/tools/config.ts:434-441` |
| `ListType` | `LIST_TYPES` | `'all' / 'collect' / 'wish' / 'do'` | `ts/tools/config.ts:481-482` |
| `TimeFilterRange` | `TIME_FILTERS` | `'all' / 'year' / 'quarter' / 'month' / 'future'` | `ts/tools/config.ts:502-503` |
| `MouseShortcutAction` | `MOUSE_ACTIONS` | `'none' / 'solo' / 'hide'` | `ts/tools/shortcuts.ts:291-294` |

> 注意：`ListType`（`all/collect/wish/do`）与 `TimeFilterRange`（`all/year/quarter/month/future`）取值高度相似，但语义不同，勿混用。

### 3.3 zod 派生类型（运行时校验 → 静态类型）

| 类型 | Schema | 位置 |
| --- | --- | --- |
| `SyncStrategy` | `SyncStrategySchema` | `ts/schemas/plugin-storage.ts:12` |
| `GithubConfig` | `GithubConfigSchema` | `ts/schemas/plugin-storage.ts:31` |
| `FullConfig` | `FullConfigSchema` | `ts/schemas/plugin-storage.ts:41` |
| `GithubEntry` | `GithubEntrySchema` | `ts/schemas/github-entry.ts:27` |
| `BgmUser` | `BgmUserSchema` | `ts/schemas/bgm-user.ts:18` |
| `BgmCollection` / `BgmCollectionSubject` | `BgmCollectionSchema` / `BgmCollectionSubjectSchema` | `ts/schemas/bgm-collection.ts:56-57` |

**⚠️ 同名冲突（已修复）**：`SyncStrategy` 曾有两处定义：

1. `ts/schemas/plugin-storage.ts:12` —— zod 派生，配合配置持久化。
2. `ts/sync/github-sync-diff.ts:377` —— 字面量联合，配合 `SYNC_STRATEGY_LABELS` 下拉展示。

现已统一为**单一来源**：`ts/sync/github-sync-diff.ts` 导出 `SYNC_STRATEGIES` 常量数组与 `SyncStrategy` 类型；`plugin-storage.ts` 用 `z.enum(SYNC_STRATEGIES)` 生成 schema，并 `export type { SyncStrategy }` 转发，因此两处不会再漂移。

> 遗留：`sourceType` 的取值仍在 `plugin-storage.ts:21-24` 用 `.enum([...])` 重复硬编码（与 `github-config.ts:25` 的 `SyncSourceType` 两份）。本次未改动；若后续要彻底消除，可把 `SYNC_SOURCE_TYPES` 常量挪到零依赖模块后共用。

### 3.4 函数签名 / 工具类型（非枚举，仅备查）

| 类型 | 定义 | 位置 |
| --- | --- | --- |
| `SyncProgressCallback` | `(current, total, message) => void` | `ts/tools/http.ts:15` |
| `ProgressCallback` | `(progress: EnrichProgress) => void` | `ts/sync/enrich-types.ts:107` |
| `CleanProgressCallback` | `(done, total, message) => void` | `ts/panel/clean-engine.ts:191` |
| `CleanTranslate` | 翻译函数签名 | `ts/panel/clean-engine.ts:60` |
| `EventHandler<T>` | `(data: T) => void` | `ts/tools/events.ts:17` |
| `SyncRunner` | `() => Promise<SyncRunSummary>` | `ts/core/ui-bridge.ts:99` |
| `FetchText` | `(url) => Promise<...>` | `ts/i18n/locale-manifest.ts:233` |
| `LocaleMessages` | `Readonly<Record<string, string>>` | `ts/i18n/translate.ts:45` |
| `infer<S>` | zod 兼容层类型提取 | `ts/tools/zod-compat.ts:629` |

### 3.5 Python 侧的类型情况

`clean/` 几乎没有声明式枚举，只有一处 `Literal`：

| 位置 | 内容 | 说明 |
| --- | --- | --- |
| `clean/clean_xlsx.py:283` | `cast('Literal["xlrd", "openpyxl", "odf", "pyxlsb", "calamine"] \| None', engine)` | 仅用于 `pd.read_excel(engine=...)` 的类型收窄，**运行时可选值即这 5 个引擎名** |

其余「枚举」都是**运行期字符串约定**，没有类型约束（这是 Python 侧可维护性风险点）：

| 语义 | 可选值 | 位置 |
| --- | --- | --- |
| GUI 清洗模式 `mode` | `'default' / 'new_from' / 'update_from' / 'keep_url' / 'delete_url'` | `clean/gui_helpers.py:76-77`、`:246` |
| CLI 互斥参数 | `--new-from` / `--update-from` / `--keep-url` / `--delete-url` | `clean/clean_xlsx.py` 文件头文档、`main_helpers.py:24 ParsedArgs` |
| 输入文件扩展名 | `.xlsx` / `.xlsm` | `clean/excel_io.py:95 xlsx_file` |
| 表头 URL 关键词集 | `Bangumi_URL / Bangumi URL / URL / BGM_URL / bgm_url / bgm.tv` | `clean/excel_io.py:28` |

参数结构体（`NamedTuple`）也是最接近「类型定义」的存在：

- `ParsedArgs`：`filepath / sheet_name / new_from / update_from / keep_url / delete_url`（`clean/main_helpers.py:24`）
- `FileBackupResult`：`filepath / is_xlsm / wb / session_log_path / backup_path`（`clean/main_helpers.py:39`）
- `ColumnsResult`：列名 / 列索引集合（`clean/main_helpers.py:161`）

> 建议（可选，本次不做）：给 `mode` 引入 `Literal['default','new_from','update_from','keep_url','delete_url']`，让 mypy 在 `gui_helpers.py` 的 if/elif 分支里发现漏写的模式。

---

## 四、下一步

已完成（见第五节）。其中全量 Rust CLI 已落地（5.3），剩余可选：

1. **实测基线**：用 1 万 / 5 万行两份真实数据，记录 `elapsed` 前后对比。当前改造是「降低常数与调用次数」，未做基准测试，**不要在没有数据的情况下对外宣称具体倍数**。
2. **xlsm 写回**：Python 版仍依赖 openpyxl 原位写回；Rust CLI 已改为 ZIP 级原位写回（`patch.rs`），无需该方案。
3. **PyO3 下沉**：若实测仍不达标，再把 `dedup_*` / 标签归一化做成原生扩展（方案 B2）。
4. **`sourceType` 去重**（可选）：把 `SYNC_SOURCE_TYPES` 挪到零依赖模块，和 `SyncStrategy` 一样单一来源。

---

## 五、已实施的改动

### 5.1 Python（方案 B1）

| 文件 | 改动 | 效果 |
| --- | --- | --- |
| `clean/excel_io.py` | `clean_hyperlinks_in_column` 改为直接读 `ws._cells` 稀疏表，跳过不存在的单元格；移除 `tqdm` 逐行进度条 | 不再为空白行创建 Cell 对象，循环体只剩真实单元格 |
| `clean/result_writer.py` | `save_xlsm_result` 用 `itertuples()` 替代 `iterrows()`；预先把列映射为 `(列号, 元组下标)`；去掉逐单元格 `try/except`；用 `isinstance` 快速判定空值 | 每行少构造一个 Series，每格少一次字典查找与异常框架 |
| `clean/clean_stages.py` | 保护集合：`apply(axis=1)` → 按列 `str.strip()` 后 `zip` 逐行构造；国家推断：`apply(axis=1)` → `to_dict('records')` 后循环 | 消除逐行 Series 构造（pandas 最慢的用法之一） |
| `clean/dedup_stages.py` | 别名扩展：`iterrows()` → 先取 `tolist()` 再 `zip` | 同上 |
| `clean/cleaning_rules.py` | `infer_country_xlsx_row` 参数类型由 `pd.Series` 放宽为 `Mapping[str, object]`，兼容 dict；移除不再使用的 `pandas` 导入 | 支持 records 调用，减少依赖 |

**验证结果**（`D:\编程\awujiana\Archive`，`.venv`）：

- `python -m compileall -q clean` 通过；
- `pytest tests -q` → **336 passed, 8 skipped**，覆盖率 90.10%；
- 额外冒烟测试覆盖三条改动路径：超链接清理（含 hyperlink 与 `=HYPERLINK` 公式）、`save_xlsm_result` 删除行后行号上移、`infer_country_xlsx_row` 以 dict 调用，全部通过。

> 改造保持行为一致：空值判定、仅写非空单元格、删除行区间合并等逻辑均未改变。真实性能收益需按第四节第 1 条实测。

### 5.2 TypeScript（`SyncStrategy` 去重）

| 文件 | 改动 |
| --- | --- |
| `ts/sync/github-sync-diff.ts` | 新增 `export const SYNC_STRATEGIES = [...] as const`，`SyncStrategy = (typeof SYNC_STRATEGIES)[number]` |
| `ts/schemas/plugin-storage.ts` | `SyncStrategySchema = z.enum(SYNC_STRATEGIES)`；`export type { SyncStrategy }` 转发，不再自行声明字面量 |

**验证结果**：`tsc --noEmit -p tsconfig.build.json` 通过；`eslint` 对两个改动文件无报错。

### 5.3 Rust 全量 CLI（`Archive/rust/bgm-cleaner`）

已按用户要求把 `clean/` 的整套清洗流程完整改写为 Rust CLI（不做 GUI）。

| 模块 | 对应 Python | 职责 |
| --- | --- | --- |
| `cli.rs` | `main_helpers.py` 参数解析 | `[文件路径] [工作表名]`、`--new-from`、`--update-from`、`--keep-url`、`--delete-url`、`--rules-dir`；参数互斥与扩展名校验 |
| `table.rs` | `excel_io.py` / `clean_xlsx.py` 读取 | `calamine` 读取为二维网格；表头定位、列检测、列自动创建；记录每行的原始数据偏移（供原位写回） |
| `patch.rs` | `result_writer.py` 写回 | ZIP 级原位写回：只重写目标工作表的 `sheetData`，其余部件逐字节复制，保留其他工作表、样式、公式、批注、合并单元格、绘图与 xlsm 的 VBA 工程 |
| `rules.rs` | `rules_loader.py` | 直接解析现有 YAML/JSON（`config/tag_normalize_rules.yaml`、`rules/*.yaml`、`rules/label_words.json`），不硬编码规则 |
| `tagrules.rs` | `cleaning_rules.py` + `cleaner.py` 纯函数 | 值清洗、标签解析、标签合并、别名冗余清洗、原作标签归一化、国家推断、语言填充 |
| `company.rs` | `cleaner.py::apply_company_mappings` | 制作公司正则映射、括号安全拆分、递归策略（Python lookbehind 已改为手写扫描） |
| `stages.rs` | `clean_stages.py` | 类别清洗、播出方式/改编类型/国家提取、标签与别名清洗、国家语言格式、公司映射、最终归一化 |
| `dedup.rs` | `dedup_stages.py` + `incremental_merge.py` | URL 补全、同名去重（日期/集数保护、`--keep-url` 分组）、URL 跨名称去重、增量/更新合并 |
| `report.rs` | `result_writer.py` | 处理报告、会话日志、日志轮转、`=HYPERLINK` 公式清洗 |

**用法**：

```bash
bgm-cleaner <文件.xlsx|.xlsm> [工作表名] [--new-from N | --update-from N] [--keep-url] [--delete-url URL]
```

规则目录默认指向编译期 `../../clean`（即 `Archive/clean`），可用 `--rules-dir` 或环境变量 `BGM_CLEAN_RULES_DIR` 覆盖。

**验证结果**：

- `cargo build` 无警告；
- `cargo test` → **17 passed**（12 个纯函数单测 + 5 个合成 fixture 端到端测试：默认去重模式、`--keep-url` 同 URL 去重、`--delete-url` 原位写回、xlsx 原位写回保真、xlsm VBA 保真）；
- 手动冒烟：增量合并（`--new-from`）、`--delete-url`（含末尾斜杠归一）、`.xlsm`（VBA 工程保留）均通过。

**与 Python 版的行为差异（需知悉）**：

1. `xlsx` 与 `xlsm` 统一采用**原位写回**：保留其他工作表、前置说明行、单元格样式、合并单元格、批注、绘图与 VBA；Python 的 `xlsx` 路径用 `pandas.to_excel` 新建工作簿，会丢失这些内容。
2. 清洗后为空的单元格会被清空（保留样式）；Python 的 `xlsm` 路径跳过空值，可能残留旧值。
3. 去重删除行采用「重排保留行 + 跳过删除行」重编号写入；行号未变的单元格公式原样保留，行号变化的公式降级为文本值（openpyxl 的 `delete_rows` 同样不翻译公式引用）。
4. 被过滤的空名称行按原位置保留（只做行号重编号），与 Python 的 DataFrame 索引语义一致。
5. 数值单元格整型按 `12` 输出（Python `dtype=str` 可能得到 `12.0`），日期统一为 `YYYY-MM-DD HH:MM:SS`。
6. 读取阶段即对单元格做 `clean_val`（去首尾空白、全角空格转半角），与原 Python 的缓存值语义一致。
