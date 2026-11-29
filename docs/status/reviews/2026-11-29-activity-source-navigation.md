# 从工单和决策的 Activity 返回来源

2026-11-29，在本地 `dev` 基线 `1cdd315` 上验证。成员可从工单建单记录打开来源决策，再从决策提案记录回到原讨论。工单的执行讨论历史和决策的替代历史也可打开当前可读的对象。解除关联的记录保留原状态，链接指向讨论本身。[工单历史合同](../../adr/0059-ticket-activity-pagination.md) · [决策替代合同](../../adr/0049-decision-supersession.md)

消息来源使用两次读取的信息。活动页须返回可读的消息引用，工单详情须给出相同消息 ID 的定位信息。两者匹配时，频道消息打开原频道，回复打开所属讨论，两者都定位到具体消息。受限来源仅显示占位。[消息建单与执行讨论](../../adr/0054-message-to-ticket-and-execution-discussion.md) · [页面实现](../../../web/src/collaboration/CollaborationPage.tsx)

## 浏览器验收

Chromium 使用生产 Web 构建，通过回环 HTTPS 访问 Go 服务和临时 PostgreSQL。合成 viewer 从工作台选择项目并打开工单列表。测试通过业务命令创建讨论、决策和工单，并在决策来源工单上记录 25 次状态变更、一次关联讨论和一次解除。

| 操作 | 结果 |
| --- | --- |
| 桌面视口从工单列表进入决策来源工单 | 首页的关联和解除记录各有一个链接，均指向同一讨论。翻到更早的活动，用键盘打开建单决策，再从提案记录打开原讨论。 |
| 在 390 × 844 视口分别打开频道消息建单和回复建单的记录 | 两处“打开原消息”均在目标页读回消息正文。前者进入原频道，后者进入所属讨论，地址中的消息 ID 各自与创建工单时的来源一致。 |
| 保留项目读权，收回来源访问后重读 | 消息来源变为受限占位。失去读权的执行讨论事件从工单历史中消失，工单和来源决策仍可打开，提案的私密来源也变为占位。重新打开原讨论地址时显示不可读。 |

私密讨论及其频道的成员变更通过正式命令执行。消息来源可见性的变化在临时数据库内将用于建单的另一个项目频道设为受限。浏览器从进入工单列表到完成撤权复核，均使用读取入口。

## 回归

- `./scripts/check-web.sh` 最终通过，50 个文件共 380 项测试，类型、格式、Lint、生产构建及锁定依赖检查通过。Vite 保留已有主 JS chunk 超过 500 kB 的提示。首次全量运行中已有的重新认证时序用例失败，单独复跑该文件的 23 项用例及再次全量运行均通过。
- 页面用例覆盖来源决策、讨论、替代决策、频道消息与回复，包含定位缺失、消息 ID 不匹配、受限来源及重读后的旧链接清理。[页面测试](../../../web/src/collaboration/CollaborationPage.test.tsx)
- 定向运行 `./scripts/check-server-postgres.sh`，使用仓库中的 `TestTicketTimelineHTTPS` 及临时 Go overlay 中的 `TestBoundedActivitySourceNavigationBrowser`。[HTTP 分页与权限用例](../../../server/internal/goldenpath/postgres/ticket_timeline_integration_test.go)
