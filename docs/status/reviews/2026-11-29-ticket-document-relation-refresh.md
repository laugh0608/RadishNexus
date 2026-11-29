# 创建文档后刷新工单的当前关联页

2026-11-29，在本地 `dev` 基线 `65d2d6f` 上验证。工单确认文档创建成功后，“打开设计文档”立即可用，“关联对象”同时重读当前游标。列表从服务端读取可见标题、链接和顺序。首次创建返回 201，精确重试返回 200，两者共用这一读取路径。[创建与关系合同](../../adr/0028-minimal-markdown-document.md) · [关系分页合同](../../adr/0058-nexus-view-relation-pagination.md)

## 浏览器与数据库

生产 Web 构建通过回环 HTTPS 访问 Go 服务及临时 PostgreSQL。合成成员从工作台进入受限项目的工单列表，打开一张已有 24 条文档关系的工单。下表记录了同一张工单上的连续操作。

| 操作 | 页面与请求结果 |
| --- | --- |
| 在桌面视口创建第 25 篇文档 | 首页自动读回 25 项。新标题只出现一行，行内链接与创建结果链接指向同一文档。 |
| 继续创建第 26 篇文档 | 首页保留原有 25 项并出现“下一页”。用键盘翻页即可看到第 26 篇，与结果链接一致。 |
| 在 390 × 844 视口的第二页创建第 27 篇，浏览器丢弃服务端的 201 响应 | 页面收起上一次的结果链接，保留原操作供手动重试。重试发送相同请求，服务端返回 200 和原文档 ID，第二页按同一游标读回，新文档只出现一次。 |
| 创建第 28 篇，浏览器中断随后发出的关联 GET | 创建结果链接可用。“重试本页关联”沿用第二页游标，只发送 GET。暂缓此 GET，将成员移出项目后放行，服务端返回 404，页面清除工单标题、创建结果和关联列表。 |

从第 25 篇提交到最后撤权，浏览器共发送五次创建 POST，其中一次是手动精确重试。期间没有额外读取工单详情或时间线。最后用有权身份通过业务服务核对 28 篇文档及 28 条关系，每篇文档恰有一条对应关系。

## 回归检查

- `./scripts/check-web.sh` 通过，50 个测试文件共 367 项用例。类型、格式、Lint、构建及锁定依赖检查通过。Vite 仍提示主 JS chunk 超过 500 kB。
- 页面回归覆盖创建成功时取消同页旧读取、忽略迟到响应、临时读取失败后保留创建结果，以及焦点复核已发现文档后再精确重试。[页面回归](../../../web/src/collaboration/CollaborationPage.test.tsx) · [创建表单](../../../web/src/document/useTicketDocumentCreation.tsx)
- 定向运行 `./scripts/check-server-postgres.sh`，通过 `TestDocumentTransactionsAndCurrentPermissions` 和临时 Go overlay 中的 `TestBoundedCreatedDocumentRelationsBrowser`。浏览器通过正常页面操作，响应丢失和读取中断由浏览器注入，撤权通过正式项目成员命令执行。[事务与权限回归](../../../server/internal/goldenpath/postgres/document_integration_test.go) · [HTTPS 夹具](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)
