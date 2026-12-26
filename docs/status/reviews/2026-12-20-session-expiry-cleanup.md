# Session 失效状态清理

2026-12-20，沿 `docs/status/current.md` 的越权展示优先级，审计正式 Web 入口在 Session 返回 401 后是否仍保留上一轮受保护内容或不应跨会话的重试状态。发现共享分页钩子、项目发现、我的工单、交付对象详情和环境授权路径存在不同程度的残留风险，已补齐回调前清理。随后补审 Channel 在已显示历史后由翻页、发送或讨论请求触发 401 的路径，确认旧历史与草稿会被保留，已补齐统一清理。继续检查 Collaboration 页面及其执行子组件，确认子操作失效后页面自身仍会显示旧协作对象，已统一包住 Session 失效回调并清除对象、草稿和操作结果。最后审计 CI Run 的关联工单、staging 部署和 staging 登记子面板，确认追踪请求 401 时父页面仍可能保留旧构建详情，已统一包住失效回调并清除构建详情、关联列表和 staging 表单。

## 实施范围

- `configuration-hooks.ts` 的 `usePage` 在 401 时清空当前页状态。
- `configuration-hooks.ts` 的 `useAction` 在 401 时清除 uncertain 状态、原操作标识和提示。
- `ProjectBrowser` 在项目列表 401 时清除项目选择和旧列表。
- `MyTicketsPage` 在 401 时清除已加载的个人工单。
- `DeliveryConfigurationPanel` 的 `ObjectDetail` 在 401 时清除详情对象。
- `EnvironmentAuthorizationEditor` 在读取或写入 401 时清除成员、确认状态、待确认请求和提示。
- `ManagementReceipts` 在 401 时清除已显示的操作结果，避免邀请令牌继续留在页面。
- `IdentityPanel` 在账户与邀请操作 401 时清除账户资料、登录方式、邀请码和邀请令牌，并隐藏工作区邀请入口。
- `ChannelPage` 在已显示历史后由翻页、发送或讨论请求触发 401 时清除历史、草稿、讨论、错误和重试状态。
- `CollaborationPage` 及其执行、关系和上下文子组件的 401 回调统一清除协作对象、草稿、操作结果和重试状态，再显示失效错误面板并交给外层认证流程。
- `CIRunPage` 及其关联工单、staging 部署和 staging 登记子组件的 401 回调统一清除构建详情、关联列表、staging 表单和重试状态，再交给外层认证流程。

没有修改服务端、数据库迁移、公共协议或依赖。Session 失效回调仍沿原有认证流程执行，原请求回执语义没有改变。

## 后续权限拒绝收口

在完成 Session 失效清理后，继续审计正式 Web 入口的已知拒绝路径，发现 Thread 提交 Proposed Decision 收到 403 或 409 时只显示错误，仍保留旧 pending operation。频道讨论和 Project Thread 选择器在读取收到 403 时也没有统一沿现有不可用状态清理。

本地提交 `d037b61` 已完成以下修复。后续的路线图切片提交见 Team 目录和 Initiative 首片记录，不能把本节的故障驱动提交当作当日最终提交指针。

- Proposed Decision 的 403 / 409 会清理旧 pending operation，保留问题草稿，重读当前 Thread 和权限。再次提交会生成新的 operation ID。
- Channel Threads 和 Project Thread Picker 的 403 会沿已有 404 不可用路径清理选择状态。
- 新增 403 / 409 回归覆盖，确认拒绝后不会复用旧 operation，且用户可以在权限恢复后重新提交。

这项补充复用了现有错误、权限和刷新契约，没有改变服务端响应协议。

## 后续主流程阻断收口

继续沿正式 Web 入口审计草稿丢失、重复写入和未知结果路径，又发现三处具体阻断，并分别在本地提交 `a1de01f` 与 `1cf3127` 中修复。

- Channel 发起 Thread 时，取消信号没有传入写请求，晚到响应会清掉草稿。现在请求遵守取消信号，取消后的响应不会改变页面草稿。
- Thread 创建结果未知或服务端返回 409 时，页面原来只能停在创建表单。现在会按来源 Message 读回已有 canonical Thread，确认成功后清掉表单并标明此前创建结果；读不到时保留草稿和重试提示。
- Document 与 staging 记录表单收到 `403 + csrf_failed` 时，原来会沿权限撤销路径清空页面或已填写的 staging 字段。现在保留输入，重新确认后可继续操作；普通权限拒绝仍沿原有清理路径。

对 Decision review、Ticket actions、Delivery configuration 和 CI Run 交付详情做了同范围只读审计，未发现比上述问题更明确的新阻断。当前故障驱动停止线在这次有界审计范围内达到收口条件。后续可以转入路线图中另一个有明确价值的 Web 纵向切片，出现新的越权展示、草稿丢失、重复写入、未知结果或主流程阻断证据时再重开本专项。

## 回归覆盖

新增和调整的测试确认以下结果。

- 配置列表、项目发现和「我的工单」不会在 401 回调前继续显示旧条目。
- staging 详情不会继续显示名称、稳定 ID 或环境操作区。
- 环境授权读取失效后不再显示成员和确认框。
- 环境授权写入失效后不会留下“按原请求重试”入口。
- 共享 `useAction` 不会留下 uncertain 操作或旧错误提示。
- 成员操作回执查询失效后不会继续显示旧的邀请令牌。
- 账户入口失效后不会继续显示账户资料、邀请码或邀请成员操作。
- Channel 后续请求失效后不会继续显示已读取的 Message 或未发送草稿。
- Collaboration 子操作失效后不会继续显示旧协作对象、提案草稿或已确认结果。
- CI Run 追踪子操作失效后不会继续显示旧构建详情、关联工单、staging 部署或 staging 登记表单。

## 实际验证

- `./scripts/check-web.sh` 在后续主流程阻断收口后通过，55 个测试文件、529 项测试、生产构建和 152 个锁定依赖检查通过。
- `./scripts/check-repo.sh` 通过，885 个文件检查通过。
- `git diff --check` 通过。

## 双进程浏览器复核

在项目自带 `run-authenticated-web-browser-fixture.sh` 创建的一次性 PostgreSQL、正式 Go HTTPS handler 和 production Web build 上，启动两个独立 Chrome 进程，分别使用 `http.contributor@example.test` 与 `http.decider@example.test`，两个视口均为 390 × 844。连接前用本次 Caddy root 与 leaf / intermediate 校验证书链，Chrome 仅固定本次服务证书的 SPKI 指纹，未修改系统信任。

- 两个账号均从正式登录入口进入工作台，并能读取夹具 Channel 的同一条正式 Message。
- contributor 在 Channel 填写草稿后删除本进程的 session Cookie，点击“发送到 Channel”，页面返回登录入口，旧 Message 和草稿均不再显示。
- decider 进程在 contributor 失效后仍保持独立登录并继续读取 Message，证明 Cookie 和页面状态没有串联。
- decider 在受限 Thread 填写 Proposed Decision 草稿后删除本进程的 session Cookie，提交后返回登录入口，旧 Thread 对象和草稿均不再显示。
- 浏览器夹具 `TestAuthenticatedWebBrowserFixture` 通过，实际运行约 580 秒，结束后已写入 stop 文件并清理临时容器、volume 和状态文件。
- 之后再次启动同一正式 HTTPS fixture，两个独立 Chrome 进程分别以 contributor 和 decider 登录并打开 `/workspaces/wrk_main/ci-runs/cir_test_01`，均能读取 `CI Run` 标题、关联工单和已记录的 staging 部署区域。该次 fixture 运行约 164 秒，结束后已清理临时容器、volume 和状态文件。

故意删除 session Cookie 后产生的 401 Console 记录属于预期失效探测。本轮未开展真人持续使用或独立操作者观察，完整 Golden Path 和真实外部交付链状态均未改变。

## 接续

此次故障驱动停止线已在本轮有界审计范围内收口。下一步转入路线图中有明确价值的 Web 纵向切片，仍不横向扩展提醒、完整聊天、通用 Timeline 或生产容量。若出现新的越权展示、草稿丢失、重复写入、未知结果或主流程阻断证据，再恢复本专项。完整 Golden Path、普通成员独立操作、真人持续使用、Document IME、真实外部交付链和生产准备仍按各自门槛独立验收。
