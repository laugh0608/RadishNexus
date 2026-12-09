# 文档写操作被拒后的阅读验收

2026-11-29，本地 `dev` 基线为 `7d6dcd1`。已有文档的保存、草稿预览或恢复请求返回 403 后，Web 会清除草稿、预览、旧正文、历史选择与待重试请求，再通过现有文档读取接口复核读权。只有成功返回的新正文会显示。成员仍可打开最近活动和版本历史，编辑及恢复入口在本次页面停留期间收起。[文档权限合同](../../adr/0028-minimal-markdown-document.md#3-权限与并发撤权) · [页面实现](../../../web/src/document/DocumentPage.tsx)

## 正式入口验收

使用生产 Web 构建、临时 PostgreSQL、回环 HTTPS 和 Chromium。合成成员从工作台进入受限项目的文档列表，打开当前版本为 4 的文档。通过正式项目成员配置命令调整角色，版本变更使用正式文档保存命令。[项目与文档夹具](../../../server/internal/goldenpath/postgres/context_integration_test.go) · [HTTPS 夹具](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)

| 场景 | 服务端与浏览器结果 |
| --- | --- |
| viewer 从最近活动打开版本 2，确认恢复 | 恢复返回 403，随后读取当前文档返回 200。页面自动显示版本 4 和只读提示。重新打开版本 2 可以对比正文，恢复按钮已收起。 |
| 授予 contributor，重新进入后编辑并预览。随后降为 viewer，由另一位成员保存版本 5，再提交原草稿 | 降权前预览成功。保存返回 403，自动读取返回 200。页面显示版本 5 的最新正文，旧草稿、预览和重试入口均已清除。 |
| 在 390 × 844 视口以 contributor 重新进入并编辑，降为 viewer 后预览。在实际文档读取到达服务端前移除该成员 | 预览返回 403。放行读取前页面已清空旧正文、草稿和写入口。真实读取返回 404，刷新后仍显示“文档不可用”。 |

浏览器共发出四次由用户触发的文档 POST，依次是恢复、预览、保存和预览。业务服务最终读回版本 5 以及另一位成员保存的正文。

## 回归检查

- `./scripts/check-web.sh` 通过格式检查、Lint、50 个文件共 360 项测试、类型检查、生产构建及锁定依赖检查。Vite 仍提示主 JS chunk 超过 500 kB。
- 页面用例覆盖网络结果未确认后重试原保存、403 触发读取期间清屏、读取临时失败后仅重试 GET、读取返回 401 / 403 / 404 以及 CSRF 校验错误提示。[回归用例](../../../web/src/document/DocumentPage.test.tsx)
- 定向运行 `./scripts/check-server-postgres.sh`，通过 `TestDocumentTransactionsAndCurrentPermissions` 和临时 Go overlay 中的 `TestBoundedDocumentWriteRefusalBrowser`。浏览器脚本在第三个场景暂缓转发一次 GET，以复现两次权限检查之间的成员移除，所有业务响应均来自正式 HTTP 服务。[事务与权限用例](../../../server/internal/goldenpath/postgres/document_integration_test.go)
