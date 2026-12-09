# 从文档最近活动查看对应版本

2026-11-29，在本地 `dev` 基线 `2a3e625` 上验证。打开“文档信息”，选择“最近活动”中的创建、保存或恢复记录，页面按当前读权请求该活动的 `revision`。读取成功后收起信息面板，将焦点移到历史版本标题，并在下方展示当前版本。导入活动保留“导入历史”标记。恢复操作仍需另行确认。[文档合同](../../adr/0028-minimal-markdown-document.md) · [页面实现](../../../web/src/document/DocumentPage.tsx)

## 从正式入口验收

在临时 PostgreSQL 和回环 HTTPS 上运行生产 Web 构建。受限 Project 中有一篇文档，版本 1 是创建，版本 2 是保存，版本 3 从版本 1 恢复，当前版本 4 有不同的标题与正文。合成 viewer 登录后从工作台进入项目文档列表并打开该文档。[业务夹具](../../../server/internal/goldenpath/postgres/context_integration_test.go) · [HTTPS 夹具](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)

| 操作 | Chromium 观察结果 |
| --- | --- |
| 在 1440 × 900 视口依次选择创建和保存活动 | 依次读取版本 1、2，焦点落在各自的历史版本标题，当前版本均显示 4。 |
| 在 390 × 844 视口用 Enter 选择“版本 3 · 恢复自版本 1” | 请求版本 3，信息面板收起。历史正文显示从版本 1 恢复的内容，当前正文仍是版本 4。三次选择共读取三个单版本端点，版本列表请求和业务写请求均为零。 |
| 再次打开信息面板，撤销 viewer 的项目成员资格后点同一条恢复活动 | 单版本读取返回 404。正文、历史对比、最近活动和项目文档入口随即清空，刷新原地址仍显示“文档不可用”。 |

另行恢复该账号的 viewer 资格，复查只读成员手动执行恢复时的反馈。版本 2 可正常对比，确认恢复后服务端返回 403，页面显示“文档不可用”。点击“重新读取”即可再次阅读版本 4。最后通过业务服务读回，当前版本仍为 4。这是下一轮要处理的写操作拒绝反馈。[权限与并发撤权](../../adr/0028-minimal-markdown-document.md#3-权限与并发撤权)

## 验证范围

- `./scripts/check-web.sh` 通过格式、Lint、类型、生产构建、锁定依赖检查及 50 个测试文件中的 354 项用例。新增用例覆盖导入恢复活动取结果版本、焦点落点、临时失败后重试和撤权清空。Vite 仍有主 JS chunk 超过 500 kB 的构建提示。[回归用例](../../../web/src/document/DocumentPage.test.tsx)
- 定向运行 `./scripts/check-server-postgres.sh`，通过 `TestDocumentTransactionsAndCurrentPermissions`、`TestDocumentHistoryCursorScope` 以及通过临时 Go overlay 加载的 `TestBoundedDocumentActivityRevisionBrowser`。本次浏览器证据限于合成账号、原生创建的活动和上述两种视口，导入活动由 Web 用例覆盖。
