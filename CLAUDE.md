# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

马来西亚华人挂历 + 加密私人日记的静态网页，部署在 GitHub Pages。用户以中文沟通，界面文字用简体中文。

## Commands

```bash
node --test                                   # 全部测试（Node 22，无依赖，无需 npm install）
node --test --test-name-pattern="农历"         # 单个测试
python -m http.server 8000                    # 本地预览（必须经 http，不能直接开文件）
```

没有 build 和 lint 步骤。

## Architecture

- 本 repo 是**公开**的，不能放任何私人内容。日记在另一个私有 repo，浏览器通过 GitHub Contents API 直接读写，没有服务器。
- `js/app.js` 是唯一碰 DOM 的模块。`calendar.js`、`crypto.js`、`github.js`、`diary.js` 不碰 DOM，测试直接 import 它们。
- 加密层次：密码 → PBKDF2 → 包装 `key.json` 里的随机数据密钥 → 加密 `diary/YYYY-MM.enc`。改密码只重包 `key.json`。每台设备的 `localStorage` 另存一份用同一密码加密的 token。
- 根目录的 `device.json`（可选）是发布出去的 `{owner, repo, sealedToken}`，新设备据此只需输入密码。只能含密文。
- AES-GCM 的 additionalData 是文件路径（或 `data-key` / `token`）。改路径或这些字符串会让已有资料解不开；改数据格式时必须兼容旧文件。
- 冲突处理在 `DiaryStore.saveDay`：保存前重读整个月，比较该天的 `updated`，再带 `sha` 写入。别天的改动会合并。
- 假期资料是 `data/holidays-<年>.json`，按年份自动载入，新增年份不用改代码。更新来源见 `README.md`。
- `vendor/lunar.js` 是原样拷贝的 `lunar-javascript` 1.7.9，以经典 `<script>` 载入（全局 `Solar`）；`vendor/package.json` 让 Node 把它当 CommonJS。不要修改。
- `index.html` 的 CSP 禁止内联脚本和样式，只允许连接本站与 `api.github.com`。用户内容用 `textContent` 写入。
- 假期图画是 `img/*.svg`，由 `js/calendar.js` 的 `PICTURES` 按名称关键字匹配；新的假期名称没有匹配时，在那里补一条。
