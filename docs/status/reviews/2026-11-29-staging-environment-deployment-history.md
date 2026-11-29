# staging 环境部署历史技术验收

2026-11-29 在 `dev` 基线 `3f2161b` 加本次工作区修改上验证。正式 Web 读取既有 Deployment 和 CI Run，样本由临时 PostgreSQL 中的业务服务生成。[ADR-0064](../../adr/0064-staging-environment-deployment-history.md)

## PostgreSQL 与 HTTPS

- 普通成员在可读空环境看到空页。写入不同终态、同一毫秒的两条记录及另一环境的记录后，以页宽 1 和 2 验证完成时间倒序、同时间 ID 升序、来源构建和末页空游标。页间插入一条更新的记录，原游标仍接续旧边界，刷新后可见新记录。
- 用正式配置命令撤销该成员的记录权，将环境归档后仍可续页、读取 Deployment 与来源 CI Run。随后暂停成员资格，续页和两种详情均返回 404。现有 Environment 和来源 Component 共用 Workspace 成员读权，本轮能实际撤销的读权粒度是 Workspace。
- 验证跨成员、环境及列表种类复用游标返回 400，跨 Workspace、production 和缺失环境返回 404。无会话为 401，POST 为 405。读取响应使用 `private, no-store`，行中只含部署引用、终态、完成时间与构建引用，读取前后领域事件数量相同。[数据库回归用例](../../../server/internal/goldenpath/postgres/environment_deployments_integration_test.go)

## 正式 Web

在回环 HTTPS 和无界面 Chromium 中登录普通成员账号，从工作区首页选择 staging 环境。浏览器验证了以下步骤。

| 操作 | 结果 |
| --- | --- |
| 下一页、上一页 | 首页 25 条，末页 1 条，两页无重复。返回首页后条目及顺序一致。 |
| 打开两种详情、后退及整页刷新 | 部署链接打开对应 Deployment，来源链接打开对应 CI Run。后退后从环境重新进入，整页刷新后重新选择环境，都能取回同一首页。 |
| 撤销记录权 | 在隔离数据库中切换该合成成员的授权状态。成员仍能读到末页并刷新回首页。 |
| 暂停 Workspace 成员资格 | 在首页暂停该合成成员后点击下一页，实际请求返回 404，旧行、部署及构建链接从页面移除。 |

Vitest 另覆盖浏览器恢复事件触发重新读取、丢弃上一页内容、拒绝额外字段与乱序响应。浏览器样本开关为 `RADISHNEXUS_BROWSER_DEPLOYMENT_HISTORY=1`，通过现有回环夹具启动。真实 Jenkins、外部部署执行、原生 BFCache 命中和真人独立使用均未在本批验收。[浏览器夹具](../../../server/internal/goldenpath/postgres/authenticated_web_browser_fixture_test.go) · [页面回归](../../../web/src/workspace/DeliveryConfigurationPanel.test.tsx)

## 复验

```bash
GOFLAGS='-run=^TestEnvironmentDeploymentHistoryHTTPS$ -v -count=1' ./scripts/check-server-postgres.sh
./scripts/check-server-postgres.sh
./scripts/check-server.sh
./scripts/check-web.sh
./scripts/check-repo.sh
```

上述检查通过。Web 的 49 个测试文件共 330 项测试通过，生产构建完成，Vite 仍提示主 JS chunk 超过 500 kB。

## 独立环境页与部署回链

后续切片在 `dev` 基线 `b3b70b0` 加工作区修改上验证。独立页使用现有配置和部署历史接口。Go Web Shell 为环境地址提供 GET / HEAD 入口，对额外的嵌套路径返回 404。[页面约定](../../adr/0064-staging-environment-deployment-history.md) · [Shell 路由回归](../../../server/internal/platform/httptransport/web_app_test.go)

| 回环 HTTPS 浏览器场景 | 实际结果 |
| --- | --- |
| 普通成员从列表进入 staging，然后打开一次 Deployment | 在部署详情点击环境名返回同一环境；用鼠标中键在新标签页打开、整页刷新、浏览器后退和前进也能正确定位。历史首页 25 条。 |
| 仅撤销合成成员的记录权 | 整页刷新后仍能浏览，翻到末页读到剩余 1 条。 |
| 暂停该成员的 Workspace 资格 | 已打开的页面刷新历史收到 404，环境详情和历史链接移除。新标签页直接访问原地址由工作区准入拦截。直接访问 production 环境 ID 的独立页也只显示不可读取。 |
| 合成 owner 从工作台创建新的 staging 环境 | 创建后进入新环境的独立地址，显示环境名、空历史和原授权管理入口。 |

上述场景使用无界面 Chromium、临时 PostgreSQL 与合成账号；权限切换只发生在夹具内。另用组件测试验证已归档 staging 的可读性以及页面恢复时按最新能力移除授权控件。Go 检查、Web 的 49 个文件共 333 项测试、生产构建、依赖和仓库基线检查通过。浏览器后退与前进覆盖正常导航，BFCache 恢复事件另由组件测试覆盖。[Web 路由回归](../../../web/src/App.test.tsx) · [详情与权限回归](../../../web/src/workspace/DeliveryConfigurationPanel.test.tsx)
