# BGM 插件设计语言评审报告（2026-12-29）

> **评审方法**：使用 `frontend-ai-review`（UI 质量轴：Design Tokens、内容优先、层级清晰；CSS 审查：复用 token、低特异性、`!important` 谨慎、`prefers-reduced-motion`、对比度与焦点可见；Severity 分级）与 `coding-discipline`（最小改动、简洁优先、目标驱动验证）技能执行，辅以仓库自带 `ux-audit.py` 与自写度量脚本（口径见附录 A）。
> **评审对象**：`Excel加载项/BGM/My-Bangumi-Database-for-WPS` 的 UI 设计语言层——`css/` 全部 17 个样式表（11,786 行）、`ui/` 9 个页面、`ts/ui` 与 `ts/panel` 中产出样式/颜色的模块、`locales/` 三语语言包、`文档/图标规范.md`、`文档/待办-UX评审与整改.md`、`ux-audit.py`。
> **评审基线**：本地 `main` 提交 `c6ce741`（工作区干净，未 push）。
> **评审结论**：🔄 **Request Changes** —— 色彩层存在「双源覆盖」导致浅色主题对比度实测失守；排版/圆角/间距/阴影/动效 token 覆盖率偏低，新页面（数据中心、插件市场）回退到字面值；焦点可见性与 emoji 呈现规范存在回归。
> **Findings 统计**：0 Critical · 12 必改 · 7 Optional · 4 Nit / 记录（共 23 项，编号 D1–D23）。

---

## 一、评审范围与度量基线

### 1.1 设计语言资产清单

| 资产         | 位置                                               | 现状                                                                                                                                                                                                                                                |
| ------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Token 定义   | `css/tokens.css`（301 行）                         | 深色 `:root` + 浅色 `[data-theme="light"]` 两套：背景 6 档、文字 4 档、语义色 13 个、文字语义色 4 个、间距 `--sp-1..8`、圆角 `--r-sm/md/lg/pill`、字号 7 档（流体 clamp）、阴影 2 档、动效 `--dur/--ease`、叠加填充 7 档、细边框 5 档、徽标 12 色相 |
| 主题层       | `css/panel-theme.css`（1,787 行）                  | 全局 `:focus-visible` 规则（:47）、`prefers-reduced-motion` 全局降级（:1422）、文件末尾另有一块浅色语义色覆盖（:1681-1688）                                                                                                                         |
| 组件样式     | `css/styles.css`（4,392 行）+ 13 个页面/组件样式表 | 第二套 Catppuccin 调色板（`styles.css:2117-2167`，含 `--radius-md`、`--base/--surface*` 等历史别名）                                                                                                                                                |
| 页面         | `ui/` 9 页                                         | 均已统一 `tokens.css → styles.css → panel-theme.css → detachable-panel.css → 页面 CSS` 加载顺序，均有 `<h1 class="brand-title">`                                                                                                                    |
| 图标 / emoji | `ts/ribbon.ts` `ICON_PATHS`、`文档/图标规范.md`    | Ribbon 图标为内联 SVG；页面内 emoji 使用规范见 `图标规范.md` §4.1（VS16 清单）                                                                                                                                                                      |
| 审计工具     | `ux-audit.py`                                      | 5 项检查：大括号平衡 / 未定义 token / 硬编码色 / 对比度矩阵 / 内联 style 硬编码色                                                                                                                                                                   |

### 1.2 度量口径与基线数值

以下统计**不含 `css/tokens.css`**，统计前先剥离 `/* … */` 注释，按声明计数（附录 A 脚本）：

| 维度            | 声明总数 | 使用 token | 字面值 / 分布                                                                                                                                                                                                                                                                  |
| --------------- | -------: | ---------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `border-radius` |      265 |      约 97 | 字面值约 168：`8px`×35、`4px`×24、`10px`×21、`6px`×19、`50%`×17、`3px`×15、`12px`×14、`999px`×5、`2px`×2、`14px`×1、非对称 4 处                                                                                                                                                |
| `font-size`     |      406 |     约 116 | 字面值约 290：`12px`×97、`11px`×56、`13px`×42、`14px`×26、`11.5px`×21、`15px`×10、`18px`×8、`16px`×8、`22px`×5、`20px`×4、`12.5px`×2、`17px`×2、`24px`×2、`10px`×1、`32px`×1、`28px`×1、`26px`×1                                                                               |
| 间距            |        — |          — | 非 4/8 网格声明 432 处：`10px`×139、`6px`×113、`2px`×41、`14px`×36、`3px`×22、`7px`×19、`1px`×18、`15px`×11、`5px`×10、`18px`×9、`9px`×7、`11px`×3                                                                                                                             |
| `box-shadow`    |       60 |         12 | 48 处为字面阴影（含硬编码 `rgba(0,0,0,…)` 与 `rgba(74,158,255,…)`）                                                                                                                                                                                                            |
| `z-index`       |       41 |          0 | 19 种取值：`1`×10、`2`×3、`5`、`10`×5、`40`、`50`、`100`、`800`、`900`×2、`950`、`1000`×8、`1100`、`1200`、`1250`、`9999`×2、`10000`、`10001`、`10002`、`99999`                                                                                                                |
| `transition`    |       69 |         22 | 47 处字面时长/缓动；`transition: all` 15 处                                                                                                                                                                                                                                    |
| `var()` 回退值  |       78 |          — | 含旧令牌名 `--radius-md`/`--radius-pill`、错误回退值 `var(--sp-2, 6px)`（token 实为 8px）等                                                                                                                                                                                    |
| `!important`    |       20 |          — | 集中在 `styles.css` 旧规则                                                                                                                                                                                                                                                     |
| 内联 `style`    |        — |          — | HTML：`sync-panel.html` 55、`enrich.html` 38、`conditional-format.html` 8、`settings.html` 6、`clean.html` 4、`highlight.html` 2；TS：`enrich-page.ts` 15、`sync-stats-chart.ts` 12、`progress.ts` 8、`data-center-charts.ts` 3、`dialog.ts` 3、`github-config-dialog.ts` 2 等 |

`ux-audit.py` 当前输出：大括号不平衡 **无**；未定义 token **无**；硬编码色 **4**（`css/donate.css:126` 二维码静区 `#ffffff`、`css/styles.css:836/841/846` 调试终端 `#1a1a1a/#111/#0f0`，均为豁免项）；对比度矩阵 **380 组，不达标 0 项**；内联 style 硬编码色 **2**（均在 `文档/WPS 开发文档_files/` 第三方文件）。

---

## 二、Findings（按设计语言维度分组）

### 维度 A：色彩与主题

#### D1（必改）浅色语义色被 `panel-theme.css` 二次覆盖，`--teal`/`--amber`/`--danger` 实测对比度失守

- **位置**：`css/panel-theme.css:1681-1688`（`[data-theme='light']` 块）；对照 `css/tokens.css:198-272`。
- **证据**：`tokens.css` 的浅色块已按最深底色 `#e2e5ea` 验算并给出 `--teal:#0b5f59`、`--amber:#8a4b00`、`--danger:#b3261e`、`--info:#1a5fb4`、`--warning:#8a4b00`（注释注明全部 ≥ 4.5:1）。`panel-theme.css` 在加载顺序上位于其后、选择器特异性相同（`[data-theme='light']` 与 `[data-theme="light"]` 均为 0,1,0），因此后者的覆盖生效，实际浅色值为：
  - `--teal: #0d9488` —— 白底 **3.74:1**、`--bg-app #f5f6f8` **3.46:1**、`--bg-surface #eef0f3` **3.28:1**、`--bg-surface-2 #e2e5ea` **2.97:1**、`--bg-mantle #eceef1` **3.22:1**（全部 < 4.5，当文字用失守；使用点如 `css/enrich.css:341,378,679,841`）；
  - `--amber: #b45309` —— `--bg-surface-2` **3.98:1**（`--bg-app` 4.64:1，临界）；
  - `--danger: #c62828` —— `--bg-surface-2` **4.45:1**（临界不达标）；
  - `--info: #1565c0` —— `--bg-surface-2` **4.55:1**（贴线）。
- **根因**：该块注释称「否则会被 `styles.css :root` 中同名 Catppuccin 变量覆盖」，但当前 `styles.css` 已不再定义 `--success/--warning/--danger/--info/--teal/--amber`（见 `css/styles.css:2117-2167`，仅保留 `--crust/--mantle/--base/--surface*/--overlay0/--peach/--lavender/--radius-md` 与别名），该覆盖块已成为**与 `tokens.css` 冲突的第二份真源**，违反「`tokens.css` 唯一色彩来源」约定。
- **修复**：删除 `panel-theme.css` 末尾的浅色语义色覆盖块，改由 `tokens.css` 浅色块单源提供；同时把 `ux-audit.py` 的解析范围纳入 `panel-theme.css`（见 D22），防止再次出现「后加载文件悄悄覆盖 token」。

#### D2（必改）TS 硬编码状态色 17 处，浅色主题下 `#4CAF50` 白底仅 2.78:1

- **位置**：`ts/ui/handlers/token.ts:70,93,109,132,146,181,186,536-547,561-572,608-619`（`#4CAF50`/`#ffc107`/`#ff9800`/`#f44336`）；`ts/ui/github-config-dialog.ts:33`（`statusColor` 拼入内联 `style="color:…"`）。
- **证据**：`#4CAF50`（绿）在白底对比度约 2.78:1、`#ffc107` 约 1.6:1、`#f44336` 约 3.68:1，均不随 `data-theme` 变化；同时违反「填充色与文字色分开」约定（这些值被当 `color` 用）。三处 `switch (remaining.status)` 重复同一套颜色映射（`:536-547`、`:561-572`、`:608-619`），是典型的可收敛重复。
- **测试耦合**：`tests/token.test.ts:340,427,440,492,513,944-947` 断言 `rgb(244, 67, 54)`/`rgb(255, 152, 0)`/`rgb(76, 175, 80)`/`rgb(255, 193, 7)`；`tests/github-config-dialog.test.ts:55,97` 断言 `color:#4CAF50`/`color:#f44336`。jsdom 对 `el.style.color = 'var(--text-success)'` 原样保留字符串，故改 token 后需同步改断言。
- **修复**：在 `token.ts` 收敛为单一映射表（`success → var(--text-success)`、`warning → var(--text-warn)`、`danger → var(--accent-amber)`、`expired → var(--text-danger)`）并抽出取色函数替换三处 switch；`github-config-dialog.ts` 改为 `success ? 'var(--text-success)' : 'var(--text-danger)'`；同步两处测试断言。

#### D3（必改）弹窗遮罩 5 处硬编码 `rgba(0,0,0,…)`，未用 `--bg-overlay`

- **位置**：`css/styles.css:8`（`0.7`）、`:968`（`0.8`）、`:1023`（`0.8`）、`:1164`（`0.75`）、`:1378`（`0.7`）。
- **证据**：`tokens.css:20` 已定义 `--bg-overlay`（深色 `rgba(0,0,0,0.72)`、浅色 `rgba(20,22,26,0.5)`），且 `conditional-format.css:765`、`panel-theme.css:1150`、`update-dialog.css:20` 三处已在用；这 5 处旧弹窗遮罩在浅色主题下仍是 0.7–0.8 的重黑遮罩，与其余弹窗不一致。
- **修复**：5 处统一改为 `background: var(--bg-overlay)`。

#### D4（必改）蓝色透明字面量 `rgba(74,158,255,α)` 27 处（`styles.css` 22、`enrich.css` 5）

- **位置**：`css/enrich.css:116,126,127,1003,1059`；`css/styles.css:133,149,636,885,1610,1877,1924,1925,1958,2091,2093,2842,3133,3134,3157,3598,3599,3684,3685,3959,3961`。
- **证据**：`rgba(74,158,255,α)` 是深色 `--accent-blue` 的 RGB 展开，浅色主题下 `--accent-blue` 已压深为 `#1a63bc`，这些描边/底色/焦点环仍按深色蓝渲染。仓库已有 `color-mix(in srgb, var(--accent-blue) N%, transparent)` 先例（`styles.css:1683` 注释、`conditional-format.css:1037,1041`、`diff.css`、`enrich.css:403` 等），且 `ux-audit.py` 的正则只查 `#hex`，对 `rgba()` 字面量漏检。
- **修复**：27 处统一改为 `color-mix(in srgb, var(--accent-blue) N%, transparent)`（α→百分比一一对应）；其中 5 处焦点环并入 D7 处理。

#### D5（必改）语义色半透明底字面量 26 处（`clean.css` 9、`styles.css` 15、`enrich.css` 4、`detachable-panel.css` 1）

- **位置**：`css/clean.css:152,153,158,159,164,165,417,421,422`；`css/styles.css:363,374,734,759,1878,1879,2618,2623,2628,2633,2657,2661,2986`；`css/enrich.css:376,377,390,391`；`css/detachable-panel.css:312`。
- **证据**：`rgba(166,227,161,α)`=`--success`、`rgba(249,226,175,α)`=`--warning`、`rgba(243,139,168,α)`=`--danger`、`rgba(137,180,250,α)`=`--info`、`rgba(180,190,254,α)`=`--lavender`、`rgba(56,189,248,α)`=`--chip-sky`、`rgba(167,139,250,α)`=`--purple`、`rgba(255,107,107,α)`=`--red`、`rgba(250,179,135,α)`=`--peach`、`rgba(255,217,61,α)`=`--yellow` 的深色 RGB 展开；浅色主题下这些半透明底仍是深色亮色相，与 `tokens.css` 浅色语义色脱节。另 `rgba(255,193,7,α)`（`styles.css:764,772,1878`）无对应 token（`--grad-warn` 渐变色），本批不转换。
- **修复**：26 处改为 `color-mix(in srgb, var(--对应 token) N%, transparent)`。

#### D6（Nit，豁免记录）`ux-audit.py` 报出的 4 处硬编码色

- `css/donate.css:126` `#ffffff` 为二维码静区（QR 规范要求纯白），`css/styles.css:836/841/846` 为调试终端刻意固定配色（`ts/entry/debug-panel.ts` 已注释说明不随主题）。二者属**合理豁免**，已在审计输出中保留可见，不再处理；建议在 `ux-audit.py` 头部注释列出豁免清单，避免误改。

#### D7（必改）`meta theme-color` 9 页两套值，且均不等于页面实际底色

- **位置**：`ui/settings.html:7`、`ui/sync-panel.html:7` 为 `#11111b`；`ui/clean.html:7`、`ui/conditional-format.html:7`、`ui/data-center.html:7`、`ui/donate.html:7`、`ui/enrich.html:7`、`ui/highlight.html:7`、`ui/plugin-market.html:7` 为 `#1e1e2e`。
- **证据**：页面主体 `background: var(--bg-app)`（`css/panel-theme.css:39`），深色默认值为 `#000000`，浅色为 `#f5f6f8`；`#11111b` 是 `--crust`、`#1e1e2e` 是第二套 Catppuccin 的 `--base`，两者都不在 `tokens.css` 的深色背景档里。
- **修复**：9 页统一为 `#000000`（与 `--bg-app` 深色值一致），并在报告记录「无法随 `data-theme` 动态切换，移动端浏览器 chrome 取深色默认」的局限。

---

### 维度 B：排版

#### D8（必改）`css/data-center.css:166` 出现 `font-size: 10px`，低于 `--fs-sm` 下限（11.5px）

- **位置**：`css/data-center.css:166`（`.dc-bar-label`）。
- **证据**：`tokens.css:154` 定义 `--fs-sm: clamp(11.5px, 0.2vw + 11px, 12.5px)`；10px 在 WPS 窄任务窗格里已难以辨认，且与 `待办-UX评审与整改.md` 中 U-03「最小字号不低于 11.5px」的既有结论冲突，属回归。
- **修复**：改为 `font-size: var(--fs-sm)`。

#### D9（Optional）新页面（`data-center.css`、`plugin-market.css`）字号/圆角/间距/等宽字体大面积回退字面值

- **位置**：`css/data-center.css`：`border-radius` 10px×1、6px×2、4px×1（另有 `50%`×1、`4px 4px 0 0`×1），`font-size` 12px×12、11px×5、14px×2、18px×1、10px×1，`padding` `6px 8px`×2、`12px 14px` 等；`css/plugin-market.css:228` `font-family: ui-monospace, 'Cascadia Code', Consolas, monospace`（未用 `--font-mono`），`border-radius` 999px×3、8px×2、4px×2、10px×1，`font-size` 12px×8、11px×7、13px×1、14px×1。
- **评估**：两页颜色层 100% 走 token、0 `!important`、0 字面色，属新页面的正面样本；但几何与排版层没有复用 `--r-*`/`--sp-*`/`--fs-*`/`--font-mono`。其中 `10px→--r-md`、`6px→--r-sm`、`999px→--r-pill` 与 token 数值完全相等，可**零视觉变化**替换；`4px/8px/12px` 圆角在 token 中没有对应档（`--r-sm` 是 6px，`--r-md` 是 10px），强行替换会改变视觉，本批不处理。
- **修复（本批）**：仅替换数值完全相等的 7 处圆角（data-center 10px×1、6px×2；plugin-market 999px×3、10px×1）与 `--font-mono`；其余记录为后续「补 4px/8px 圆角档位后再收敛」的待办。

#### D10（Nit，记录）`sync-panel.html` 页面标题无 emoji，其余 8 页均有

- **位置**：`ui/sync-panel.html` `<h1 class="brand-title">我的 Bangumi 数据库</h1>`；其余 8 页 h1 均带 emoji（三语语言包 `*.app.title` 亦一致：`syncPanel.app.title` 三语均无 emoji，属既有约定而非遗漏）。
- **评估**：`sync-panel` 为主面板、顶栏空间紧张，且三语语言包一致，判定为**可接受偏差**，不改，避免牵动 2076 key 的语言包与快照测试。

---

### 维度 C：间距与布局

#### D11（Optional）非 4/8 网格间距声明 432 处

- **证据**：`10px`×139、`6px`×113、`2px`×41、`14px`×36、`3px`×22、`7px`×19、`1px`×18、`15px`×11、`5px`×10、`18px`×9、`9px`×7、`11px`×3。
- **评估**：`tokens.css` 的 `--sp-1..8` 是 4/8 基线（4/8/12/16/20/24/32），但历史样式表大量使用 6/10/14px 作为「半档」。其中 `6px`/`10px`/`14px` 分别等价于 `--r-sm`/`--r-md`/`--r-lg` 的数值或 `--gap`/`--pad-card` 的 clamp 中值，逐一改 token 会引入响应式变化，需要真机逐页回归（对应 `待办-UX评审与整改.md` U-06「间距 71 处待真机」）。
- **处理**：**本批不改**，仅补充 token 侧建议（见 §六 遗留项）；新代码继续要求用 `--sp-*`/`--gap`/`--pad-card`。

---

### 维度 D：圆角与形状

#### D12（Optional）旧令牌名 `--radius-md` / `--radius-pill` 与 `--r-*` 并存，回退值互相矛盾

- **位置**：`css/styles.css:2145`（`--radius-md: 8px`）、`:658`（`var(--radius-md, 8px)`）、`:3358`（`--radius-pill: 100em`）、`:3396,3406`（`var(--radius-pill)`）；`css/conditional-format.css:846,1051`（`var(--radius-md, 6px)`）。
- **证据**：`--radius-md` 实值 8px 既不是 `--r-sm`（6px）也不是 `--r-md`（10px）；`conditional-format.css` 的回退值 6px 与实值 8px 矛盾（回退永不生效但误导阅读）。`--radius-pill: 100em` 与 `--r-pill: 999px` 效果等价。
- **修复（本批）**：`--radius-pill` 两处用法改 `var(--r-pill)` 并删除局部定义（视觉等价）；`--radius-md` 保留（避免 8px→6/10px 的视觉变化），仅删除死回退值并记录为后续统一圆角刻度的待办。

#### D13（Optional）字面 `border-radius` 约 168 处

- 分布见 §1.2。本批只处理 D9 中两页的等值替换；`styles.css`/`conditional-format.css`/`enrich.css` 的存量字面圆角不动（改动面过大、需逐页视觉回归）。

---

### 维度 E：阴影与层级

#### D14（Optional）`box-shadow` 仅 12/60 使用 `--shadow-card`/`--shadow-pop`

- **证据**：60 处 `box-shadow` 中 48 处为字面值，`clean.css`/`conditional-format.css`/`data-center.css`/`detachable-panel.css`/`diff.css`/`enrich.css`/`highlight.css`/`option-picker.css`/`plugin-market.css`/`table-resize.css` 均为 0 处使用阴影 token；`待办-UX评审与整改.md` U-08「阴影分档」已登记但未实施。
- **处理**：本批不新增阴影 token（需要真机目视确认层次，且 `--shadow-card/pop` 只有两档，无法覆盖 `0 0 0 3px` 焦点环、`inset` 描边、`0 -4px 20px` 顶栏阴影等语义不同的用法）；仅记录，后续按「阴影语义分档（focus-ring / 浮层 / 卡片 / 内嵌）」统一。

#### D15（Optional）`z-index` 19 种取值，无层级刻度 token

- **证据**：见 §1.2。`9999/10000/10001/10002/99999` 等「逃逸值」出现在旧弹窗/调试台，`1/2/5/10` 等低值散落在组件内。
- **处理**：本批不引入 `--z-*` token（需全仓梳理层叠关系并在真机验证弹窗/右键菜单/Toast/拖拽浮层的相对顺序），记录为后续设计系统项。

---

### 维度 F：动效

#### D16（Optional）`transition` 仅 22/69 使用 `--dur`/`--ease`，`transition: all` 15 处

- **证据**：字面时长 `0.2s`×21、`0.3s`×14、`0.15s`×9、`120ms`×6、`0.6s`×3、`0.25s`×2、`140ms`×2、`0.8s`×2、`0.12s`×2；字面缓动 `ease`×44。全局 `prefers-reduced-motion` 已覆盖（`panel-theme.css:1422-1428` 将所有 `animation`/`transition`/`scroll-behavior` 置空，另有 `styles.css:3546`、`table-resize.css:94` 局部兜底），**无「动效无法关闭」的阻断问题**；但 `transition: all` 会在属性意外变化时产生非预期动画，且时长/缓动不统一。
- **处理**：本批不改（逐条替换为 `var(--dur) var(--ease)` 会把 0.3s 快动画拖慢到 0.18s 或反之，属主观视觉调参，需真机评估）；新代码要求只用 `var(--dur)`/`var(--ease)`，禁止 `transition: all`。

---

### 维度 G：图标与 emoji

#### D17（必改）18 个语言包 key + 8 处 TS 兜底串 + 1 处测试断言缺 VS16

- **位置**：
  - `locales/zh-CN/locale.js`、`locales/zh-TW/locale.js`、`locales/en/locale.js` 各 6 处：`conditionalFormat.batch.group`（🏷）、`conditionalFormat.menu.assignGroup`（🏷）、`conditionalFormat.ruleBatch.delete`（🗑）、`conditionalFormat.menu.hide`（👁）、`conditionalFormat.menu.unhide`（👁）、`handlers.token.networkStatus`（⚠）；
  - TS 兜底：`ts/panel/conditional-format-page.ts:694,3130,3274,5836,5837,5909`、`ts/panel/conditional-format-table.ts:458`、`ts/ui/handlers/token.ts:112`；
  - 测试：`tests/token.test.ts:408` 断言 `'⚠ 网络无法连接'`。
- **证据**：`文档/图标规范.md` §4.1 明确列出 U+1F3F7 / U+1F5D1 / U+1F441 / U+26A0 等 16 个码点**必须带 U+FE0F**（VS16），否则在部分字体/Windows 渲染下退化为单色文本符号，与同界面其他 emoji 混排时大小/基线不一致。
- **修复**：三语语言包补 `\uFE0F`，TS 兜底串与测试断言同步；改语言包后按约定 bump `updatedAt` 并执行 `npm run i18n:index`（`locales/*/locale.js` 禁止 prettier 格式化）。注释中的裸 emoji（如 `conditional-format-page.ts:256,813,1023,3079`、`ui/conditional-format.html:250`）不影响渲染，不改。

---

### 维度 H：组件与文案一致性

#### D18（必改）数据中心搜索空态回退为「只有结论、没有下一步」

- **位置**：`ts/panel/data-center-page.ts:295`（`tOr('dc.search.noResult', '没有找到匹配结果')`）；三语 key `dc.search.noResult`（`locales/*/locale.js` 各 1 处）。
- **证据**：`待办-UX评审与整改.md` U-04 已确定「空态 = 原因 + 下一步」原则，`plugin-market.html` 的两处空态已按此撰写；数据中心搜索空态只有「没有找到匹配结果」，未告知用户「可换关键词或清空筛选」。
- **修复**：三语改为「没有找到匹配结果；试试更短的关键词，或清空筛选条件」，并 bump `updatedAt` + `npm run i18n:index`。

#### D19（Nit，记录）标题层级 h1→h3 跳级；动词与 JSON 术语待统一

- **标题层级**：9 页均有唯一 `h1`（`brand-title`），但 `sync-panel`/`settings`/`enrich`/`clean`/`conditional-format`/`highlight` 的模块标题使用 `.section > h3`（无 `h2`），`data-center`/`plugin-market` 使用 `h2`（正确）。改标签会牵动 `tests/module-state.test.ts`（8 处）、`tests/detachable-panel-dom.test.ts`、`tests/i18n.test.ts`（283-352）以及 `styles.css` 的 `.section h3`、`.section h3::before`、`.is-module-collapsed > *:not(h3)` 选择器，风险大于收益；记录为已知偏差（`h1` 主标题存在，屏幕阅读器仍可导航），后续若重构模块头再统一为 `h2`。
- **动词与术语**：zh-CN 语言包中「删除 58 / 移除 11 / 清除 25 / 清空 25」并存（U-09），条件格式页「手写 / 编辑 JSON」术语不统一（U-10，如 `conditionalFormat.rules.hint`、`rules.pasteMenuTitle`、`textImport.title`、`paste.text`）。属文案层批量整理，需三语对照与真机截图核对，本批不动，继续留在 `待办-UX评审与整改.md`。

---

### 维度 I：无障碍与焦点

#### D20（必改）3 处 `:focus-visible`/`:focus` 清掉 outline 且无等强度替代指示

- **位置**：
  - `css/donate.css:171-177` `.donate-link:hover, .donate-link:focus-visible { … outline: none; }`：焦点态只剩底色/描边变色，且 `transform: translateY(-1px)` 在 `prefers-reduced-motion` 下被全局关掉；
  - `css/update-dialog.css:70-75` `.update-modal__close:hover, :focus-visible { background: var(--bg-surface-2); color: var(--text-1); outline: none; }`：仅背景色变化；
  - `css/enrich.css:217-220` `.mapping-row select:focus { outline: none; border-color: var(--accent-blue); }`：仅 1px 描边变色。
- **对照**：`panel-theme.css:47-51` 已定义全局 `:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: var(--r-sm) }`；`context-menu.css:54-61`（inset 描边）、`styles.css:3381-3388`（容器 outline）、`panel-theme.css:700-708`（`--focus-ring`）均有替代指示。
- **修复**：三处删除 `outline: none`（或改 `:focus-visible` 并保留全局 outline），让全局焦点环生效。

#### D21（必改）4 处有效焦点环硬编码蓝色 `rgba(74,158,255,0.2/0.25)`，未用 `--focus-ring`

- **位置**：`css/styles.css:636`（`.input:focus`，被 `panel-theme.css:702-708` 覆盖）、`:1610`（`.bgm-input-field:focus`）、`:2842`（`.time-filter-select:focus`）、`css/enrich.css:116`（`.file-path-display:focus`）、`:1003`（`.enrich-section .input:focus`，特异性 0,3,0 高于 `panel-theme.css` 的 `.input:focus`，实际生效）。
- **证据**：`panel-theme.css:702-708` 的设计是 `border-color: var(--primary); box-shadow: 0 0 0 3px var(--focus-ring)`，深浅主题自动切换；上述 4 处仍用深色蓝光环，浅色主题下与全局焦点环风格不一致，且属于 D4 同源字面量。
- **修复**：统一改为 `border-color: var(--primary); box-shadow: 0 0 0 3px var(--focus-ring)`（`time-filter-select` 保留既有 `!important` 结构）；`styles.css:636` 因已被覆盖，一并收敛。

---

### 维度 J：工具与文档

#### D22（必改）`ux-audit.py` 对比度矩阵漏解析 `panel-theme.css` 且只识别双引号选择器

- **位置**：`ux-audit.py:69-86`（`parse()` 与 `for f in ("css/tokens.css", "css/styles.css")`）。
- **证据**：① 只解析 `tokens.css` + `styles.css`，未纳入加载顺序在其后的 `panel-theme.css`，因此 D1 的覆盖导致 `--teal` 等实测失守时脚本仍报「380 组，不达标 0 项」（假绿）；② `key = ... ('light' if 'data-theme="light"' in sel ...)` 只匹配双引号，`panel-theme.css` 使用单引号 `[data-theme='light']`，即使加入文件列表也解析不到。
- **修复**：按真实加载顺序解析 `tokens.css → styles.css → panel-theme.css`，选择器匹配同时接受单/双引号与 `:root`；并加一条回归：若任何非 `tokens.css` 文件重新定义 `--success/--warning/--danger/--info/--teal/--amber/--text-*`，脚本单独打印告警。

#### D23（Nit，文档）`待办-UX评审与整改.md` §5.1「全仓回退值 0」与实际 78 处不符

- **证据**：见 §1.2「`var()` 回退值 78」。文档中的陈述为历史快照。
- **修复**：本批只清理「死回退值」（token 均已定义，回退永不生效）并同步更新该文档的当前事实段（加 2026-12-29 补记），不改历史结论段。

---

## 三、Validation review（验证方式）

| 项                          | 验证手段                                                                                               | 结果判定                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 色彩单源（D1）              | `python ux-audit.py`（纳入 `panel-theme.css` 后）+ 浅色 5 档底色对比度矩阵                             | 对比度矩阵 0 项不达标；`grep` 确认语义色仅 `tokens.css` 定义                |
| TS 状态色（D2）             | `npm run build:ts` + `vitest run tests/token.test.ts tests/github-config-dialog.test.ts` + 全量 `gate` | 断言改为 `var(--text-*)` 后通过；`grep '#[0-9a-f]\{6\}' ts/` 仅剩豁免项     |
| 遮罩/蓝/语义字面量（D3–D5） | 全仓 `grep rgba(74,158,255`、`rgba(0,0,0,0.7…)` 计数归零；`ux-audit.py` 无新增硬编码色                 | 计数归零，CSS 大括号平衡                                                    |
| 焦点（D20–D21）             | `grep -n 'outline: none'` 逐条复核上下文；`npm run check:shard-layout` / `audit:layout`（如环境可用）  | 剩余 `outline: none` 均有替代指示（inset 描边 / 容器 outline / focus-ring） |
| emoji（D17）                | 自写码点扫描（16 个必带 VS16 码点）+ `npm run check:i18n` + `check:i18n-index`                         | 三语 0 处缺失；语言包 `updatedAt` 已 bump；索引已重建                       |
| 空态（D18）                 | `check:i18n` + 三语 key 对照 + 目标单测（`data-center` 相关）                                          | 三语同步                                                                    |
| 新页面（D8/D9）             | `check:shard-layout`（如可用）+ 统计脚本复核 `10px` 归零、等值圆角替换数                               | `font-size: 10px` 0 处                                                      |
| 全量门禁                    | `CODEBUDDY_SAFE_DELETE_ENABLED=0 NODE_OPTIONS= npm run gate`（每批提交前）                             | lint + 12 项静态检查 + typecheck:tests + vitest 全绿                        |
| 源码断言反验                | `npm run check:guards-reverse`（若本批触及断言/守卫）                                                  | 通过                                                                        |

---

## 四、System-level summary

1. **色彩层基础扎实，但「单源」被历史补丁破坏**：`tokens.css` 已覆盖背景/文字/语义/填充/边框/徽标/渐变/柱状图等完整族系，深浅双主题均有对比度验算注释，这是本项目设计语言最成熟的部分；问题出在 `panel-theme.css` 末尾一块为「已被删除的 styles.css 变量」兜底的浅色覆盖，形成第二份真源并让 `--teal/--amber/--danger` 浅色值跌破 AA。删除该块即可同时修复对比度与单源约定，属于低风险高收益修复。
2. **几何与排版层 token 化不足**：颜色 token 使用率高（`ux-audit.py` 硬编码色仅 4 处豁免项），但字号 406 处中约 290 处为字面值、圆角 265 处中约 168 处字面、间距 432 处非 4/8 网格、阴影 60 处仅 12 处用 token、动效 69 处仅 22 处用 token、`z-index` 无刻度。这不是「做错了」，而是设计系统只覆盖了色彩层、尚未覆盖几何/排版/层次层；需要先补 token 档位（如 4px/8px 圆角、阴影语义分档、z-index 刻度）再收敛，否则会出现「换成 token 反而改视觉」的倒退。本报告将其登记为后续待办，而不是在本次强行替换。
3. **新页面（data-center、plugin-market）是正面样本但几何层未跟上**：两页颜色 100% token、0 字面色、0 `!important`、空态文案符合 U-04；仅 `10px` 字号回归与等宽字体字面值属明确缺陷，等值圆角可零风险替换。
4. **无障碍：焦点环体系已建立，但有 3 处旧组件绕过它**；全局 `prefers-reduced-motion` 与对比度矩阵是既有强项。`outline: none` 剩余 13 处中 10 处有等强度替代，3 处需修。
5. **工具链有盲区**：`ux-audit.py` 是很好的守卫，但只解析两份样式表且只认双引号，导致 D1 类问题「审计全绿但实测失守」；同时正则只查 `#hex`，对 `rgba()` 字面量漏检。把 `panel-theme.css` 纳入解析并增加「非 tokens.css 定义语义色」告警后，可把 D1 这类回归挡在提交前。
6. **测试对样式的耦合需注意**：`token.test.ts`、`github-config-dialog.test.ts` 断言具体 RGB/hex，`module-state.test.ts` 等断言 `h3` 结构——前者随 D2 同步更新是合理的（颜色契约从 hex 迁到 token 名），后者是标题层级暂不调整的原因。

---

## 五、修复批次计划

| 批次 | 提交主题                                   | 覆盖 Findings   | 主要改动                                                                                                                                                                                                            | 验证                                                       |
| ---- | ------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1    | `fix(theme): 浅色语义色收敛到 tokens 单源` | D1、D22         | 删除 `panel-theme.css` 末尾浅色语义色覆盖块；`ux-audit.py` 纳入 `panel-theme.css`（兼容单双引号）+ 非 tokens 语义色告警                                                                                             | `ux-audit.py` 对比度 0 失守、无新告警；`npm run gate`      |
| 2    | `refactor(ui): TS 状态色改用主题 token`    | D2              | `token.ts` 颜色映射收敛 + 三处 switch 合并；`github-config-dialog.ts` 改 token；同步 `token.test.ts`、`github-config-dialog.test.ts`；`npm run build:ts` 并更新已跟踪 `dist-ts/`                                    | 目标单测 + `npm run gate`                                  |
| 3    | `fix(css): 焦点可见性与字面色 token 化`    | D3–D5、D20、D21 | 5 处遮罩 → `--bg-overlay`；27 处蓝色字面量 → `color-mix(--accent-blue)`；26 处语义色半透明底 → `color-mix(var(--语义色))`；3 处焦点态去 `outline:none`；4 处焦点环 → `--focus-ring`                                 | 计数归零；`ux-audit.py`；`npm run gate`                    |
| 4    | `fix(i18n): emoji 补 VS16 与搜索空态文案`  | D17、D18        | 三语语言包 18 处 + TS 8 处 + 测试 1 处补 VS16；`dc.search.noResult` 三语改为原因+下一步；bump `updatedAt` + `npm run i18n:index`                                                                                    | `check:i18n`、`check:i18n-index`、目标单测、`npm run gate` |
| 5    | `fix(css): 新页面 token 对齐与遗留项清理`  | D7–D9、D12、D23 | `data-center.css:166` → `--fs-sm`；两页等值圆角 → `--r-*`、等宽字体 → `--font-mono`；9 页 `theme-color` 统一 `#000000`；`--radius-pill` → `--r-pill`；清理死 `var()` 回退值；同步 `待办-UX评审与整改.md` 当前事实段 | `npm run gate`；`ux-audit.py`                              |

**明确不在本批处理（记录为后续待办）**：

- 几何/排版层 token 档位扩充与全量收敛（D11、D13、D14、D15、D16）——需先补 4px/8px 圆角档、阴影语义分档、`--z-*` 刻度，并逐页真机回归（延续 `待办-UX评审与整改.md` U-06/U-08/U-14）。
- 标题层级 `h3→h2`（D19）——受测试与 CSS 结构强绑定，单独排期。
- 动词表与 JSON 术语统一（D19）——三语文案批量整理，单独排期。
- `sync-panel` 标题 emoji（D10）——三语一致，判定可接受。

**后续批次完成记录（2026-12-30，本地提交未 push）**：

| 批次 | 提交主题                                                                  | 覆盖 Findings / 待办                                              | 主要改动与验证                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6    | `refactor(css): 补齐圆角/间距/字号 token 刻度并全量收敛`                  | D11、D13、D14、D15；U-07、U-06 部分、U-09 别名项（`--radius-md`） | 补 `--r-2xs/--r-xs/--r-base`、`--sp-1-5/2-5/3-5`；收敛 131 处圆角、245 处字号、678 处间距；`--radius-md` 8px 别名退休；`audit:layout` 对比基线 0 差异                        |
| 7    | `refactor(css): 新增 z-index 层叠刻度与阴影分档并全量收敛`                | D11、D13；U-08                                                    | `--shadow-sm/-md/-card/-float/-pop` 五档 + `--z-*` 18 档；22 处字面阴影、43 处数字 `z-index` 全部 token 化                                                                   |
| 8    | `refactor(css): 动效时长/缓动 token 化并消除 transition: all`             | D16                                                               | 补 `--dur-fast/--dur-slow`；15 处 `transition: all` 展开为显式属性列表，41 处时长、13 处缓动收敛；0.6s/0.8s 进度条动画保留字面值                                             |
| 9    | `refactor(html): 模块标题统一为 h2，消除 h1→h3 标题层级跳级`              | D19（标题层级）                                                   | 6 页 40 个模块 `<h3>`→`<h2>`，弹窗/嵌套 `h3` 保留；同步 CSS、折叠门禁正则与 `verify-guards-reverse.mjs` 新增 `nav-order-heading` 用例；`audit:layout` 0 差异                 |
| 10   | `docs(i18n): 建立动词表、统一删除/清空/清除/移除与规则文本（JSON）术语`   | D19（动词与术语）；U-09、U-10                                     | 《动词表》与「规则文本（JSON）」写入 `locales/术语表.md` §八；三语 27 处 key + 源码兜底同步，`updatedAt`→`2026-12-30T16:42`、`i18n:index` 重建；三语布局复测简体/繁体 0 异常 |
| 11   | `refactor(css): 收敛剩余 68 处半档/整档非网格间距到 --sp-* 刻度`          | D11；U-06                                                         | 5/7/9/11/13/15/18/26/28/30px 全部映射到 `--sp-*`；1/2/3px 亚网格微间距与 52/130/240px 功能留白按豁免保留；`audit:layout` 三语 0 新增命中                                     |
| 12   | `refactor(css): 退休第二套 Catppuccin 底色档，统一到 tokens.css 单一色源` | D1、D7；U-14                                                      | 删除 `styles.css` Mocha/Latte 两块调色板，78 处旧底色/别名引用映射到 `tokens.css`；对比度矩阵 320 组 0 失守（第二套色板退出后 380→320）                                      |
| 13   | `refactor(css): 消除卡片同色冗余边框，冲突表格改只保留横线`               | U-11                                                              | 9 类卡片去冗余边框、`.stat-card:hover` 改底色反馈、`.conflict-table` 去竖线；`.section`/`.detail-item` 功能性边框保留；三语布局 0 差异                                       |

每批均通过 `CODEBUDDY_SAFE_DELETE_ENABLED=0 NODE_OPTIONS= npm run gate`（199 文件 / 5843 用例）；`ux-audit.py` 在唯一色源下对比度 320 组 0 失守、无重复/未定义 token。报告 §五遗留项已全部收口；仅余判定可接受的 D10 标题 emoji，以及待人工的浅色主题逐屏目视（见 `文档/待办-UX评审与整改.md` 验收口径第 6 条）。

---

## 附录 A：度量口径

- CSS 统计：读取 `css/*.css`（排除 `tokens.css`），先剥离 `/* … */` 注释，再用正则按声明计数（`border-radius|font-size|box-shadow|z-index|transition|padding|margin|gap`），`var(...)` 开头的声明不计入字面值。
- 对比度：WCAG 2.1 相对亮度公式，文字色 × 背景色逐对计算；背景档取 `#ffffff / #f5f6f8(--bg-app) / #eef0f3(--bg-surface) / #e2e5ea(--bg-surface-2) / #eceef1(--bg-mantle)`。
- VS16 扫描：对 `locales/`、`ts/`、`ui/` 逐行查找 `图标规范.md` §4.1 的 16 个码点，检查其后的下一码点是否为 `U+FE0F`。
- 硬编码色/未定义 token/大括号平衡：直接复用 `ux-audit.py` 输出。
