---
maintenance: frozen
---

# 2026-12-26 普通成员从工作台发现对象与失权清理

以 `dev` 的 `beca2ab` 对照本次 Web 改动。范围沿 [ADR-0025](../../adr/0025-project-and-channel-discovery.md)、[ADR-0032](../../adr/0032-component-environment-configuration-and-authorization.md) 和 [ADR-0066](../../adr/0066-initiative-minimum-metadata-and-discovery.md)。三个入口原来都能按名称打开对象。本次修复集中在组件目录续页、页面恢复和工作区失权后的清理，未修改服务端、读权或接口。

## 成员路径

在临时副本按锁文件执行 `npm ci`，用 `RADISHNEXUS_BROWSER_INITIATIVE=1 ./scripts/run-authenticated-web-browser-fixture.sh` 启动一次性 PostgreSQL、Go 与 Caddy。只在测试库预置分页数据及调整可见性和成员状态。隔离的无头 Chrome 通过回环 HTTPS 登录，选中 `Main · member`，全程不输入对象 ID。

| 入口 | 浏览器操作与结果 |
| --- | --- |
| 项目与频道 | 翻到第二页，选择 Authentication，看到频道并打开该项目的工单页。该成员在此项目还有 decider 角色 |
| Initiative | 翻到第二页并打开「阶段目标 26」。列表没有创建入口，详情没有写表单 |
| 组件、环境与代码库 | 从软件组件第二页按名称和 key 打开 Authentication Service，读到「组件构建」。390 × 844 视口下组件详情无横向溢出 |

这些读取没有调用成员或团队管理目录，登录以外未发出业务写请求。测试库另有仅凭工作区可见性可读的「工作区项目 1」，账号没有该项目的显式成员关系。

## 对照与复验

1. **续页暂时失败。** 浏览器拦截组件第二页请求并返回 503。原界面上下页均禁用，只能刷新回首页。修复后「返回本层首页」只请求 `limit=25`，「重试本页组件」带原查询和相同的 `after` 读回第二页，随后可打开详情。项目与频道保留[原有分层恢复行为](2026-12-10-workspace-discovery-page-retry.md)。
2. **项目可见性收窄。** 选中「工作区项目 1」，打开组件目录，再将该项目改为 restricted。单独派发 `pageshow` 且 `persisted=true`。原页面只核对 Session，仍显示旧项目的工单入口。修复后项目和组件目录各重读一次，旧项目、频道和项目操作入口清除，其他可读项目及组件仍可见。此处模拟了恢复事件，未验证浏览器实际命中往返缓存。
3. **成员暂停。** 在测试库暂停成员，让组件目录向真实服务发起续页请求。原页面收到 404 后仍保留项目和 Initiative 入口，直到窗口重新聚焦。修复版在续页重试收到真实 404 时即清空同一工作区的入口并复核 Session，随后显示尚未加入工作区，无须重新聚焦。工作区级项目、组件和环境目录共用这一处理。单个项目的频道目录被拒绝时仅清除选择并重读项目列表。

## 自动化与边界

- [工作台测试](../../../web/src/workspace/WorkspaceHome.test.tsx)覆盖工作区目录 403 / 404、请求取消与迟到结果、切换工作区后清空手填 ID。复核暂时失败时保持清空，可手动再核对。
- [应用测试](../../../web/src/App.test.tsx)覆盖复核被聚焦刷新取代且新请求失败时，旧结果不能重新开放入口。切换工作区后，最新复核的 401 仍回到登录页。
- [组件目录测试](../../../web/src/workspace/DeliveryConfigurationPanel.test.tsx)覆盖失败页两种恢复方式、可见性与恢复事件，以及 owner 的创建草稿在临时故障后保留且未写入。
- `./scripts/check-web.sh` 在隔离副本通过，59 个测试文件共 573 项，含格式、静态检查、类型、构建和依赖校验。`GOPROXY=off ./scripts/check-server.sh` 通过。真实数据库和 HTTPS 证据限上面的浏览器场景。

本次为合成账号脚本验收。独立操作者、真人持续使用及完整 Golden Path 仍按原门槛判断。Initiative 写入和双角色验证见[上一批验收](2026-12-26-initiative-https.md)。
