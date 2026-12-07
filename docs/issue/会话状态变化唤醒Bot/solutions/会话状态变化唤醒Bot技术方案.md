---
title: '会话状态变化唤醒 Bot 技术方案'
document_type: solution
status: approved
created: 2026-12-08
updated: 2026-12-08
---

# 会话状态变化唤醒 Bot 技术方案

## 1. 复用了什么

| 需要的能力          | 复用的现有实现                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 会话状态变化事件    | 每个 runtime 的 `AgentTransitionDetector`（`runtime.agentTransitions.subscribeHostLists`），与手机推送、worker 上报同源 |
| 会话当前状态与内容  | 状态行 `AgentStatusIpcPayload`（`latestRow`）：状态、`stateStartedAt`、最后一问一答、`orcaSessionId`                    |
| 用户是否看过        | 主进程的已读标记 `acknowledgedAgentsByPaneKey`（`activityMarkRegistryForStore`）                                        |
| 排除 Bot 相关会话   | `runtime.readBotWorkspacePlace`、`reportsToCoordinator`、`runtime.isWorkspaceNotificationMuted`、`isHostListAgentPane`  |
| 给 Bot 主聊天发消息 | `runtimeBotChats(runtime).sendToChat(botId, 'owner', text, from)`；Bot 忙时由它排队                                     |
| 会话名与工作区名    | `runtime.orchestrationSenderNames.agentRowNamer()`、`runtime.getWorkspaceLabel`，与 `orca agent list` 显示一致          |
| RPC 与 CLI 注册     | fork 的 lazy RPC 组、CLI handler group 清单                                                                             |

没有复用 `TerminalAgentTurnNews`：它为「立刻提醒人」设计，自带 1.5 秒静默窗口和若干可选分支，并且主动跳过聊天视图会话（`structuredHost` 行）。本功能要的是分钟级延迟后重新核对，且终端与聊天视图都要覆盖，直接订阅探测器更简单。

## 2. 终端会话与聊天视图会话

两类会话的状态行都进同一个 hook 状态存储：聊天视图会话的行由结构化会话主机投影而来，带 `structuredHost` 标记。探测器对两类行一视同仁地发出 `moved` 事件，所以一个订阅就能覆盖两者，不需要另接聊天会话的回合完成通道。

会话 id：终端会话取状态行的 `orcaSessionId`；聊天视图会话的行没有这个字段时，取面板所在标签对应的结构化会话 id。

只靠终端标题判断状态的 agent（没有 hook 状态行）不在覆盖范围内：没有状态行就没有 `stateStartedAt`、最后一问一答和会话 id。

## 3. 状态机

按面板（`paneKey`）跟踪，纯函数在 `src/shared/session-status-bot-wake/session-stop-notice-rules.ts`。栅栏是 `paneKey:stateStartedAt`，一次停留一个。

```mermaid
stateDiagram-v2
  [*] --> 空闲
  空闲 --> 等延迟: 停下（起单次定时器）
  等延迟 --> 空闲: 离开这次停留（取消定时器）
  等延迟 --> 等延迟: 同阶段重新开始（换栅栏并重起定时器）
  等延迟 --> 已通知: 到点且条件都满足
  等延迟 --> 空闲: 到点但条件不满足（丢弃）
  已通知 --> 等延迟: 新的一次停留
  已通知 --> 已通知: 同一栅栏再次出现（忽略）
```

- 停下：`moved` 且转变是等输入、做完或出错；面板未被排除、该触发状态已勾选、该栅栏没通知过。
- 离开这次停留：任何 `moved`（新消息、换工作区、关闭），或 `observed` 且阶段为 working。
- 同阶段重新开始：`observed` 非 working，但状态行的 `stateStartedAt` 变了（例如等授权变成等回答，阶段不变所以没有 `moved`）。
- 到点的条件：状态行还是同一个 `stateStartedAt`、阶段仍停着、已读标记早于它、仍未被排除。
- `seeded`（启动恢复、重连重放的行）既不开始也不结束一次停留。
- 到点时重新读状态行和已读标记，而不是用开始时的快照。
- 已通知的栅栏每个面板只记最近一个，总数上限 2000。

## 4. 投递

`src/main/session-status-bot-wake/bot-wake-delivery.ts`，每个 Bot 一个发件箱，只用单次定时器。

```mermaid
flowchart TD
  A[会话成熟] --> B[放进该 Bot 的发件箱]
  B --> C{已有定时器?}
  C -- 否 --> D[起 30 秒合并定时器]
  C -- 是 --> E[等现有定时器]
  D --> F[定时器到点]
  E --> F
  F --> G{在静默时段内?}
  G -- 是 --> H[定时器改到时段结束]
  H --> F
  G -- 否 --> I{近 60 分钟已发 6 条?}
  I -- 是 --> J[定时器改到最早一条满 60 分钟时]
  J --> F
  I -- 否 --> K[发件箱里的全部会话合成一条发出]
```

正文由 `session-stop-notice-text.ts` 生成：最多逐个列 5 个会话，其余给数量。发送方是 `AgentMessageSource`，`senders` 填列出的会话（有会话 id 的），不冒充用户。投递失败只记日志，不重试。

## 5. 设置、RPC、CLI、界面

- 设置文件：观察方数据目录下的 `session-status-bot-wake.json`，先写临时文件再改名。字段：`enabled`、`botId`、`triggers`、`attentionDelaySeconds`（等输入与出错）、`finishedDelaySeconds`（做完）、`quietHours`。延迟按秒存（界面按分钟显示），方便验证时用短延迟。
- 每个 runtime 一个控制器（`bot-wake-controller.ts`）：启动时读设置；开启且选了 Bot 且有触发状态时才订阅探测器；任何设置变更都先停掉旧的观察（取消全部定时器、清空发件箱）再按新设置启动。
- RPC：`sessionStatusBotWake.get` 返回设置、该 runtime 的 Bot 列表、是否在观察；`sessionStatusBotWake.set` 接受部分字段和 `botName`。队友（共享 agent 的调用方）不可调用。
- CLI：`orca session-status-bot-wake status | enable --bot … | disable`，`enable` 可带 `--triggers`、`--attention-delay-seconds`、`--finished-delay-seconds`、`--quiet-hours`。
- 设置页：「工作流」分组下新增一个小节，用现有的 `SettingsGroup`、`SettingsSwitchRow`、`SettingsRow`、`NumberField`、`Select`。网页客户端不显示这个小节。

## 6. 机器归属与 SSH

逐项归属见需求文档第 4 节。要点：

- 本功能不读写 SSH 主机上的任何文件，不访问任何 `127.0.0.1` 端口，不读环境变量，不新建连接。
- SSH 会话的状态行由 SSH 主机上的 relay 推到客户端，客户端的探测器就能看到，所以客户端这一个观察者覆盖本机和 SSH 两种会话。
- SSH 断开时不产生通知：收不到新的状态行就没有新的停留；在等延迟的会话到点时如果状态行不在了，直接丢弃。
- 配对的 Orca Server：那台服务器有自己的探测器、自己的设置文件和自己的 Bot，用 `--environment` 配置它。A 上的 Bot 收不到 B 上会话的通知（第一版不做）。

## 7. 接缝

| 上游文件                                                                                   | 改动                                                            |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `src/main/runtime/orca-runtime.ts`                                                         | 构造函数里一行，调用 fork 的启动入口 `startForkRuntimeFeatures` |
| `src/main/fork-runtime/fork-runtime-startup.ts`（fork 共用文件）                           | 启动入口里调用本功能的安装函数                                  |
| `src/main/fork-runtime/lazy-fork-rpc-method-groups.ts`                                     | 注册 lazy RPC 组                                                |
| `src/main/runtime/rpc/methods/rpc-method-registry.ts`                                      | 进入完整的 RPC 方法表                                           |
| `src/shared/rpc-contract/rpc-params-catalog.generated.ts`                                  | 生成的参数目录                                                  |
| `src/main/runtime/rpc/callers/teammate-method-classes.json`                                | 两个方法归入队友不可调用一类                                    |
| `src/cli/specs/index.ts`、`src/cli/dispatch/handler-group-manifest.ts`                     | 注册 CLI 命令                                                   |
| `src/renderer/src/components/settings/navigation/settings-navigation-types.ts`             | 小节 id                                                         |
| `src/renderer/src/components/settings/navigation/settings-navigation-workflow-sections.ts` | 导航里列出小节                                                  |
| `src/renderer/src/components/settings/page/settings-page-renderer.tsx`                     | 渲染小节                                                        |
| `src/renderer/src/i18n/locales/en.json`、`zh.json`                                         | 文案                                                            |
| `.gitignore`                                                                               | 放行本目录文档                                                  |

## 8. 测试

只提交两类单测，都调用真实代码、期望值写死：

- `src/shared/session-status-bot-wake/session-stop-notice-rules.test.ts`：同一栅栏至多一条通知；等延迟期间任何离开事件都让到点结果为空；已读标记不早于 `stateStartedAt` 时不发。
- `src/main/session-status-bot-wake/bot-wake-delivery.test.ts`：任意 60 分钟窗口内每个 Bot 的投递数不超过上限，溢出的会话全部出现在后续消息里；静默时段内成熟的会话在时段结束后恰好出现一次。

真实应用验证用例见 [tests/cases/真实应用验证用例.md](../tests/cases/真实应用验证用例.md)。
