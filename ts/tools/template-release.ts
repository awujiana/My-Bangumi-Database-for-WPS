/**
 * @fileoverview 模板文件来源：数据仓库 Latest Release 里的 `*-template.xlsx`
 * @module tools/template-release
 * @description
 *   「帮助与格式」要给用户一个可直接套用的 Excel 模板（42 列精简表、已带表头）。
 *   模板跟着数据仓库**每周三的推送**走，文件名里带日期（
 *   `ani-bangumi-type2-2026-10-27-template.xlsx`），写死在 HTML 里第二周就过期。
 *   所以这里只认「Latest Release」：查接口拿到 tag + 资产名，默认展示最新的那个。
 *
 *   两条硬约束（写死在注释里，避免后人改回直连下载）：
 *   1. **不能在任务窗格里 fetch 下载资产** —— Release 资产会 302 到
 *      `objects.githubusercontent.com`，该域不返回 `Access-Control-Allow-Origin`，
 *      fetch 直接失败（与网络是否通畅无关，见 `tools/update-check.ts` 同款踩坑）。
 *      本模块只产出**链接**，下载交给宿主 WebView 导航 / 用户自己粘到浏览器。
 *   2. **查不到就回落** —— 接口限流（未鉴权 60 次/小时/IP）、断网、仓库改名时，
 *      「查版本号」这种辅助信息不能挡住「给个下载位置」这件正事：回落到
 *      `releases/latest`（GitHub 自己 302 到最新 tag）。
 */

/** 数据仓库拥有者 */
export const TEMPLATE_OWNER = 'awujiana'

/** 数据仓库名（模板与分片数据源同一个仓库，见 `sync/github-config.ts` 默认配置） */
export const TEMPLATE_REPO = 'Bangumi-Archive-Excel'

/** Release 页面基础路径 */
const RELEASES_BASE = `https://github.com/${TEMPLATE_OWNER}/${TEMPLATE_REPO}/releases`

/** 查最新 Release 的接口（返回跨域头，任务窗格可直接 GET） */
const RELEASE_API = `https://api.github.com/repos/${TEMPLATE_OWNER}/${TEMPLATE_REPO}/releases/latest`

/** 模板资产后缀：与主数据文件、差异对比文件区分开 */
const TEMPLATE_SUFFIX = '-template.xlsx'

/** 动画（type2）模板文件名标识：合并仓库 Release 同时挂着 type1/2/3/4/6 五种模板 */
const ANIME_TEMPLATE_MARK = '-type2-'

/** 一个模板的下载信息 */
export interface TemplateReleaseInfo {
  /** Release tag（如 `2026.10.27`）；兜底时为空串 */
  tag: string
  /** 资产文件名；兜底时为空串 */
  assetName: string
  /** 字节数（0 = 未知） */
  size: number
  /** 资产下载直链（兜底时是 Release 页面地址） */
  downloadUrl: string
  /** Release 页面地址 */
  pageUrl: string
  /** 是否查到了真实资产（false = 用的兜底页，UI 要提示「到页面里挑最新的」） */
  resolved: boolean
}

/**
 * 兜底信息：指向 `releases/latest` 页面
 *
 * GitHub 会把 `/releases/latest` 302 到最新 tag 页，所以即使一个字节都查不到，
 * 这个地址也永远是「最新推送」——符合「默认取 Latest」的预期。
 */
export const TEMPLATE_FALLBACK: TemplateReleaseInfo = Object.freeze({
  tag: '',
  assetName: '',
  size: 0,
  downloadUrl: `${RELEASES_BASE}/latest`,
  pageUrl: `${RELEASES_BASE}/latest`,
  resolved: false,
})

/** GitHub Release 接口返回体的最小子集 */
interface ReleaseJson {
  tag_name?: string
  assets?: {
    name?: string
    size?: number
    browser_download_url?: string
  }[]
}

/** 挑中的资产（尚未拼成下载信息） */
interface PickedAsset {
  name: string
  size: number
  downloadUrl: string
}

/** Release 页面地址：有 tag 用 tag 页，没 tag 用 latest（GitHub 自动跳转） */
export function templateReleasePageUrl(tag: string): string {
  return tag === '' ? `${RELEASES_BASE}/latest` : `${RELEASES_BASE}/tag/${encodeURIComponent(tag)}`
}

/**
 * 挑模板资产：优先 `type2`（动画）的 `-template.xlsx`，其次其他 `-template.xlsx`，最后才退到第一个 `.xlsx`
 *
 * 合并仓库 `Bangumi-Archive-Excel` 的 Release 同时挂着 type1/2/3/4/6 五种模板，
 * 按字母序 `type1` 总排在第一 —— 若只认 `-template.xlsx` 会把漫画模板发给动画插件用户。
 * 只按 `.xlsx` 挑则会挑到 75 列的主数据文件，同样不是给用户填的表。
 */
function pickTemplateAsset(assets: ReleaseJson['assets']): PickedAsset | null {
  if (!assets) return null
  let firstTemplate: PickedAsset | null = null
  let firstXlsx: PickedAsset | null = null
  for (const asset of assets) {
    const name = asset.name ?? ''
    const downloadUrl = asset.browser_download_url ?? ''
    const lowerName = name.toLowerCase()
    if (downloadUrl !== '' && lowerName.endsWith('.xlsx')) {
      const picked: PickedAsset = { name, size: asset.size ?? 0, downloadUrl }
      if (lowerName.includes(ANIME_TEMPLATE_MARK) && lowerName.endsWith(TEMPLATE_SUFFIX)) {
        return picked
      }
      if (lowerName.endsWith(TEMPLATE_SUFFIX)) firstTemplate ??= picked
      firstXlsx ??= picked
    }
  }
  return firstTemplate ?? firstXlsx
}

/** 字节数 → 可读大小（与更新弹窗口径一致：MB 两位小数） */
function formatSize(bytes: number): string {
  if (bytes <= 0) return '大小未知'
  if (bytes < 1024) return `${String(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

/**
 * 纯函数：Release JSON → 模板下载信息
 *
 * 资产缺失时**不返回 null**：tag 拿到了就够给用户指路（页面里有全部三类文件），
 * 让调用方少一个分支。
 */
export function resolveTemplateRelease(data: ReleaseJson): TemplateReleaseInfo {
  const tag = (data.tag_name ?? '').trim()
  const pageUrl = templateReleasePageUrl(tag)
  const asset = pickTemplateAsset(data.assets)
  if (asset === null) {
    return { tag, assetName: '', size: 0, downloadUrl: pageUrl, pageUrl, resolved: false }
  }
  return {
    tag,
    assetName: asset.name,
    size: asset.size,
    downloadUrl: asset.downloadUrl,
    pageUrl,
    resolved: true,
  }
}

/**
 * 查最新 Release 的模板资产
 *
 * 不抛异常：任何失败都回落 {@link TEMPLATE_FALLBACK}，保证 UI 永远有东西可显示。
 *
 * @param fetchFunction 可注入的 fetch（测试用；默认全局 fetch）
 */
export async function fetchLatestTemplate(
  fetchFunction: typeof fetch = fetch,
): Promise<TemplateReleaseInfo> {
  try {
    const response = await fetchFunction(RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    })
    if (!response.ok) return TEMPLATE_FALLBACK
    const data = (await response.json()) as ReleaseJson
    return resolveTemplateRelease(data)
  } catch {
    // 限流 / 断网 / 宿主拦截：回落页面地址，不打扰用户
    return TEMPLATE_FALLBACK
  }
}

/** 展示文案：`2026.10.27 · ani-...-template.xlsx · 7.75 MB`（兜底时给出指引） */
export function formatTemplateMeta(
  info: TemplateReleaseInfo,
  // 未解析时那段话要跟界面语言走。本模块是纯工具（不依赖 i18n），所以由调用方
  // 传入；默认值只给测试与兜底用，UI 必须传 `tOr('handlers.template.unresolved')`。
  unresolvedText = '未能解析到最新版本，按钮将打开数据仓库 Release 页（默认停在 Latest，请下载 type2（动漫）的 -template.xlsx）',
): string {
  if (!info.resolved) {
    return unresolvedText
  }
  const parts = [info.tag === '' ? 'Latest' : info.tag, info.assetName, formatSize(info.size)]
  return parts.join(' · ')
}
