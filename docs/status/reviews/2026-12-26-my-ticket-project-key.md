---
maintenance: frozen
---

# 2026-12-26 同名项目下的个人待办验收

以 `dev` 的 `c92290f` 为基线。按 [ADR-0069](../../adr/0069-my-ticket-project-key.md) 扩展[个人列表读取](../../../web/src/workspace/my-tickets-api.ts)和[待办链接](../../../web/src/workspace/MyTicketsPage.tsx)。基线已能按权清理条目，本批保留原有的重读、取消和失权处理。

## 回环 HTTPS 对照

在临时副本按锁文件安装 Web 依赖，用[浏览器验收脚本](../../../scripts/run-authenticated-web-browser-fixture.sh)启动一次性 PostgreSQL、Go 和 Caddy。隔离无头 Chrome 从正式登录页进入 Main，以普通成员打开「我的工单」。视口为 390 × 844。

三个项目都叫「服务改造」。east 在工作区可见，west 仅授予当前成员只读权限，hidden 受限且无该成员权限。28 条分配给同一人的待办中，有 27 条可读。每页 25 条，首页与第二页各放一对同标题、同状态、同优先级的工单。

| 场景 | 结果 |
| --- | --- |
| 修改前 | 首页两条「核对上线清单」的整行文字和链接名称相同，第二页两条「复核文档」也相同。每对链接分别指向不同工单。 |
| 修改后 | 首页可按「核对上线清单 · 服务改造 · east」和「核对上线清单 · 服务改造 · west」选择，第二页同样可区分。逐项核对链接可访问名称和工单 ID。可读列表无横向溢出，未返回 hidden 的工单或项目身份。 |
| 打开和返回 | 分别打开首页两条同标题待办，核对详情展示的项目 ID 和「查看项目工单」链接中的项目 ID，返回后仍能区分两条待办。 |
| 续页失败与项目撤权 | 第二页请求注入一次 503，旧链接和分页消失。撤去 west 成员关系后按原游标重试，真实响应为 200，第二页仅余 east 的「复核文档」。刷新首页保留 25 条 east 待办，west 的文字与链接消失。 |
| 恢复与工作区失权 | 恢复 west 只读权限，刷新后两条待办再次可见。再次撤权并派发 focus 事件，首页只剩 east。暂停工作区成员资格后刷新，真实响应为 404，列表、项目标识、链接和分页清空。 |
| 新旧客户端 | 同一成员经 HTTPS 读取不带 include、仅截止日期、仅分类、同时请求两项的四种形状，再分别追加 project_key。八种结果均符合约定，只有请求短标识时才有嵌套的 project.key。 |

首轮在测试库直接准备列表行，缺少详情要求的建单来源。补验时只在临时夹具内通过 Go 的消息、消息建单和指派命令生成全部 28 条工单，核对来源关系后复跑上述场景。权限变化由测试库模拟。浏览器只执行登录和读取，未查询管理目录或逐项加载项目配置。此次不覆盖真人使用、读屏器实测或在线推送撤权。

## 自动化

- `GOPROXY=off ./scripts/check-server.sh` 与 `GOPROXY=off ./scripts/check-server-postgres.sh` 通过。[HTTP 测试](../../../server/internal/platform/httptransport/discovery_test.go)覆盖参数组合、错序、重复、跨路由和异常字段。[集成测试](../../../server/internal/goldenpath/postgres/my_tickets_integration_test.go)核对默认响应与新增字段的游标互用、受限项目撤权和只读恢复。
- [页面测试](../../../web/src/workspace/MyTicketsPage.test.tsx)、[响应测试](../../../web/src/workspace/my-tickets-api.test.ts)与 [Web Shell 测试](../../../web/src/App.test.tsx)共 31 项。更新测试后旧实现有 6 项失败，修复后全部通过。覆盖失权重读与迟到响应、401、404、切换工作区、按原页重试和返回首页。
- 隔离副本的 `./scripts/check-web.sh` 通过格式、静态检查、60 个文件共 581 项测试、类型、构建与依赖检查。
