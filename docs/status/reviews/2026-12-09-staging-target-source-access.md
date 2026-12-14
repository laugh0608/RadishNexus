# staging 目标环境读取发现来源构建失权

2026-12-09，在 `dev` 基线 `3038606` 上验证本批改动。目标环境 GET 返回 404 时，登记表单复用构建详情已有的失权处理。页面取消尚未结束的构建与追溯请求，清除已显示内容与登记草稿。重新读取构建并通过当前权限校验后，登记从空白表单开始。 [构建详情](../../../web/src/nexus-view/CIRunPage.tsx) · [登记表单](../../../web/src/nexus-view/StagingDeploymentForm.tsx) · [staging 记录合同](../../adr/0031-session-scoped-staging-deployment-recording.md)

## 浏览器验收

无头 Chrome 在 390 × 844 视口中用合成成员登录。正式 Web 构建通过回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具为该成员准备了 27 个已授权目标和一条已有的合成部署记录。

| 情形 | 实际结果 |
| --- | --- |
| 在第二页撤销第一页一个目标的记录权，再返回第一页 | 服务端返回 200，已撤权目标消失。构建详情、已填结果和完成时间仍可见。原选择和确认清除，需要重新选择并确认。 |
| 让下一次目标环境读取返回 503，再重试 | 构建摘要、已有部署链接和草稿仍可见。重试向服务端读取成功并重新显示当前的可选环境。 |
| 停用已打开登记表单的成员在该工作区的资格，再从第二页返回 | 服务端返回 404。构建摘要、工单与部署面板、登记按钮与表单均从页面移除。 |

503 由浏览器拦截单次请求注入，其余响应均来自正式服务。打开登记表单至撤权清屏共发出 7 个业务 API GET，期间没有写请求。首轮浏览器脚本未定位到原生下拉框，改按组合框的可访问角色定位后完整复跑通过。临时 PostgreSQL、HTTPS 服务和 Chrome 均已退出。本轮证据覆盖合成成员的读取与恢复。

## 自动化回归

- 新增的页面测试在修复前复现了收到 404 后构建仍可见的问题。修复后还验证了迟到的追溯响应会被丢弃，以及重新读取后只能打开空白表单。构建页和表单定向测试共 16 项通过。 [页面回归测试](../../../web/src/nexus-view/CIRunPage.test.tsx)
- `./scripts/check-web.sh` 通过 50 个文件和 405 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行 `TestStagingTargetsPaginationAndScope` 和 `TestStagingRecordingHTTPAndConcurrentRetry`，两项通过。 [数据库回归测试](../../../server/internal/goldenpath/postgres/staging_recording_integration_test.go)
- `./scripts/check-repo.sh`、仓库检查器的 9 项单元测试和 `git diff --check` 均通过。
