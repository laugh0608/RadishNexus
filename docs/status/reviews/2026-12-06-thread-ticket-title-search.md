# 从讨论按标题查找并关联项目工单

2026-12-06，在本地 `dev` 基线 `f26be82` 上验证。讨论选择器与项目工单列表共用标题输入和既有项目查询。提交查询时回到首页，翻页保留查询词，修改输入或换页清除待确认工单。成员确认后通过现有命令关联选中的工单与当前讨论。[讨论选择器](../../../web/src/collaboration/ProjectTicketPicker.tsx) · [项目内查找合同](../../adr/0055-ticket-classification-and-project-search.md) · [执行讨论合同](../../adr/0054-message-to-ticket-and-execution-discussion.md)

## 浏览器验收

使用 390 × 844 无头 Chrome、生产 Web 构建、回环 HTTPS 和临时 PostgreSQL。通过业务命令创建 27 张标题含 `Scope%_` 的工单、一张含 `ScopeXX` 的对照工单和一张用于降权验证的工单。合成 contributor 从工作台进入项目频道，通过回复的“打开所属讨论”进入“关联项目工单”。

| 操作 | 实际结果 |
| --- | --- |
| 用键盘提交带首尾空格的混合大小写查询 `sCOpe%_`，再翻页 | 首页请求包含修剪后的查询词，返回 25 项。下一页沿同一查询和服务端游标返回 2 项。27 个工单 ID 各出现一次，对照工单未出现。 |
| 在第二页选中工单，换成无匹配标题并提交 | 新请求从首页读取，页面提示“没有匹配标题的工单。”，旧候选和确认按钮清除。此时关联命令调用数为零。 |
| 复制第二页候选的完整标题重新查找，选中并显式确认 | 查到唯一目标。服务端对该工单的关联命令返回 201，刷新讨论后仍能看到工单链接。 |
| 选中另一张工单，在确认前将成员降为 viewer | 确认请求返回 403，页面清除选择并收起写入口。刷新后仍只能看到此前成功关联的工单。 |

## 回归

- `./scripts/check-web.sh` 通过 50 个文件、390 项测试，以及格式、Lint、类型、生产构建和依赖检查。组件用例另覆盖旧请求迟到、超长查询、返回筛选首页和清空查询。Vite 继续提示主 JS chunk 超过 500 kB。[面板测试](../../../web/src/collaboration/ExecutionPanels.test.tsx)
- `./scripts/check-server-postgres.sh` 定向运行既有的 `TestTicketClassificationHTTPSAndTwoImports`、`TestTicketExecutionHTTPPermissionsAndRoundTrip` 和临时 Go overlay 的 `TestThreadTicketTitlePickerBrowser`，三项均通过。[分类与查找测试](../../../server/internal/goldenpath/postgres/ticket_classification_integration_test.go) · [执行讨论测试](../../../server/internal/goldenpath/postgres/ticket_execution_integration_test.go)
