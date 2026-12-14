# 工单交接后的设计文档协作验收

2026-12-14，先将[消息工单恢复与双角色交接](2026-12-14-message-recovery-and-handoff.md)提交为 `2a7879e` 并推送到 `dev`，核对远端 `master` 仍在 `21e0403`。以下复现使用 `2a7879e`，复验叠加本批 Web 工作区差异。

## 发现与修正

发起人停在版本 1 时，接手人保存了版本 2。发起人能在历史中点到版本 2，但对比区仍把版本 1 标为当前版本。接手人再保存版本 3，发起人重读正文后，打开的历史首页仍从版本 2 开始，页面没有提示。

[DocumentPage](../../../web/src/document/DocumentPage.tsx) 从历史或最近活动读取选定版本后，重新读取文档详情。读回的版本须覆盖所选版本、页面正文和已打开的历史首页首项，才可展示对比。详情同时更新来源、最近活动与写权限。若两次读取之间失去读权，清除页面内容。若只失去写权，清除编辑与恢复入口和草稿。

首页落后时提供「刷新版本历史」，首页领先时提示对比会重读正文。更早的历史页仍可停留和翻页。仅刷新列表不会提交草稿或改写编辑基线。沿用 [ADR-0028](../../adr/0028-minimal-markdown-document.md) 和 [ADR-0065](../../adr/0065-document-write-capabilities.md)，未改变数据模型、授权语义、接口或依赖。

## 双角色交接

本机 Playwright 使用两个独立的无头 Chrome 上下文，视口均为 390 × 844。临时 Go 测试通过 overlay 复用 [contextHTTPS](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go) 和[隔离 PostgreSQL 入口](../../../scripts/check-server-postgres.sh)，由同源 HTTPS 提供 React 生产构建和正式 HTTP handler。回环连接先校验夹具 CA，Chrome 进程仅放行该临时证书公钥，未修改系统信任。

每轮新库中，夹具通过业务服务准备受限项目、项目可见频道、消息、受限讨论、已接受的决策和工单。A 为项目管理员，B 为贡献者。成员资格变更走管理服务预览和确认。登录、指派、创建文档、编辑保存、回查和手动合并均走 Web。

| 操作 | 复验结果 |
| --- | --- |
| A 从项目工单列表进入，指派 B 并创建设计文档 | A 从关联对象打开版本 1。B 从「我的工单」进入同一文档，可见来源工单，未看到受限讨论标题。 |
| B 保存版本 2，A 保持原页面 | A 打开历史，看到首页比正文新。选中版本 2 后，两侧均为版本 2，旧正文消失。 |
| B 保存版本 3，A 重读正文 | A 得到历史首页落后的提示。刷新列表后能选中版本 2，与版本 3 对照。沿来源工单重新进入同一文档，再从「最近活动」选择版本 2 的保存记录，正文与焦点均正确。 |
| A 基于版本 3 编辑，B 保存版本 4 | A 选择历史版本 3，当前侧更新为版本 4。草稿保留，保存和恢复均不可用。 |
| A 确认基于版本 4 重新应用，B 抢先保存版本 5 | A 点击保存收到一次 `409`，仍能看到原草稿和最新版本。手动合并、重新确认并保存后得到版本 6。 |
| B 保留指派，项目角色降为只读 | B 从已打开的列表选择版本 2，能与合并后的版本 6 对照，编辑和恢复入口消失。回到工单显示「当前不可执行」，再次进入文档仍为只读。 |
| 移除 B 的项目资格 | B 重读后显示「文档不可用」，旧正文、对比、历史列表和来源链接均消失。 |

最终一轮观察到 6 次成功的文档写入和 1 次冲突。页面没有自动重发，浏览器未收到 5xx。回执丢失后另一成员继续保存的交错时序尚未在这条路径复验。未验证实时共同编辑、原生中文 IME、真人独立使用或完整 Golden Path。测试结束后关闭了临时服务和浏览器，清理了临时数据库、容器及测试脚本。

## 回归检查

- [文档页面](../../../web/src/document/DocumentPage.test.tsx)与[工单页面](../../../web/src/collaboration/CollaborationPage.test.tsx)定向测试 76 项通过。覆盖读回失败、版本落后、降权、历史旧页、草稿冲突和单独确认恢复。`./scripts/check-web.sh` 通过 52 个文件、482 项测试，以及格式、Lint、类型、生产构建和依赖检查。
- 对照 `21e0403..2a7879e` 和本次工作区差异复核架构图。用 jsdom 展开并选择 117 个节点，核对 4 个更新节点的依据，验证搜索、筛选、上游跳转和重置。`./scripts/check-repo.sh`、检查器 11 项单元测试和 `git diff --check` 通过。
- `./scripts/check-server.sh` 通过，Go 测试复用缓存。用 `GOFLAGS` 指定 `-count=1` 和下列用例运行 `./scripts/check-server-postgres.sh`，4 项通过。未重跑全量数据库和备份恢复。

```text
TestDocumentCapabilitiesOnTicketAndDocumentGET
TestDocumentTransactionsAndCurrentPermissions
TestDocumentSaveWaitsForArchiveAndRevocation
TestMyTicketsCurrentAssignmentAndAccess
```
