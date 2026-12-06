# 在 staging 部署记录表单返回上一页目标环境

2026-12-06，在本地 `dev` 基线 `37cd71b` 上验证。表单保存每一页的起始游标。返回时重新请求该页，继续向后翻页时使用最新响应返回的游标。[部署记录表单](../../../web/src/nexus-view/StagingDeploymentForm.tsx) · [目标环境读取合同](../../adr/0031-session-scoped-staging-deployment-recording.md)

## 浏览器验收

为合成成员显式授权 52 个 staging 环境。该成员在 390 × 844 的无头 Chrome 中从工作台打开项目工单，沿关联进入成功的 CI Run，再打开“记录 staging 部署结果”。生产 Web 构建经回环 HTTPS 访问 Go 服务和临时 PostgreSQL。

| 操作 | 实际结果 |
| --- | --- |
| 用键盘浏览三页环境，在第二页填写结果和完成时间、选择并确认目标，再到第三页选择并确认 | 三页分别显示 25、25、2 个不同环境。换页清除原选择和确认，第一页只有向后翻页入口，末页可以返回。 |
| 撤回第二页一个目标的记录授权，再从第三页返回 | 返回与首次读取第二页使用相同的 GET 地址。已撤权目标消失，原第三页的第一个环境补入第二页。即使刚选中的环境仍可见，也必须重新选择并确认。此前填写的结果和完成时间均保留。 |
| 再次向后翻页，然后逐页返回，操作“重新读取环境”并取消后重新打开 | 新的下一页游标只读出最后一个环境。逐页返回和从首页重读均命中预期地址。重新打开时从环境首页开始，结果和时间已清空。浏览器在查找和填写期间只发出 GET 请求。 |

## 回归

- 定向组件测试 8 项通过。新增用例覆盖返回请求尚未完成时的选项、确认和提交按钮，以及返回后新游标的使用。[表单组件测试](../../../web/src/nexus-view/StagingDeploymentForm.test.tsx)
- `./scripts/check-web.sh` 通过 50 个文件、404 项测试及生产构建。Vite 仍提示主 JS chunk 超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行临时 Go overlay 的 `TestStagingTargetBackBrowser` 和仓库内的 `TestStagingTargetsPaginationAndScope`、`TestStagingRecordingHTTPAndConcurrentRetry`，三项通过。首次浏览器运行在定位原生选择框时超时，改用组合框角色定位后完整复跑通过。[staging 集成测试](../../../server/internal/goldenpath/postgres/staging_recording_integration_test.go)
