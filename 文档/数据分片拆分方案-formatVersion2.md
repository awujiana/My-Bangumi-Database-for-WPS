# 数据分片拆分方案（formatVersion 2）

> 状态：**设计草案**（待评审后实施）
> 关联文档：[数据分片存储方案.md](./数据分片存储方案.md)（v1 契约，已实施）
> 涉及仓库：`Archive`（生产端 `rust/bgm-pipeline`）、`Bangumi-Archive-Excel`（数据仓库）、`Excel加载项/BGM/My-Bangumi-Database-for-WPS`（消费端）

## 一、背景与问题

### 1.1 现状

2026-12-08 期数据仓库中，单文件体积最大的两个分片已越过 GitHub 的 50 MB 建议线：

| 分片文件 | 2026-11-24 期 | 2026-12-08 期 | 两周增量 |
|---|---:|---:|---:|
| `data/manga/manga.summary.jsonlines.gz` | 81.7 MB | **82.3 MB** | +0.6 MB |
| `data/game/game.summary.jsonlines.gz` | 50.0 MB | **51.3 MB** | +1.3 MB |

其余分片均在 50 MB 以下。

### 1.2 触发原因

- GitHub 对单文件有 **100 MB 硬限制**（超过即 pre-receive 拒绝整个 push，`GH001`），超过 50 MB 给出建议性告警。
- 按当前增速，`manga.summary` 约一年内逼近 100 MB，`game.summary` 一年半左右；一旦越线，周更推送会被直接拒绝（2026-12-14 已因 12-01 期差异文件超限被拒过一次）。
- 压缩已用 `flate2::Compression::best()`（gzip level 9），没有继续压缩的空间。
- 分片设计初衷是「每片按需下载」，但 `summary` 片（每行 `[sid, summary]`）天然是最大的单片，无法靠调参解决。

### 1.3 为什么 v1 契约不能直接拆成多个文件

逐条对照插件现有实现：

1. `ts/sync/shard-manifest.ts` 的 `joinShardRows()`：**要求所有选中分片的 `rows.length` 相同**（否则抛「各分片行数不一致」）；并检查同一非 `sid` 字段不得出现在两个分片中。
2. `ts/sync/shard-fetch.ts` 的 `loadEntriesFromPath()`：每个选中分片只按 `shard.file` 下载**一个**文件。
3. `parseShardManifest()`：`formatVersion > SUPPORTED_FORMAT_VERSION`（当前 = 1）时直接返回 `null`——旧插件读 v2 会明确报错，不会静默写错数据。

因此，拆行必须引入新的清单契约（v2）。

## 二、目标与非目标

**目标**

1. 任意分片可拆为多个物理文件，每个文件 ≤ 45 MiB（低于 50 MB 告警线，留足余量）。
2. 数据零损失：行序不变、内容不变、字段不变；拼接后的逻辑分片与拆分前逐行一致。
3. 下载语义不变：插件仍按分片名/字段选片，未选中的分片（如 `infobox`）不下载。
4. 新插件同时兼容 v1 与 v2 清单；未拆分的类型继续输出 v1。
5. 生产端自动决策：仅当某分片超过阈值时拆分，其余分片/类型零变化。

**非目标**

- 不改 6 分片划分与字段定义，不改 `differences/`、`xlsx/`、README 徽章等其他产物。
- 不引入新压缩算法（zstd/brotli）或 Git LFS。
- 不改 `selectShards()` 的选片逻辑与 Excel 列映射。

## 三、方案总览

- **逻辑分片（shard）不变**：仍为 6 个名字与字段（`base / meta / relations / stats / summary / infobox`）。
- **物理文件**：超过阈值的分片按**行**切成 N 个 part 文件；每个 part 与普通分片同格式（首行字段表头 + 值数组行，gzip，`mtime=0` 保证可复现）。
- **清单 v2**：`formatVersion: 2`；被拆分分片的清单条目用 `parts: [{file, bytes, sha256}, ...]` 取代 `file/bytes/sha256`，其余条目与 v1 完全一致。
- **插件**：选中某分片时，若其清单条目是 `parts`，按顺序下载全部 part、各自解析、拼接行，得到与原单文件完全相同的逻辑分片，再走原有 `joinShardRows()` 校验与合并。
- **未拆分的类型清单保持 `formatVersion: 1`**，旧插件对它们完全不受影响。

## 四、清单格式 v2 规范

以 `manga` 为例（仅 `summary` 被拆分）：

```json
{
  "formatVersion": 2,
  "subjectType": 1,
  "typeLabel": "manga",
  "updatedAt": "2026-12-08",
  "recordCount": 428896,
  "shards": [
    {
      "name": "base",
      "file": "manga.base.jsonlines.gz",
      "fields": ["sid", "name", "..."],
      "bytes": 12345678,
      "sha256": "…"
    },
    {
      "name": "summary",
      "fields": ["sid", "summary"],
      "bytes": 86200000,
      "parts": [
        { "file": "manga.summary.part01.jsonlines.gz", "bytes": 43100000, "sha256": "…" },
        { "file": "manga.summary.part02.jsonlines.gz", "bytes": 43100000, "sha256": "…" }
      ]
    }
  ]
}
```

**字段规则**

| 规则 | 说明 |
|---|---|
| `formatVersion` | 取 `1` 或 `2`；只要任一 shard 含 `parts`，必须为 `2` |
| 分片条目二选一 | 单文件分片用 `file` + `bytes` + `sha256`；拆分分片用 `parts` + `bytes`（分片级 `sha256` 省略）。`file` 与 `parts` **互斥** |
| `parts` | 非空数组，**顺序即行序**；每项 `{ file, bytes, sha256 }`，`file` 为清单同目录下的文件名 |
| 分片级 `bytes`（拆分时） | 各 part `bytes` 之和（供 README 徽章、清单统计复用） |
| 文件命名 | `<label>.<shard>.part<NN>.jsonlines.gz`，`NN` 两位补零从 `01` 起（最多 99 片） |
| part 内容 | 首行 = 该分片 `fields` 的 JSON 数组；其后每行 = 该分片的值数组；第 1..N 片按行连续切分，**拼接后行序与拆分前完全一致** |
| 行数约束 | 每个 part 行数之和 = `recordCount`；所有分片总行数 = `recordCount`（沿用 v1 校验） |
| 旧单文件 | 拆分后原 `<label>.<shard>.jsonlines.gz` **删除**，清单不再引用 |

**为什么不做成「多个独立 shard」**：`joinShardRows()` 要求非 `sid` 字段全局唯一且各片行数相等，按行拆出的多个分片两者都不满足；也不改字段名（`summary` 是插件字段映射与 Excel 列名的锚点）。

## 五、生产端改造（Archive / `rust/bgm-pipeline`）

### 5.1 `src/step09.rs`

**常量**

```rust
/// 单分片拆分阈值：45 MiB（低于 GitHub 50 MB 告警线，留出余量）
const SPLIT_THRESHOLD_BYTES: u64 = 45 * 1024 * 1024;
```

**数据结构**

- `ShardInfo` 增加 `parts: Option<Vec<ShardPartInfo>>`；`ShardPartInfo { file: String, bytes: u64, sha256: String }`。
- `write_manifest()`：当 `shard_items` 任一含 `parts` 时 `formatVersion` 写 `2`，否则 `1`；拆分分片输出 `{name, fields, bytes(求和), parts}`，非拆分分片输出与 v1 相同。

**拆分流程**（在现有 `convert_file()` 写完 6 个分片、`GzEncoder::finish()` 之后执行）

1. 对每个分片文件取 `bytes = metadata.len()`；若 `bytes <= SPLIT_THRESHOLD_BYTES`，跳过。
2. 估算片数 `n = max(2, ceil(bytes / SPLIT_THRESHOLD_BYTES))`。
3. **按未压缩字节均衡切分**（避免按行数切导致长短 `summary` 分布不均）：
   - 第 1 遍流式解压读原分片：统计总行数与各行未压缩字节数（只累计，不驻留内存）。
   - 计算每片目标未压缩字节 `target = total_uncompressed / n`；第 2 遍流式读：累计到 `target` 且不是最后一片时切到下一片；每个 part 写入独立 `GzEncoder(mtime=0, Compression::best())`，首行写表头。
   - 写完后检查每个 part 的实际压缩体积：若仍有 part > `SPLIT_THRESHOLD_BYTES`，`n += 1` 重做（概率低，作为兜底）。
4. 校验：各 part 行数之和 == 原分片行数 == `recordCount`；每个 part 计算 `bytes` 与 `sha256`。
5. 删除原单文件，生成 `parts` 数组（文件名 `shard_filename` 派生：`<label>.<shard>.part{01}.jsonlines.gz`）。
6. 记录日志：`分片 manga.summary 82.3 MB 超过阈值，已拆为 2 片（41.2 MB / 41.1 MB）`。

**确定性**：`mtime=0`、固定阈值与均衡算法 → 相同输入产出逐字节相同的 part 与清单。

**性能**：只对超阈值分片多一遍解压 + 一遍重压（约几秒到十几秒），其余分片零开销。

### 5.2 其他读取清单的模块（必须同步改）

| 文件 / 函数 | 现状 | 改造 |
|---|---|---|
| `src/discover.rs::manifest_up_to_date` | 只读条目 `file`/`bytes` 校验文件存在与大小 | 支持 `parts`：逐 part 校验存在且 `bytes` 匹配；否则返回 `false`（触发重建） |
| `src/badges.rs::collect_stats` | 只读条目 `file`，对单文件算磁盘大小与 gzip ISIZE 原始大小 | 支持 `parts`：累加所有 part 的磁盘大小与原始大小（`file_sizes` 逐文件调用后求和） |
| `src/push_repository.rs::data_files` | 以 `<label>.` 前缀 + `.jsonlines.gz`/`.manifest.json` 后缀筛选磁盘文件 | part 文件**自动命中**，无需改 |
| `src/push_repository.rs`（暂存删除） | 只 `git add` 当前磁盘上存在的文件 | **需补**：对 `git ls-files data/<label>/` 中「已跟踪但磁盘不存在」的文件也执行 `git add`，确保拆分后被删除的旧单文件提交为删除（否则旧文件残留仓库且 `collect_stats` 重复计量） |
| `src/create_release.rs::find_manifest_stats` | 只读 `recordCount`/`updatedAt` | 无需改 |

### 5.3 测试（cargo test）

- 拆分函数（阈值参数化，测试用极小阈值如 1 KB）：合成若干行长不一的记录 → 拆分 → 拼接各 part 行与原行逐行相等；每 part 首行表头正确；`bytes`/`sha256` 与文件一致；行数之和 = 原行数。
- 均衡性：构造「前重后轻」的合成数据，验证按未压缩字节均衡后各 part 压缩体积差值可控；构造单行超大导致某 part 超阈值时，`n += 1` 重试生效。
- 清单：v2 序列化字段完整（`formatVersion: 2`、`parts`、分片级 `bytes` 为和、无分片级 `sha256`）；无拆分时仍输出 `formatVersion: 1`（回归）。
- `discover::manifest_up_to_date`：v2 夹具全部 part 存在 → true；删掉一个 part → false。
- `badges::collect_stats`：v2 夹具（含拆分分片）统计的磁盘大小/原始大小 = 各文件之和。
- `push_repository`：`data_files` 命中 `manga.summary.part01.jsonlines.gz`；已跟踪旧单文件被删除时进入 `git add` 列表（可用临时 git 仓库夹具，沿用现有测试风格）。

**真机对拍**（实现后、合入前）

1. 用阈值覆盖（如 10 MiB）对 `dump-2026-12-08` 的 `type=1` 跑一次 step09，确认：每个 part ≤ 阈值；各 part 行数之和 = `recordCount`；把各 part 解压拼接后与「未拆分运行」的 `manga.summary.jsonlines.gz` 解压内容 **逐字节一致**；`sha256` 与清单一致；重复运行幂等（`manifest_up_to_date` 为真时跳过）。
2. 还原默认阈值（45 MiB）重跑，确认仅 `manga.summary`、`game.summary` 被拆分，其余 4 片与 4 个其他类型清单保持 v1 不变。

## 六、消费端改造（插件 `My-Bangumi-Database-for-WPS`）

### 6.1 `ts/sync/shard-manifest.ts`

- 常量：`SUPPORTED_FORMAT_VERSION = 2`（`parseShardManifest` 要求 `Number.isSafeInteger(version) && version >= 1 && version <= SUPPORTED_FORMAT_VERSION`；自 2026-12-28 起显式拒绝 `0`、负数与小数版本号，改常量即可兼容 v1/v2）。
- 类型：

```ts
export interface ShardPartDescriptor {
  file: string
  bytes?: number
  sha256?: string
}

export interface ShardDescriptor {
  name: string
  /** 单文件分片（未拆分）；与 parts 互斥 */
  file?: string
  /** 拆分后的物理文件，顺序即行序（仅 formatVersion >= 2） */
  parts?: ShardPartDescriptor[]
  fields: string[]
  bytes?: number
  sha256?: string
}
```

- `isShardDescriptor`：校验 `name`、`fields` 非空；`file` 与 `parts` **恰有其一**；`parts` 为非空数组且每项 `file` 为非空字符串（`bytes`/`sha256` 若存在则校验类型）。
- `parseShardManifest`：`version === 1` 时拒绝带 `parts` 的条目（严格保持 v1 契约）；`version === 2` 时按上面规则校验；解析结果保留 `parts`。
- 新增导出辅助函数 `shardFiles(shard: ShardDescriptor): string[]`：返回 `shard.parts ? shard.parts.map((p) => p.file) : shard.file === undefined ? [] : [shard.file]`（用显式判断代替 `shard.file!` 非空断言，供下载、日志、测试复用）。
- `selectShards()`、`buildFieldIndex()` **不改**：它们只关心逻辑分片（`name`/`fields`）。注意 `joinShardRows()` 自 2026-12-28 起增加了「各分片同一行的 `sid` 必须相等」预检（不校验 `recordCount`），v2 只要 part 顺序即行序即可天然满足。

### 6.2 `ts/sync/shard-fetch.ts`

`loadEntriesFromPath()` 中选中分片的下载循环改为：

```ts
for (const shard of picked) {
  const files = shardFiles(shard)
  const rows: unknown[][] = []
  let fields: string[] | null = null
  for (const fileName of files) {
    const shardPath = resolveSiblingPath(path, fileName)
    const text = await fetchText(shardPath)
    const data = parseShardText(shard.name, text)
    if (!data) throw new Error(`分片表头非法：${shardPath}（首行应为字段名数组）`)
    // 逐个 part 表头都必须与清单 shard.fields 完全一致，不能只比对第一个 part
    if (data.fields.length !== shard.fields.length || data.fields.some((f, i) => f !== shard.fields[i])) {
      throw new Error(`分片表头与清单不一致：${shardPath}`)
    }
    if (fields === null) fields = data.fields
    rows.push(...data.rows)
  }
  datas.push({ name: shard.name, fields: fields ?? shard.fields, rows })
}
```

- 必须判空 `parseShardText` 返回值：`parseShardText` 在空文件或表头非法时返回 `null`（而非抛错），原草案片段 `data.fields` 会直接触发 TypeError。
- part 表头 `data.fields` 与清单 `shard.fields` **逐列逐一比对**（不能只在 parts 之间互相比第一个 part），不一致时抛出明确错误（防御清单与文件错配）。
- 完整性校验边界（勘误，2026-12-28 更新）：
  - `joinShardRows()` 只校验「各逻辑分片行数互等 + 同行 `sid` 一致」，**不核对 `recordCount`**；
  - `recordCount` 由 `loadEntriesFromPath` 在拼接后显式核对（`joined.entries.length !== manifest.recordCount` 即报错，该防线已落地）；
  - `parseShardText` 自 2026-12-28 起**不再静默跳过坏行**（非数组或列数与表头不符直接抛错，并带分片名与行号），否则「坏行被跳 + 行数恰好凑等」会掩盖数据损坏。因此若某 part 缺失或损坏，要么下载抛错、要么行数/`sid`/`recordCount` 校验报错。
- 日志：下载文件数改为 `picked.reduce((n, s) => n + shardFiles(s).length, 0)`，并在汇总里标明逻辑片数；如 `summary(2 片)`。
- 错误提示（可选增强）：当 `parseShardManifest` 因 `formatVersion` 过高返回 null 时，错误信息明确写「清单 formatVersion=2，当前插件版本过旧，请更新插件」，降低旧版用户困惑。

### 6.3 测试（vitest，遵循仓库测试规范）

- `shard-manifest`：解析 v2 含 `parts` 的夹具；拒绝 `file` 与 `parts` 同时存在、`parts` 为空数组、v1 清单带 `parts`、`formatVersion: 3`；v1 夹具解析结果与改造前完全一致（回归）。
- `shard-fetch`：用 mock `fetchText` 提供 2 个 part 的文本 → `loadEntriesFromPath` 产出的 `ShardData.rows` 与单文件版本逐行相等；part 表头不一致时报错；缺一个 part（fetch 抛错）时错误可读。
- `selectShards`：按字段选到 `summary` 时返回的是带 `parts` 的逻辑分片；手动点名 `summary` 同样选中整个逻辑分片（所有 part）。
- `joinShardRows`：拆分分片拼接后的行数与 `base` 一致 → 合并成功；`loadEntriesFromPath` 层面对缺 part 场景断言两条路径：part 下载 404/网络失败 → `分片读取失败`；少拼一个 part 导致各片行数不等 → `分片拼接失败`（若行数恰好凑等但内容错位，由同行 `sid` 预检或 `recordCount` 核对兜底）。
- 全量门禁：`npm run gate` 全绿。

**端到端**：数据仓库切到 v2 后，在测试工作簿里真实同步一次，确认 `summary` 列填充正确、日志显示多文件下载、耗时无明显退化。

## 七、兼容与迁移（发布顺序）

**关键约束**：旧插件读 v2 清单会报「分片清单格式非法」，无法向下兼容。因此必须**先发插件、后切数据**：

| 阶段 | 动作 | 影响 |
|---|---|---|
| 1 | 插件发版：支持 v2（v1 行为不变） | 旧数据仓库仍为 v1，所有用户无感；新插件对 v1 完全兼容 |
| 2 | 生产端上线：`step09` 支持拆分，默认阈值 45 MiB | 需在阶段 1 发版并留出用户更新窗口后执行 |
| 3 | 下次周更自动产出：`manga`/`game` 的 `summary` 拆为 2 片、清单升 v2；其余类型仍 v1 | 数据仓库、README 更新 |
| 4 | 旧插件用户 | 仅 `manga`/`game` 同步报错并提示更新插件；`anime`/`music`/`real` 不受影响 |

**回滚**

- 生产端：把阈值调到极大（或回退 step09 改动）重跑 step09 即可恢复单文件 + v1 清单（step09 是幂等的全量重建，不依赖增量状态）。
- 数据仓库：`git revert` 周更提交即可。

## 八、风险与取舍

| 风险 | 缓解 |
|---|---|
| 旧插件读 v2 报错 | 先发插件；只对超阈值分片/类型升 v2；错误信息提示升级；旧版仍可用其余 3 个类型 |
| 拆片后总压缩体积略增（每片重置压缩字典、gzip 头开销） | 量级约几百 KB；换来了每片远低于告警线 |
| 行切分导致各 part 压缩体积不均 | 按未压缩字节均衡 + 写完校验压缩体积，超阈值自动 `n += 1` 重试 |
| 新增读取清单的代码漏改 | 已枚举生产端全部清单读取点（`discover.rs`、`badges.rs`、`push_repository.rs`、`create_release.rs`）并配测试 |
| 拆分后旧单文件残留在仓库 | `push_repository` 暂存已跟踪文件的删除（见 5.2） |
| 插件端多一次请求 | 仅当选中 `summary` 时多 1 个请求（2 片）；总字节数不变 |
| `sha256` 目前插件未校验 | 保持现状（v1 也未校验）；v2 继续为每个 part 写入 `bytes`/`sha256`，为将来加校验留数据。当前行序对齐已由 `recordCount` + 同行 `sid` + 坏行抛错三重保证；若后续补 `bytes` 校验，注意 `bytes` 是 **gzip 压缩后**字节数，须在 `arrayBuffer()` 阶段比对而非解压文本长度 |

**备选方案与否决理由**

| 方案 | 否决理由 |
|---|---|
| 拆成多个独立 shard（如 `summary_a`/`summary_b`） | 违反 `joinShardRows` 的「行数相等」与「字段唯一」约束；改字段名会破坏 Excel 列映射 |
| 换 zstd/brotli 压缩 | 插件按 `.gz`/gzip 读取，需同步改插件且收益有限（gzip -9 已用） |
| 截断/精简 summary 内容 | 破坏数据保真 |
| Git LFS | 插件按 raw URL 直接 GET，拿到的是 LFS 指针而非内容；且要求用户装 git-lfs |
| 不处理，等逼近 100 MB 再说 | 越线后周更会被 GitHub 直接拒收，且届时仍要改插件，仓促上线风险更大 |

## 九、实施步骤（建议拆分）

1. **插件侧**（先做，可独立验证）：`shard-manifest.ts` 类型与解析 → `shard-fetch.ts` 多 part 下载与拼接 → 单测 → 发版。
2. **生产端**：`step09.rs` 拆分与清单 v2 → `discover.rs`/`badges.rs`/`push_repository.rs` 适配 → 单测与真机对拍。
3. **文档**：数据仓库 README 分片契约（6 分片 + 清单 v2 说明、示例文件名）、`数据分片存储方案.md` 补充 v2 引用、插件数据分发说明（如 `README.data-distribution.md` / `github-data-distribution.md`）。
4. **上线**：按第七节顺序；下次周更后核对 GitHub 无 >50 MB 告警、插件同步正常。

## 十、待确认决策

1. **阈值**：45 MiB（拆分后同时消除 50 MB 告警，推荐）还是 90 MiB（只在逼近硬限制时拆，尽量延后旧插件不兼容）？
2. **拆分范围**：仅拆分超过阈值的分片（推荐，最小改动）还是所有类型统一升 v2？
3. **旧插件不兼容窗口**：接受「先发插件、留 1~2 周更新窗口」，还是希望额外做兼容（例如旧插件在 `summary` 超限时给出更友好的降级提示，但数据本身无法降级）？
4. **part 命名**：`<label>.<shard>.part01.jsonlines.gz`（推荐，自描述）还是 `<label>.<shard>.1.jsonlines.gz`？
5. **是否顺手在插件侧校验 `bytes`/`sha256`**（当前 v1 未校验，可单独排期，不作为本方案前置条件）。勘误补充：`recordCount` 核对与 `sid` 同行对齐已由 `shard-fetch.ts`/`shard-manifest.ts` 落地（2026-12-28），v2 完整性风险已大幅降低；若要加 `bytes` 校验，需把 `fetchText` 拆出返回原始 `ArrayBuffer` 的通道以核对压缩字节数（文本 `.length` 是 UTF-16 码元数，不等于 `bytes`）。
