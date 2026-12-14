# staging 部署登记提交失败后的恢复

2026-12-09，在 `dev` 基线 `953d09d` 上验证本批改动。首次提交收到 400、403、404 或 409 后，登记表单重读获授权目标。若来源构建仍可读，保留结果和时间，要求重新选择并确认。若目标读取也返回 404，构建详情沿已有失权路径清除上下文与草稿。结果未知时保留冻结的请求。本次精确重试被拒也不能确认先前是否写入。 [登记表单](../../../web/src/nexus-view/StagingDeploymentForm.tsx) · [staging 记录合同](../../adr/0031-session-scoped-staging-deployment-recording.md)

## 浏览器验收

用合成成员在 390 × 844 的无头 Chrome 中操作正式 Web 构建。浏览器通过回环 HTTPS 访问 Go 服务与临时 PostgreSQL。初始夹具已有一条成功构建，尚无 Deployment。

| 情形 | 实际结果 |
| --- | --- |
| 从过期列表选中一个已不存在的目标 | 正式 POST 返回 404，自动重读目标的 GET 返回 200。已填结果和时间保留，旧目标与确认清除。 |
| 选择目标后撤回该成员的环境记录权 | 正式 POST 返回 403。GET 返回 200，已撤权环境消失，构建详情和已填草稿仍可见。两次已拒绝的提交都未写入 Deployment。 |
| 提交已获授权的目标，在服务端返回 201 后丢弃浏览器响应 | 页面保留原请求。显式重试发送字节一致的 POST，服务端返回 200 和同一 Deployment ID。浏览器进入对应详情，数据库只有一条 Deployment。 |
| 选定目标并确认后，停用成员的工作区资格，再提交 | 正式 POST 与随后的目标 GET 均返回 404，构建摘要、追溯面板与表单清除。未自动再次提交。 |

过期目标由浏览器在一次 GET 列表中注入，提交和恢复读取都经过正式服务。首轮夹具尝试删除授权记录时被数据库拒绝，随后改用过期列表。另一次复跑在页面跳转后无法读取重试响应体，改为跳转前捕获回执后全流程通过。验收使用合成部署数据，临时环境已清理。

## 自动化回归

- 修复前新增的 6 项回归均复现问题。修复后构建详情与登记表单共 22 项测试通过，包含一次精确重试被拒后仍保留原请求的情形。 [构建页测试](../../../web/src/nexus-view/CIRunPage.test.tsx) · [登记表单测试](../../../web/src/nexus-view/StagingDeploymentForm.test.tsx)
- `./scripts/check-web.sh` 通过 50 个文件和 411 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 继续提示主 JS 产物超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行 `TestStagingRecordingHTTPAndConcurrentRetry`、`TestStagingRecordingWaitsForRevocationAndArchive` 与 `TestStagingTargetsPaginationAndScope`，三项通过。 [数据库回归测试](../../../server/internal/goldenpath/postgres/staging_recording_integration_test.go)
