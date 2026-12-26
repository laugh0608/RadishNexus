---
maintenance: frozen
---

# 2026-12-26 同名项目发现与工单导航验收

对照 `dev` 的 `d1deb45` 和本次 [ADR-0067](../../adr/0067-project-discovery-key.md) 改动。前一批[普通成员入口验收](2026-12-26-member-discovery.md)使用了能按名称识别的项目，本次专门验证名称重复的情形。

## 正式入口对照

临时副本按锁文件运行 `npm ci --ignore-scripts --no-fund --no-audit`，用 [HTTPS 验收脚本](../../../scripts/run-authenticated-web-browser-fixture.sh) 启动一次性 PostgreSQL、Go 和 Caddy。隔离无头 Chrome 通过回环 HTTPS 登录合成账号，仅信任本轮核对过的本地证书。测试库直接预置同名项目、工单与分页数据，账号在 Main 是普通成员，对这些项目均无显式成员关系。

按稳定 ID 排列 27 个合成项目，其中四个均叫「服务改造」。`east`、`west` 在可读首页，`south` 在第二页。另一个同名项目为 restricted，排序在前两个项目之间。其余条目用于填满每页 25 条。验收保留了原场景中的 Authentication 项目。

| 核对项 | 观察结果 |
| --- | --- |
| 旧版 | 首页两个按钮的可访问名称相同，点开第二项的项目配置和工单页仍不显示 key。将该项目改为 restricted 后，刷新配置收到 404，但选中按钮和工单入口仍在 |
| 选中前区分 | 新版在同页显示「服务改造 · east」和「服务改造 · west」。选中前没有逐条读取配置。点 west 后频道区和配置标题都显示 west，工单链接指向原项目 ID |
| 工单与跨页导航 | 在 west 工单页看到「西区任务」，没有「东区任务」。回工作台翻页，可见「服务改造 · south」和旧大写标识 AUTH。点 south 后看到「南区任务」，页标题显示 south |
| 收窄有权项目 | 再次选择 west，打开配置，在测试库改为 restricted。点击「刷新配置」收到真实 404，选择、旧 key 和工单入口均清空。重读后仍有 east 和 Initiative 入口 |
| 受限对象 | 新版项目列表请求均带 `include=key`，频道列表不带该参数。列表响应未出现从一开始就受限的同名项目 ID 或 key。未读成员或团队管理目录，登录以外没有业务写请求 |
| 窄屏 | 390 × 844 视口核对列表、配置及工单页。另用连续 120 个英文字母的项目名和 32 个字母的 key 验证，这三个位置页面横向溢出均为 0 |

## 回归证据

- `GOPROXY=off ./scripts/check-server.sh` 通过竞态测试、vet、模块整理差异和校验。[HTTP 测试](../../../server/internal/platform/httptransport/discovery_test.go)核对默认字段、显式投影、大小写、错误组合、其他对象拒绝和游标一致性。
- `GOPROXY=off ./scripts/check-server-postgres.sh` 通过。[真实数据库测试](../../../server/internal/goldenpath/postgres/discovery_integration_test.go)覆盖同名可读与隐藏项目、归档、撤权、旧游标读取带 key 的续页。普通和带 key 的项目查询均通过原有 25 条页面查询次数上限。
- 隔离副本的 `./scripts/check-web.sh` 通过 59 个文件共 576 项测试、格式、静态检查、类型、构建及依赖校验。[工作台](../../../web/src/workspace/WorkspaceHome.test.tsx)覆盖选中前不预取、链接归属和失权后改选同名项目。[工单页](../../../web/src/workspace/ProjectTicketsPage.test.tsx)覆盖切换到同名项目后迟到响应不覆盖新标题和工单。

本次只验证工作台、项目配置和项目工单入口。项目决策页、「我的工单」及其他跨项目列表的同名识别未纳入本次验收。合成账号脚本也不覆盖独立操作者或真实团队持续使用。
