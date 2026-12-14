# 重新登录后从项目文档追溯原讨论

2026-12-14，两名合成成员在手机和桌面视口分别完成[正常导航与协作链](../../golden-path.md#finite-web-closeout)。退出后从首页重新登录，两人都找到了改名后的文档、最新正文和已完成工单，能回查建单依据并打开原消息。收回讨论读权后，文档、工单和已接受决策仍可读，受限来源只显示占位。

## 候选与环境

- 本地 `dev` 提交 `593d1475249dd6d83882823a4e9413bf03d5e84f`，包含[保存与恢复确认后的正文读回修复](2026-12-14-document-restore-receipt.md)。相对 `2d37277`，产品改动限于文档页，其余为 Web 与 PostgreSQL 回归测试和文档。未改服务端业务逻辑、数据模型、依赖或远端状态。
- 使用 Node.js 24.16.0 生成的 Web 生产构建（主入口 `index-DXbcRsLx.js`、文档页 `DocumentPage-DnR55Rt5.js`），Go 1.26.3、schema 030 和[仓库锁定的 PostgreSQL 镜像](../../../scripts/check-server-postgres.sh)。本次未制作运维或 CLI 工件。
- 临时 Go 测试通过 overlay 复用 [contextDatabase](../../../server/internal/goldenpath/postgres/context_integration_test.go) 和 [contextHTTPS](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)，提供同源 HTTPS、正式 HTTP handler 及静态构建。每个视口使用独立新库。夹具只准备工作区、两名用户、团队、受限项目和私密频道。权限变更通过[管理服务预览与确认](../../../server/internal/goldenpath/postgres/management_integration_test.go)，未手写业务数据或预置来源关系。
- Playwright 驱动无头 Chrome 158.0.8127.108，分别使用 390 × 844 和 1440 × 900。先用临时 CA 校验回环连接，仅向本轮 Chrome 传入测试证书公钥指纹。每个视口 5 次登录，退出后检查服务端注销成功且首页要求登录，再换空白浏览器上下文从首页进入。导航使用界面链接，标识只用于核对同一对象。

## 双角色回查

| 参与者与动作 | 两个视口的共同结果 |
| --- | --- |
| A 在频道提出导入错误难以定位的问题，从消息创建受限讨论，单独授予 B 讨论读权 | A 从讨论提出决策，填写结论与理由并勾选接受确认，从已接受决策创建工单，明确指派给 B。 |
| A 从工单创建设计文档并退出 | A 可从关联文档打开版本 1。B 从「我的工单」找到任务，开始处理，沿关联进入同一文档。 |
| B 修改标题和正文，保存后沿来源工单返回 | 文档生成版本 2。B 明确确认完成，状态从待开始经处理中到已完成，状态版本为 3。随后退出。 |
| A、B 各自重新登录，从项目选择「查看项目文档」 | 列表显示新标题和版本 2，旧标题未作为另一份文档出现。详情展示新版正文，历史可将版本 1 与版本 2 对照。 |
| 从文档回查工单、决策与讨论 | 来源工单仍为已完成。从建单活动打开原决策，核对预检结论与逐行修正理由。从提案活动回到原讨论，再点「打开原消息」找到最初的反馈。 |

## 来源失权

1. B 从原消息后退到讨论、再回决策。只撤销 B 的讨论成员资格，触发焦点重读。关系区显示「受限 evidence」，活动显示「受限对象」，没有打开讨论的链接。B 退出重进，再从文档回查得到同一结果。决策详情响应和页面 DOM 都未出现原讨论标题、讨论 ID 或原消息正文，结论和理由仍可见。
2. 重新明确授予 B 讨论读权，重读后可再次进入讨论。撤销父频道资格，已打开的讨论重读返回 `404`，旧标题和原消息入口消失。后退回决策并重读仍仅见受限来源。
3. 将 B 降为项目只读成员。B 能从项目文档查看版本 2 和历史对比，无编辑与恢复入口。仍能沿结单记录回查决策，无法看到私密讨论。移除项目资格后，已打开的文档重读返回 `404`，正文、历史对比和来源链接清除，首页项目列表为空。

每个视口查库三次，分别在结单后、撤销讨论资格并重新登录后、移除项目资格后。六次均确认原消息、讨论、决策、工单和文档之间的四条关系仍有效，决策已接受，工单状态与负责人未改写，文档仍有两版、两条活动，创建与修订作者分别为 A、B。重进回查期间浏览器没有额外业务写入，未观察到 5xx 或页面异常。

## 检查与限制

- `./scripts/check-web.sh` 通过格式、Lint、52 个文件的 494 项测试、类型、生产构建和依赖检查。`./scripts/check-server.sh` 通过，Go 测试复用缓存。
- 在 macOS 宿主运行 `./scripts/check-server-postgres.sh`，以 `-count=1` 选择六项。文档权限、工单状态和时间线、关系分页及决策发现五项通过。两轮中成员生命周期用例都在重新登录后报 `invalid session`。另用临时 overlay 仅记录[校验处](../../../server/internal/goldenpath/postgres/owner_transfer.go)的时差，两次失败时会话创建时间分别比数据库当前时间晚 2.723 和 2.676 毫秒，均未过期。未调整系统时钟或放宽校验，跨环境时差仍可能影响原入口。
- 从同一提交编译未经修改的 Linux arm64 集成测试二进制，与 PostgreSQL 在同一无外网容器中运行。下列六项全部通过，成员生命周期另连续三次通过。此结果与宿主入口分开记录。

```text
TestDocumentCapabilitiesOnTicketAndDocumentGET
TestTicketStatusHistoryRetryAndReadEntrypoints
TestTicketTimelineHTTPS
TestNexusRelationPageHTTPSAndPortable
TestProjectDecisionDiscoveryPermissionsPaginationAndHTTP
TestMembershipPrivateManagementAndLifecycle
```

对照 `2d37277..593d147` 和本轮结果复核架构图。使用 jsdom 逐一打开 117 个节点，核对 4 处新增证据链接、搜索、筛选、跨分支跳转和重置。仓库检查、检查器 11 项测试及差异检查通过。临时浏览器和服务已关闭，临时脚本、二进制和数据库容器已清理。

本轮通过范围为这条 Web 导航和权限回查路径。页面失权检查以重新读取为界，未验证实时撤权推送或原生 BFCache。未覆盖决策替代后的执行依据、完整备份恢复和迁移、原生中文输入法、真实团队独立使用或交付整链。完整 Golden Path 和试用准入仍按各自门槛判断。
