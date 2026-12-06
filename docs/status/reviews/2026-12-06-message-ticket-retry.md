# 从频道消息与讨论回复重试本页工单

2026-12-06，在本地 `dev` 基线 `0388095` 上验证。成员在“此消息的工单”内点击“重试本页工单”，重新请求相同消息和游标的列表。请求期间清空旧列表，成功后按服务端返回的 `can_create` 展示建单入口。来源失权时清除该消息的草稿、确认和工单链接，并重新核对外层频道或讨论。切换消息时从新消息首页读取。[正式入口](../../../web/src/collaboration/ExecutionPanels.tsx) · [ADR-0054](../../adr/0054-message-to-ticket-and-execution-discussion.md)

## 浏览器验收

无头 Chrome 在 390 × 844 视口使用生产 Web 构建，通过回环 HTTPS 访问 Go 和临时 PostgreSQL。通过业务命令分别从一条频道消息和一条讨论回复各创建 26 张工单。合成成员从工作台进入项目频道查看顶层消息，再从回复的“打开所属讨论”进入讨论。成员在两处都使用键盘重试。

| 场景 | 结果 |
| --- | --- |
| 频道消息第一页可建单，第二页读取短暂失败，重试前将项目角色降为 viewer | 首屏有 25 张工单。重试 GET 的完整 URL 与失败请求一致，返回剩余 1 张工单，页面链接标题与返回项一致。服务端返回 `can_create: false`，建单表单消失。 |
| 在讨论回复下翻至第二页并重试 | 回复使用自己的消息端点和游标。失败期间隐藏旧工单链接，重试后读回该回复的第 26 张工单。 |
| 回到回复工单首页，再次翻页失败，在重试前撤回项目读权 | 使用原游标重试收到 404。讨论页重新核对后显示“无法读取这个协作对象”，旧回复正文和工单列表均已清空。 |

503 由浏览器拦截单次请求产生。重试读取、角色变更、撤权和 404 均使用实际服务端。浏览器记录的消息工单请求全部为 GET。首次验收在临时环境的频道讨论目录处中断，最终验收从回复自带的所属讨论入口走通。

## 回归

- `./scripts/check-web.sh` 通过 50 个文件、388 项测试，格式、Lint、类型、生产构建和锁定依赖检查通过。Vite 仍提示主 JS chunk 超过 500 kB。定向用例还覆盖切换消息后丢弃迟到的响应、清除旧草稿，以及一条回复失权但外层频道仍可读时清除旧正文并继续显示可读消息。[工单面板测试](../../../web/src/collaboration/ExecutionPanels.test.tsx) · [频道测试](../../../web/src/channel/ChannelPage.test.tsx)
- `./scripts/check-server-postgres.sh` 定向运行 `TestTicketExecutionHTTPPermissionsAndRoundTrip` 及临时 Go overlay 中的 `TestMessageTicketRetryBrowser`，两项通过。测试结束后关闭浏览器并移除临时数据库容器。[服务端权限与往返用例](../../../server/internal/goldenpath/postgres/ticket_execution_integration_test.go)
