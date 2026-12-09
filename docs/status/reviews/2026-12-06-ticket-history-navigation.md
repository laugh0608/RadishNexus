# 工单 Activity 历史逐页返回验收

2026-12-06，在本地 `dev` 基线 `61a1183` 上验证。工单详情的 Activity 区在第二页及以后提供“较新一页”。它使用上一页的起始游标重新请求历史。“返回最新历史”直接重读首页。两个入口均沿用现有 Ticket 历史 GET。[页面实现](../../../web/src/collaboration/CollaborationPage.tsx) · [分页合同](../../adr/0059-ticket-activity-pagination.md)

## 正式 Web 入口

无头 Chrome 在 390 × 844 视口使用生产 Web 构建，通过回环 HTTPS 访问 Go 和临时 PostgreSQL。合成成员登录后，在工作台选择项目，从项目工单列表打开目标工单。测试通过业务命令创建工单，产生 52 次优先级变更及两条私密讨论关联，加上建单事件共 55 条。翻页使用键盘 Enter。可见性变更通过成员管理命令执行。

| 操作 | 实际结果 |
| --- | --- |
| 首页 → 第二页 → 第三页 → 较新一页 → 返回最新历史 | 前三页分别有 25、25、5 条。返回第二页时，请求游标、响应事件 ID 顺序和页面内容都与首次读取一致。直接回首页时，请求省略游标，事件和顺序与首次首页一致。 |
| 成员在第三页时，撤回第二页中一条执行讨论的读权 | 返回第二页时复用原游标，服务端重新筛选可见事件。该讨论的活动和来源链接一同消失。 |
| 成员在第三页时，撤回作为首页边界的另一条讨论的读权 | 返回第二页的 GET 收到 409，随后重读首页成功。页面显示当前可读记录，边界讨论链接消失。 |
| 再次进入第三页后撤回项目读权 | 返回第二页的 GET 收到 404，页面清空工单标题和 Activity，显示“无法读取这个协作对象”。 |

使用 `./scripts/check-server-postgres.sh` 定向运行仓库的 `TestTicketTimelineHTTPS`，并以临时 Go overlay 装载本轮浏览器场景。两项通过，测试结束后释放浏览器和临时数据库。[既有 HTTP 分页与权限测试](../../../server/internal/goldenpath/postgres/ticket_timeline_integration_test.go)

## Web 回归

页面测试覆盖返回目标页失败后重试同一游标、409 后仅自动重读首页一次、401 / 403 / 404 清空详情，以及切换工单后迟到的响应无法恢复旧事件或链接。[工单分页测试](../../../web/src/collaboration/TicketStatusActions.test.tsx) · [来源链接与游标断言](../../../web/src/collaboration/CollaborationPage.test.tsx)

`./scripts/check-web.sh` 最终通过 50 个文件、380 项测试，以及格式、Lint、类型、生产构建和依赖检查。首次全量运行及一次组合复跑出现既有工作区重新认证用例超时，单独运行该文件的 23 项用例和再次全量运行均通过。Vite 仍提示主 JS chunk 超过 500 kB。
