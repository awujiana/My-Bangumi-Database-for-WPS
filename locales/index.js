/**
 * 语言包清单（**生成物，别手改**）。
 *
 * 由 `npm run i18n:index`（`scripts/gen-locale-index.mjs`）从 `locales/*/locale.js` 算出，
 * `check:i18n` 会校验它是否与实际文件一致——手改会在门禁里红。
 *
 * 为什么是 `.js` 不是 `.json`：安装态页面跑在 `file://` 下，`fetch` 读本地文件
 * 会被 CEF 拦掉，只有 ESM 的 `import()` 能读。内容仍是纯数据，不含任何逻辑。
 *
 * `sha256` / `bytes` 按 **LF 归一后**的内容计算：工作区是 CRLF 检出，
 * 发布出去的是 LF，只有归一后的值才和用户下载到的字节对得上。
 */
export default {
  "schemaVersion": 1,
  "sourceLocale": "zh-CN",
  "keyCount": 2076,
  "locales": [
    {
      "code": "zh-CN",
      "name": "Simplified Chinese",
      "nativeName": "简体中文",
      "version": "2.6.0",
      "updatedAt": "2026-12-30T16:42",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "486f385a8b43367724818e87f89dc1b3d59957363c41b72de84f46083bf0b047",
      "bytes": 168164
    },
    {
      "code": "zh-TW",
      "name": "Traditional Chinese",
      "nativeName": "繁體中文",
      "version": "2.6.0",
      "updatedAt": "2026-12-30T16:42",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "b2e5fb85a5f5314d46795a4bd3cc3a7da6df3281ebb447f4e056c42f10ed85a4",
      "bytes": 168659
    },
    {
      "code": "en",
      "name": "English",
      "nativeName": "English",
      "version": "2.6.0",
      "updatedAt": "2026-12-30T16:42",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "0ff9e80436b2a6d90d0a1981d246d81e58a60d4377cbc2d3c42e5cb8c165fd29",
      "bytes": 174334
    }
  ]
};
