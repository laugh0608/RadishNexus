# Session 失效状态清理

2026-12-20，沿 `docs/status/current.md` 的越权展示优先级，审计正式 Web 入口在 Session 返回 401 后是否仍保留上一轮受保护内容或不应跨会话的重试状态。发现共享分页钩子、项目发现、我的工单、交付对象详情和环境授权路径存在不同程度的残留风险，已补齐回调前清理。

## 实施范围

- `configuration-hooks.ts` 的 `usePage` 在 401 时清空当前页状态。
- `configuration-hooks.ts` 的 `useAction` 在 401 时清除 uncertain 状态、原操作标识和提示。
- `ProjectBrowser` 在项目列表 401 时清除项目选择和旧列表。
- `MyTicketsPage` 在 401 时清除已加载的个人工单。
- `DeliveryConfigurationPanel` 的 `ObjectDetail` 在 401 时清除详情对象。
- `EnvironmentAuthorizationEditor` 在读取或写入 401 时清除成员、确认状态、待确认请求和提示。
- `ManagementReceipts` 在 401 时清除已显示的操作结果，避免邀请令牌继续留在页面。

没有修改服务端、数据库迁移、公共协议、依赖或正常 403 / 404 行为。失效回调仍沿原有认证流程执行，原请求回执语义没有改变。

## 回归覆盖

新增和调整的测试确认以下结果。

- 配置列表、项目发现和「我的工单」不会在 401 回调前继续显示旧条目。
- staging 详情不会继续显示名称、稳定 ID 或环境操作区。
- 环境授权读取失效后不再显示成员和确认框。
- 环境授权写入失效后不会留下“按原请求重试”入口。
- 共享 `useAction` 不会留下 uncertain 操作或旧错误提示。
- 成员操作回执查询失效后不会继续显示旧的邀请令牌。

## 实际验证

- `./scripts/check-web.sh` 通过，54 个测试文件、512 项测试、生产构建和 152 个锁定依赖检查通过。
- `./scripts/check-repo.sh` 通过，883 个文件检查通过。
- `git diff --check` 通过。

本批没有启动浏览器人工复核。两个隔离浏览器上下文的指派回执证据仍以[原回归记录](2026-12-20-assignee-retry-regression.md)为准，真人持续使用、独立操作者观察、完整 Golden Path 和真实外部交付链状态均未改变。

## 接续

继续沿正式 Web 入口处理有实际证据的越权展示、草稿丢失、重复写入或主流程阻断。没有新故障证据时，不横向扩展提醒、完整聊天、通用 Timeline 或生产容量。
