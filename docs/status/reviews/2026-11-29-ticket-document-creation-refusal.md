# 工单文档表单被拒后的读权复核

2026-11-29，在本地 `dev` 基线 `47ef340` 上验证。成员在工单详情提交“创建设计文档”或“预览文档”收到 403 / 404 后，页面清除标题、正文、预览、创建结果和待重试输入，再读取同一张工单。复核期间收起工单详情与关联。读取成功后展示最新工单并重读关联，文档表单在本次停留期间关闭。会话失效交回登录流程。[权限合同](../../adr/0028-minimal-markdown-document.md#3-权限与并发撤权) · [文档表单](../../../web/src/document/useTicketDocumentCreation.tsx) · [工单页面](../../../web/src/collaboration/CollaborationPage.tsx)

## 浏览器与数据库

生产 Web 构建通过回环 HTTPS 连接临时 PostgreSQL。合成成员从工作台进入受限项目的工单列表，打开一张已关联设计文档的工单。成员升降权、移除和重新加入均通过正式配置命令执行。[数据夹具](../../../server/internal/goldenpath/postgres/context_integration_test.go) · [HTTPS 夹具](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)

| 场景 | 验收结果 |
| --- | --- |
| viewer 在 1440 × 900 视口创建文档，重新进入工单后在 390 × 844 视口预览草稿 | 两次 POST 均返回 403，随后工单 GET 均返回 200。两次均显示工单标题、已有文档标题及“打开关联文档”链接，文档输入框和提交按钮收起。 |
| contributor 成功预览后降为 viewer，再次提交创建。在读权复核前将成员移出项目 | 创建返回 403。暂缓转发工单 GET 时，页面已清空工单、表单和关联。放行后真实 GET 返回 404，页面保持不可读。 |
| 重新授权 contributor，从不可读页面点“重新读取”并创建文档。服务器返回 201 时由 Chromium 丢弃响应 | 页面保留原请求。触发同页焦点复核后，关联中已能看到新文档，表单仍提供“重试原创建操作”。手动重试使用相同的操作标识、标题、正文及格式，返回 200 和同一文档 ID。点击结果链接可读回标题及正文。 |

最后通过业务服务读取项目文档，只得到原有文档和本轮新建的一篇文档。新建文档处于版本 1，正文与提交内容一致。复核期间暂缓的 GET 与丢弃的 201 均来自正式 HTTP 服务。

## 回归检查

- `./scripts/check-web.sh` 最终通过，50 个测试文件共 365 项用例，类型、格式、Lint、生产构建及锁定依赖检查均通过。Vite 仍提示主 JS chunk 超过 500 kB。一次中间运行中，工作区重新认证用例等待标题超时，最终全量复跑和该组两项定向复跑均通过。
- 工单页面用例覆盖旧详情在复核期间清空、按新读权展示工单和关联、复核临时失败后仅重试读取、创建结果未确认时精确重试、失权后丢弃迟到的创建响应，以及预览收到 401 时退出。[页面回归](../../../web/src/collaboration/CollaborationPage.test.tsx)
- 定向运行 `./scripts/check-server-postgres.sh`，通过 `TestDocumentTransactionsAndCurrentPermissions` 及临时 Go overlay 中的 `TestBoundedTicketDocumentRefusalBrowser`。[事务与权限回归](../../../server/internal/goldenpath/postgres/document_integration_test.go)
