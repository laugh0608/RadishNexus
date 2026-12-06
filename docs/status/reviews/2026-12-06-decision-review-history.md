# 决策复核历史逐页往返与原页重试

2026-12-06，在本地 `dev` 基线 `540e22d` 上验证。成员从工单的建单活动进入来源决策后，可在“复核历史”中查看更早的记录、回到较新一页或直接回到最新记录。页面复用现有游标和复核历史 GET，每次返回或重试都重新读取目标页。[复核历史实现](../../../web/src/collaboration/DecisionReviewHistory.tsx) · [ADR-0050](../../adr/0050-decision-manual-review.md)

## 正式 Web 入口

合成成员使用无头 Chrome 在 390 × 844 视口登录生产 Web 构建，经回环 HTTPS 访问 Go 和临时 PostgreSQL。从项目工单列表打开工单，再从建单活动进入来源决策。测试用正式业务命令在同一决策上追加 45 条复核，其中第二页的一条记录引用独立的私密补充讨论。

| 操作 | 实际结果 |
| --- | --- |
| 用键盘从首页到第二、第三页，再返回第二页和首页 | 三页分别有 20、20、5 条记录。回到第二页时，游标、事件 ID 顺序和页面说明均与首次读取一致。直接回首页时请求省略游标，内容与原首页一致。 |
| 在第三页撤回补充讨论读权，在返回请求上注入一次 HTTP 503 | 页面清空旧列表并显示重试。重试使用失败请求的同一游标。服务端成功读回第二页，先前可见的复核说明和补充讨论链接一并消失。 |
| 从第三页返回前撤回原讨论读权 | 决策仍可读，目标页返回空列表。页面清空复核和来源链接，保留“较新一页”和“返回最新复核”。 |
| 在空页撤回项目读权，再返回最新复核 | 历史 GET 收到 404，页面清空决策标题与复核历史，显示“无法读取这个协作对象”。 |

撤权通过成员管理命令执行。503 由浏览器拦截单次请求产生，重试、权限过滤和 404 使用真实服务端响应。

## 回归

- `./scripts/check-web.sh` 通过 50 个文件、382 项测试，以及格式、Lint、类型、生产构建和锁定依赖检查。页面用例覆盖原游标重试、空页导航，以及刷新后工单来源决策失权时丢弃迟到的私密复核。构建仍有既有的主 JS chunk 超过 500 kB 的提示。[页面回归](../../../web/src/collaboration/CollaborationPage.test.tsx)
- `./scripts/check-server-postgres.sh` 定向运行 `TestDecisionReviewHistoryPermissionsAndRoundTrip`、`TestDecisionReviewTransportStrictWriteAndScopedCursor` 和通过临时 Go overlay 装载的 `TestDecisionReviewNavigationBrowser`，三项通过。[数据库用例](../../../server/internal/goldenpath/postgres/decision_review_integration_test.go) · [HTTP 用例](../../../server/internal/platform/httptransport/decision_review_test.go)
