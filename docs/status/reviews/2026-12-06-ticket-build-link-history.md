# 跨页核对同一次构建的建立与解除记录

2026-12-06，在本地 `dev` 基线 `f8f46ac` 上验证。工单的“构建关联历史”使用每条历史记录自带的 EntityLink 引用展示完整关联 ID。工单与同一 CI Run 再次建立关联时，可以凭 ID 区分先后的两条关系。[工单构建面板](../../../web/src/collaboration/TicketCIRuns.tsx) · [历史读取合同](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

通过业务命令为一张合成工单关联 25 次构建。合成 contributor 在 390 × 844 的无头 Chrome 中，从工作台打开项目工单列表，再进入这张工单。生产 Web 构建经回环 HTTPS 访问 Go 服务和临时 PostgreSQL。

| 操作 | 实际结果 |
| --- | --- |
| 解除最早建立的关联，再选择同一运行重新关联 | DELETE 返回 200，回执指向原关系。POST 返回 201，回执指向新关系。两次操作的 CI Run ID 相同，关联 ID 不同。 |
| 用键盘打开构建关联历史，向后翻页，再返回第一页 | 27 条历史分为 25 条和 2 条。第一页显示新关系的建立和旧关系的解除，第二页显示旧关系的建立。三条记录的关联 ID 分别与对应回执一致。逐行对照服务端返回的动作、运行链接、时间、操作者及关联 ID，均匹配。返回后第一页与首次读取一致，窄屏行内内容完整可读。 |
| 停用成员的工作区资格后翻至下一页 | 历史请求返回 404，页面清除工单详情、运行 ID 与新旧关联 ID。浏览历史期间的 API 请求均为 GET。 |

## 回归

- 新增组件用例验证同一运行的三条记录在两页上的关联 ID，并核对返回第一页的读取游标。该用例在改动前因找不到关联 ID 失败。[工单构建测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-web.sh` 最终通过 50 个文件、403 项测试及生产构建。首轮全量运行中，工作区重新认证用例等待标题超时。该文件与工单构建用例定向复跑共 30 项通过，默认并行全量复跑也通过。Vite 仍提示主 JS chunk 超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行临时 Go overlay 的 `TestTicketBuildLinkHistoryBrowser` 与既有的 `TestTicketCIRunHTTPSAndPortableScope`，两项通过。[关联历史与权限集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
