# 2026-12-20 Initiative 首片实施与验证

## 目标

按 [ADR-0066](../../adr/0066-initiative-minimum-metadata-and-discovery.md) 实现 Workspace-scoped Initiative 首片。权限冻结为 active Workspace 成员可读列表和摘要，Workspace owner 可创建、编辑元数据和执行状态变化。

## 已实现

- 新增 `radishnexus.initiatives`、`initiative_audit` 和 `initiative_command_receipts` forward-only migration，包含状态、健康度、负责人同 Workspace 约束、active 前置条件、completed 终态时间和 revision。
- 新增 Go `InitiativeService` 与 PostgreSQL store。写入复核当前 Workspace owner、`client_operation_id`、payload digest、revision，并在同一事务写入 receipt、Audit、domain event、Outbox 与 Activity projection。
- 新增 HTTP 列表、详情、创建、元数据更新和独立状态命令。列表与详情重用当前 Workspace admission、CSRF、Origin、严格 JSON 和 cursor 合同。
- 新增 Web Initiative 列表与详情路由。active 成员可只读浏览，owner 可使用创建与编辑入口，列表失败可重试，401 会清理会话，404 会清理当前对象。
- PostgreSQL backup manifest 纳入 Initiative、Audit 和 command receipt。现有 `.nexus` 结构化上下文包保持 Project-scoped，首片明确排除 Workspace-scoped Initiative，避免伪造 Project 归属。

## 已执行验证

```text
cd server && GOCACHE=/tmp/radishnexus-go-cache go test ./...
```

Go 全仓测试通过，包含 Initiative service/store、HTTP、Activity、backuprestore、migration history 和生产 main 路由注册。

```text
cd web && npm run format:check
cd web && npm run lint
cd web && npm run test
cd web && npm run build
./scripts/check-repo.sh
```

Web 58 个测试文件、537 个测试通过。格式检查、lint、生产构建和仓库治理检查通过。

## 证据边界

- 本轮没有启动长驻服务，也没有在正式 HTTPS fixture 上执行 owner 与 active member 的真实浏览器入口验证。自动化测试和构建结果不能替代该项验证。
- 没有增加关系写入、提醒、Attention Item、独立 Initiative Timeline、评论、附件或多人协作。
- 未 push、创建 PR、合入或部署。

## 本地提交

- `8f411fb feat(initiative): 实现 Workspace 首片纵向切片`
- `7e9cc3b fix(web): 分离 Initiative 状态命令`

这些提交只存在本地，未推送。当前分支 ahead 数属于会随后续文档提交变化的工作区状态，不在本记录中固定。
