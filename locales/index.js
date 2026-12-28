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
  "keyCount": 2075,
  "locales": [
    {
      "code": "zh-CN",
      "name": "Simplified Chinese",
      "nativeName": "简体中文",
      "version": "2.6.0",
      "updatedAt": "2026-12-28T12:55",
      "keyCount": 2075,
      "coverage": 100,
      "sha256": "0218c3eb460205d39deb7b71f69191034c08d19a373b339103940e5a3a8d9503",
      "bytes": 167897
    },
    {
      "code": "zh-TW",
      "name": "Traditional Chinese",
      "nativeName": "繁體中文",
      "version": "2.6.0",
      "updatedAt": "2026-12-28T12:55",
      "keyCount": 2075,
      "coverage": 100,
      "sha256": "b77010ac7fdbd0e3ff6c3c6280f51c9faaa338b6a4ffa2e2b01cf893087b9139",
      "bytes": 168389
    },
    {
      "code": "en",
      "name": "English",
      "nativeName": "English",
      "version": "2.6.0",
      "updatedAt": "2026-12-28T12:55",
      "keyCount": 2075,
      "coverage": 100,
      "sha256": "b3234c2516e97a4293fb6e05f2c2c7cbe46aa3ec8cdd1011f89b68c5821283a7",
      "bytes": 174113
    }
  ]
};
