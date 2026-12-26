---
maintenance: frozen
---

# 2026-12-26 staging 部署历史、同名环境与详情恢复

基线为 `dev` 的 `0d572a6`。本批只改 Web、测试和文档。读取沿用 [ADR-0011](../../adr/0011-workspace-scoped-deployment-read.md)、[ADR-0014](../../adr/0014-session-scoped-deployment-nexus-view-transport.md) 和 [ADR-0064](../../adr/0064-staging-environment-deployment-history.md)。工作区准入遵循 [ADR-0045](../../adr/0045-membership-lifecycle-and-management-handoff.md)。未改 Go、数据库、公开协议或依赖。

## 修复结果

| 优先级 | 复现条件 | 处理 |
| --- | --- | --- |
| P1 | 切回时会话检查失败，或旧读取迟到 | [Deployment 详情](../../../web/src/nexus-view/DeploymentPage.tsx)在隐藏时取消读取并移除详情、关系、时间线和链接。重新聚焦、可见或持久化页面恢复时重新读取。迟到成功和拒绝均不再生效。 |
| P1 | 恢复成员资格后旧会话读取部署得到 403 | [读取适配器](../../../web/src/nexus-view/api.ts)识别 `workspace_authentication_required`，转到本工作区重认证提示并保留全局登录。普通 403 / 404 隐去对象信息，401 回到登录。 |
| P2 | 同一来源构建有两条环境同名、终态与完成时间相同的部署 | [构建反查](../../../web/src/nexus-view/CIRunTracePanels.tsx)和[讨论追溯](../../../web/src/collaboration/ThreadDelivery.tsx)使用[同一行组件](../../../web/src/nexus-view/DeploymentTraceRow.tsx)，分别用部署 ID、环境名及环境 ID 链接两个对象。 |
| P2 | 环境配置读取 503 后手动恢复，历史仍是早先结果 | [环境详情](../../../web/src/workspace/DeliveryConfigurationPanel.tsx)先核实配置，再允许[历史](../../../web/src/workspace/EnvironmentDeploymentHistory.tsx)按新一轮读取结果加载，核实期间不显示旧行。 |
| 分页 | 在后续页切换标签后回到首页 | 保留当前页面的游标栈，回到原标签时按当前权限重读原页。手动刷新历史、整页重载、新标签和点击环境名重新进入时从首页开始。历史读取短暂失败仍可选择重试原页或返回首页。 |

## 隔离 HTTPS 验收

使用[浏览器夹具](../../../scripts/run-authenticated-web-browser-fixture.sh)的临时副本、Go、Caddy、一次性 PostgreSQL 和两个隔离的无头 Chrome 上下文。合成 owner 使用 390 × 844，普通成员使用 1440 × 900。在临时库中直接预置合成构建、部署、关系、事件与时间线，两个同名 staging 环境分别有 26 条和 1 条记录。浏览器只允许同源读取和测试登录。通过的流程中页面异常、授权及部署写入请求均为零，部署总数保持 27。

- 两个角色均验证首页 25 条、第二页 1 条。聚焦、持久化页面恢复和切回可见状态均重新请求第二页相同 URL。用键盘打开末条部署，核对环境、构建、部署 ID 与时间线，沿来源进入 CI Run，核对两条同名环境记录各自的部署与环境链接。打开另一条部署并回到其环境，实际浏览器后退两次回到构建，沿原环境链接重新进入首页。手动刷新历史也回首页。检查的页面没有横向溢出。
- 成员在第二页遇到配置 503，未提前请求历史。手动恢复后重读原游标。历史 503 后单独撤销记录权，重试原页真实返回 200。归档环境后，成员仍可读部署，owner 可读历史与详情。
- 延迟部署读取时旧内容与链接消失。会话探测断网并且详情返回 503 时只显示失败，手动重试真实返回 200。暂停工作区资格后，在会话探测断网时恢复页面，详情真实返回 404。恢复资格后原登录重试得到工作区重认证 403。owner 仍可读。
- 成员重新登录后恢复读取。再次暂停成员资格并刷新环境历史，真实 404 清除详情和两种链接。恢复资格后原会话读取配置得到同类 403。已恢复合成环境和成员状态。
- 另将真实成功响应延迟至较新的模拟 404 之后，旧详情未恢复。模拟 401 后成员回到登录，独立 owner 仍可读。页面生命周期事件由脚本派发，实际后退另测，未判断浏览器是否命中往返缓存。
- 首轮脚本按独立文本查找包含操作者的时间线来源，后续故障注入误将含游标的完整 URL 当成路径。分别修正定位和 URL 匹配后重跑通过。验收副本的 Web 源码、锁文件、构建产物与工作区匹配。夹具正常退出，容器与卷清单恢复，未发现本轮进程残留。

## 自动化与范围

- [部署恢复测试](../../../web/src/nexus-view/DeploymentRecovery.test.tsx)修复前 9 项失败，修复后连同原有测试共 51 项通过。[环境历史](../../../web/src/workspace/DeliveryConfigurationPanel.test.tsx)、[构建反查](../../../web/src/nexus-view/CIRunPage.test.tsx)与[讨论追溯](../../../web/src/collaboration/ThreadDelivery.test.tsx)复现 7 项失败，修复后共 37 项通过。
- Web 扩展回归 36 个文件 337 项通过。完整 `./scripts/check-web.sh` 通过 72 个文件 809 项测试、Prettier、Oxlint、TypeScript、构建及依赖检查。离线 `./scripts/check-server.sh` 通过 Go 竞态测试、vet、模块整理差异与校验。Python 13 项通过。
- 用临时 Git 索引核对本批 17 个文件，差异、资产与体量检查通过。已有超限的当前状态和 Web README 均缩短。仓库治理检查覆盖 958 个文件，含链接与架构图。
- 讨论内的同名反查由组件测试覆盖。未通过浏览器发起登记、确认部署或操作外部系统。未运行全量 PostgreSQL 集成测试或真人验收。
