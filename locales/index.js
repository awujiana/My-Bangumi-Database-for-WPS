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
      "updatedAt": "2026-12-30T15:20",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "fa83f93621078c37ae4ba4a7252f31c30953badbedcf8ae48f26dc852347dd84",
      "bytes": 168043
    },
    {
      "code": "zh-TW",
      "name": "Traditional Chinese",
      "nativeName": "繁體中文",
      "version": "2.6.0",
      "updatedAt": "2026-12-30T15:20",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "f43507a0c33c8b43ca12606b265a08ed7017e1db4f5e5359a10dde04bf12c9c1",
      "bytes": 168538
    },
    {
      "code": "en",
      "name": "English",
      "nativeName": "English",
      "version": "2.6.0",
      "updatedAt": "2026-12-30T15:20",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "b50105fbd16db681428c7d1e38c88e89d443e624109f5ddf82bd3a9b73e7286b",
      "bytes": 174248
    }
  ]
};
