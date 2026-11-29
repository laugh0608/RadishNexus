# 文档版本历史双向浏览与恢复

2026-11-29，本地 `dev` 基线为 `5581b13` 加本轮 Web 修改。在正式文档页打开“版本历史”，成员可以向较新或更早的一页移动。每次翻页重新读取该页元数据，并清除之前打开的版本对比。读取中断时，“重试本页历史”会携带本页原来的游标。恢复前展示所选历史正文和当前正文，确认框列出两个版本号。[版本历史与恢复合同](../../adr/0028-minimal-markdown-document.md) · [页面实现](../../../web/src/document/DocumentPage.tsx)

## 浏览器验收

使用生产 Web 构建、回环 HTTPS、临时 PostgreSQL 和无头 Chromium。在受限 Project 中给合成普通成员授予 contributor，使用现有文档命令准备 41 个版本。浏览器从工作台进入项目文档列表，再打开文档和版本历史。[合成数据夹具](../../../server/internal/goldenpath/postgres/context_integration_test.go) · [正式 HTTPS 路由](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)

| 操作 | 观察结果 |
| --- | --- |
| 用 Enter 打开更早一页，再到末页 | 三页分别显示版本 41–22、21–2 和 1。第一页禁用“较新版本”，末页禁用“更早版本”。 |
| 在末页打开版本 1 的对比，切到 390 × 844 视口并返回第二页 | 第二页请求使用原游标，20 个版本顺序一致，版本 1 的对比已清除。继续回到第一页时，请求不带游标。 |
| 在第二页打开版本 18，取消恢复确认 | 没有发出恢复请求。 |
| 保持对比打开，由另一位成员保存版本 42，再确认恢复 | 基于 41 的恢复请求收到 409。页面读回版本 42 并展示与 18 的对比。再次确认才会用新操作标识提交基于 42 的恢复请求。 |
| 核对成功结果 | 出现版本 43 并标记“恢复自版本 18”。经业务服务从数据库读回，版本 43 的标题和正文与原版本 18 一致，原版本仍可读取。 |
| 从历史第三页返回第二页前撤销项目成员资格 | 原游标收到 404，正文、历史列表和版本对比清空；刷新文档地址仍拒绝读取。 |

本次通过限时 Go 测试的临时 overlay 调用 Playwright，测试结束后清理浏览器、回环服务及临时数据库。此次浏览器验收使用合成账号，真人持续使用与原生中文 IME 按原条件另行验收。

## 可复验检查

- `./scripts/check-web.sh` 通过。格式、Lint、50 个测试文件共 352 项用例、类型、生产构建与锁定依赖检查均通过。Vite 继续提示主 JS chunk 超过 500 kB。
- 文档页面用例覆盖游标往返、临时失败重试、切页清除旧选择、确认取消、结果未知时重试原恢复请求、401 / 403 / 404 清空、页面恢复后的读权复核，以及响应中的文档 ID 或版本号与请求不符时拒绝展示。[回归测试](../../../web/src/document/DocumentPage.test.tsx)
- 定向 PostgreSQL 检查通过 `TestDocumentTransactionsAndCurrentPermissions`、`TestDocumentHistoryCursorScope` 和本次临时浏览器用例 `TestBoundedDocumentRevisionBrowser`。[事务与读权用例](../../../server/internal/goldenpath/postgres/document_integration_test.go) · [游标作用域用例](../../../server/internal/platform/httptransport/document_test.go)
