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
      "version": "2.6.1",
      "updatedAt": "2026-12-31T10:55",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "9b2bb01d817ab7e3cb8e533fc56238dd1273618fd68497627476d7ca86810b12",
      "bytes": 168164
    },
    {
      "code": "zh-TW",
      "name": "Traditional Chinese",
      "nativeName": "繁體中文",
      "version": "2.6.1",
      "updatedAt": "2026-12-31T10:55",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "8491f41e52fa5613c8157ad5d2a2d383b7df8d664a2f7cc93551b16ac1fb185d",
      "bytes": 168659
    },
    {
      "code": "en",
      "name": "English",
      "nativeName": "English",
      "version": "2.6.1",
      "updatedAt": "2026-12-31T10:55",
      "keyCount": 2076,
      "coverage": 100,
      "sha256": "1a6d82a9c0eae99812cc5bb1ce89e2577f7c0aea6cb0a143eb0cdfdf916e3d33",
      "bytes": 174334
    }
  ]
};
