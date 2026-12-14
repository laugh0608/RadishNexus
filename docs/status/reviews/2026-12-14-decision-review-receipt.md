# 复核回执丢失后由另一名成员替代决策

2026-12-14，服务端已保存附有私密补充讨论的复核，但提交者没有收到响应。另一名成员随后替代决策。原页面重读到版本 3 后，有权成员可以手动取回版本 2 的原复核。补充讨论失权后，页面清除重试入口和私密内容。六个场景均未发生自动重发或重复写入。

## 基线与环境

本地 `dev` 的 `e4967a8a826bef3adf6778916a465239a82957d0` 补齐了 HTTPS 测试夹具的频道讨论列表路由，记录[替代后的复核历史与证据权限](2026-12-14-decision-review-history.md)。本轮新增 Go 和 Web 回归，未改产品逻辑、权限、协议、数据库结构或依赖。

Go 1.26.3、Node.js 24.16.0、无头 Chrome 158.0.8127.108、schema 030 和[仓库固定的 PostgreSQL 镜像](../../../scripts/check-server-postgres.sh)。临时 Go overlay 复用 [contextDatabase](../../../server/internal/goldenpath/postgres/context_integration_test.go) 和 [contextHTTPS](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)，在回环 HTTPS 上提供正式 Go 处理器和 Web 生产构建。临时 CA 和公钥仅用于测试进程。

## 双角色重试

390 × 844 和 1440 × 900 各跑下表三种情况，每次使用新库和两个独立浏览器上下文。测试夹具通过业务服务准备受限项目、私密频道、三条受限讨论和两份已接受的决策。两份决策各有一条原讨论，第三条仅供复核补充证据。项目角色和讨论读权通过[成员管理预览与确认](../../../server/internal/goldenpath/postgres/management_integration_test.go)设置和变更。

1. 管理员 A 和决策成员 B 分别登录，均通过「查看项目决策」进入详情。A 打开新决策，B 打开待替代决策。B 选择「需重新评估」，填写说明，从频道选择补充讨论，勾选版本 2 的确认框并保存。
2. Playwright 转发首次 POST，在服务端返回 `201` 后保留响应供比对，对页面中断这一次请求。B 看到「复核结果暂未确认，可以重试原操作」。先查库核实已提交，再由 A 对照两份决策的版本和来源，填写理由并明确确认替代。
3. 新旧决策均从版本 2 升至 3。B 保留原页面，测试触发焦点重读。旧决策不再允许新复核，仍有原操作核验能力。暂缓补充讨论详情 GET 时，「重试原复核」始终禁用。历史能否读到该条记录不代替操作回执。

| B 的补充讨论读权 | Web 和 HTTP 结果 | 复核 POST 总数 |
| --- | --- | --- |
| 保持可读 | 讨论重读成功后手动重试。两次请求体逐字节相同，含原操作标识、版本 2、说明和补充讨论。第二次返回 `200`，复核数据与首次 `201` 完全相同，页面显示「已确认复核记录」。 | 2 |
| 替代后、B 重读前撤销 | 讨论 GET 返回 `404`。页面提示无法重新读取补充证据，清除待重试操作，历史为空。旧决策和替代关系仍可读。 | 1 |
| B 重读成功后、点击重试前撤销 | 原样重试返回 `403`。错误中没有复核说明、事件标识和补充讨论信息。页面不显示成功提示，随即重读，清除重试入口与受保护历史。 | 2 |

随后重建 Activity 并重读。两组失权场景都先确认复核仍不可见，再恢复补充讨论读权。仅原历史恢复，未重新出现待重试操作或成功提示。重新授权不会替用户提交。新决策未继承旧复核。两名成员均正常退出，未观察到 5xx 或页面异常。

## 数据与回归

每次在首次写入丢响应、完成替代、处理重试或失权、重建活动后各查库一次，共 24 个检查点。每库只有一条 `decision.reviewed`、一份对应回执、一条 Outbox 记录和一条复核活动，逐次比对内容一致。回执绑定 B 与原操作标识，事件保留版本 2，活动只投影该版本。A 的替代事件发生在复核之后，替代关系和双方版本均未被重试改写。

- [Go 集成回归](../../../server/internal/goldenpath/postgres/decision_review_integration_test.go)另用仓库的数据库故障代理截断 PostgreSQL 的 COMMIT 确认。先从历史读到唯一的原复核，再由管理员替代决策、收回补充讨论读权。原成员持原请求重试得到禁止访问，恢复读权后服务层返回原事实，`applied=false`，历史完全一致。这里由测试保留请求，Web 在失权后已清除本页待重试操作。
- [Web 页面回归](../../../web/src/collaboration/CollaborationPage.test.tsx)保留无补充讨论的原用例，新增证据重读期间禁用重试、重读失权、重读后提交失权三项。成功重试复用首次操作标识、原版本与补充讨论。

## 检查范围

- `./scripts/check-server.sh` 通过，常规 Go 测试使用缓存。另检查了修改文件的 gofmt 和 PostgreSQL 包的 `go vet -tags=integration`。
- `./scripts/check-server-postgres.sh` 使用 `-count=1` 定向运行以下 11 项，全部通过。

```text
TestDecisionReviewRetryAfterSupersessionAndRevocation
TestDecisionReviewAtomicFailuresAndLostCommit
TestDecisionReviewOrderedAgainstSupersession
TestDecisionReviewHistoryPermissionsAndRoundTrip
TestDecisionSupersessionEvidenceRevocationOrdering
TestDecisionSupersessionBothEvidenceAndScopes
TestDecisionSupersessionChainRetryAndPortableHistory
TestChannelThreadsCurrentAccessAndPagination
TestDocumentCapabilitiesOnTicketAndDocumentGET
TestNexusRelationPageHTTPSAndPortable
TestTicketTimelineHTTPS
```

- `./scripts/check-web.sh` 通过格式、Lint、52 个文件的 497 项测试、类型检查、生产构建和依赖检查。中间一次全量运行在未修改的 [App 会话测试](../../../web/src/App.test.tsx) 报 `older is not a function`。会话和协作页共 70 项连续跑了五轮，完整检查通过后又单独跑了三轮全部 497 项测试，均未复现。没有改动该会话测试，原因尚未确定。
- 对照 `0e01a49..e4967a8` 和本轮证据复核架构图。jsdom 逐一选择 117 个节点，核对 4 处新增验收链接、搜索、筛选、上游跳转和重置。仓库检查、检查器 11 项测试和差异检查通过。临时 HTTPS 服务、浏览器已关闭，专用测试目录和数据库容器已清理。

本轮按 [ADR-0050](../../adr/0050-decision-manual-review.md) 核对同一页面内的显式重试。焦点事件由测试触发，未验证实时撤权推送或跨页面保留草稿。未跑全量数据库、备份恢复、成员生命周期时差用例或真人独立使用，完整 Golden Path 和试用准入仍按原条件判断。
