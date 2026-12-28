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
      "updatedAt": "2026-12-28T14:05",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "e66da54c157e4a778afce547c89aa359551e5a8128e768178cf9ba8bb8bc2a7b",
      "bytes": 167977
    },
    {
      "code": "zh-TW",
      "name": "Traditional Chinese",
      "nativeName": "繁體中文",
      "version": "2.6.0",
      "updatedAt": "2026-12-28T14:05",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "fe01967929fa48b273d8fd7778ef912fa0fef8f8996bd16e05c9671786a3ae5e",
      "bytes": 168472
    },
    {
      "code": "en",
      "name": "English",
      "nativeName": "English",
      "version": "2.6.0",
      "updatedAt": "2026-12-28T14:05",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "4192a013b18b59f8d567ed7574cad371d382d7f7e24e8272aca18847d041b6cf",
      "bytes": 174183
    }
  ]
};
