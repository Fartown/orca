---
title: '会话状态变化唤醒 Bot 技术方案'
document_type: solution
status: approved
created: 2026-12-08
updated: 2026-12-08
---

# 会话状态变化唤醒 Bot 技术方案

## 1. 会话状态从哪里来（代码实证）

第一版方案假设「SSH 主机上的 relay 把状态行推到客户端，客户端的探测器就能看到」。真实应用验证里 SSH 会话 3 次都没通知，读代码确认这个前提不成立：

- 探测器只接本机的 hook 服务。`src/main/startup/runtime-startup/main-process-runtime-service.ts` 第 162 行 `runtime.attachAgentStatusStore(agentHookServer)` 是唯一的接入点；`src/main/runtime/construction/orca-runtime-agent-transitions.ts` 第 50 行创建探测器，第 92 行的注释写明「执行主机观察自己的面板」。
- 现在的 SSH 主机是一台由 Orca 托管的「Orca 服务器」（orcad），在客户端里是一个配对环境。`src/main/runtime/mobile-desktop-relay/mobile-relay-host-descriptions.ts` 第 73 行用 `managedOverSsh` 标出这种环境。它的会话状态存在那台服务器自己的 hook 存储里，不进客户端的探测器。
- `orca agent list` 读的是被调用那个 Orca 自己的列表（`src/main/runtime/rpc/methods/agent-conversations/agent-conversation-methods.ts` 第 36 至 40 行），所以本机 `orca agent list` 看不到 SSH 会话，加 `--environment` 才看得到，与实测一致。
- 客户端得知远程会话变化的现成通道有两条：
  - 渲染端：`createRuntimeClientEventsSync` 对 `getReachableRuntimeEnvironmentIds` 列出的主机逐台订阅 `runtime.clientEvents.subscribe`，收到 `worktreeRowsChanged` / `agentListChanged` 后重读列表（侧边栏的数据来源）。
  - 主进程：`src/main/ipc/runtime-environments/mobile-relay/watch-runtime-environment-changes.ts` 的 `watchRuntimeEnvironmentChanges` 是「主进程自己到一台服务器的事件流，与桌面窗口共用同一条传输」；`runtime-environment-mobile-relay-hosts.ts` 第 245 至 270 行的 `onStatusChanged` 给出连接层的「是否在联系中」判定，第 274 至 289 行的 `watchChanges` 打开事件流。上游用它们给手机转发远程主机的会话行（`mobile-relay-host-rows-announcer.ts`）。

本功能走主进程这条通道。原因：通知的判断、定时和投递都在主进程，没有窗口也要工作；这条通道本身就是共享连接层的一部分，判定和重连都归它。渲染端的 `createRuntimeClientEventsSync` 只存在于渲染进程，主进程里与它对应的就是 `watchRuntimeEnvironmentChanges`。

## 2. 复用了什么

| 需要的能力                 | 复用的现有实现                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 本机会话状态变化           | `AgentTransitionDetector`（`runtime.agentTransitions.subscribeHostLists`），与手机推送、worker 上报同源                |
| 本机会话当前状态与内容     | 状态行 `AgentStatusIpcPayload`（`latestRow`）                                                                          |
| 远程主机清单与是否在联系中 | `describeRelayHosts`（`health === 'available'`，由连接层的状态快照和 SSH 连接状态算出）                                |
| 远程主机的变化通知         | `MobileDesktopRelayHosts.watchChanges`（内部是 `watchRuntimeEnvironmentChanges`）与 `onStatusChanged`                  |
| 远程主机的会话列表         | 那台服务器的 `worktree.ps`，经 `MobileDesktopRelayHosts.call`；参数、超时、回复解析复用 `server-worktree-fetch.ts`     |
| 变化通知的合并             | `createKeyedTrailingEdgeCoalescer`                                                                                     |
| 用户是否看过（本机）       | 主进程的已读标记 `acknowledgedAgentsByPaneKey`                                                                         |
| 排除 Bot 相关会话（本机）  | `runtime.readBotWorkspacePlace`、`reportsToCoordinator`、`runtime.isWorkspaceNotificationMuted`、`isHostListAgentPane` |
| 给 Bot 主聊天发消息        | `runtimeBotChats(runtime).sendToChat(botId, 'owner', text, from)`                                                      |
| 会话名与工作区名（本机）   | `runtime.orchestrationSenderNames.agentRowNamer()`、`runtime.getWorkspaceLabel`                                        |
| 只许所有者修改             | `ownerOnly`（`bots-caller-gates.ts`），与 `bots.create` 相同                                                           |

## 3. 结构

```mermaid
flowchart LR
  subgraph 客户端主进程
    L[本机来源<br/>local-session-stop-source] --> W[计时<br/>session-stop-watch]
    R[远程来源<br/>remote-session-stop-source] --> W
    W -->|到点向来源重读| L
    W -->|到点向来源重读| R
    W --> D[投递<br/>bot-wake-delivery]
    D --> B[本客户端的 Bot 主聊天]
  end
  H[本机 hook 服务] --> L
  S[SSH 主机 / 配对服务器<br/>自己的 Orca 服务器] -- 会话行变化通知 --> R
  R -- 在联系中才读 worktree.ps --> S
```

- 计时器（`session-stop-watch.ts`）不关心会话在哪：来源报告一次停留，它起一个单次定时器；到点时向来源要「现在的状态」，来源答不出（状态行没了、主机不在联系中、读失败）就结束这次停留，不发。
- 远程会话的键是「主机 id + 面板键」，不同主机上相同的面板键不会撞。

## 4. 状态机

纯函数在 `src/shared/session-status-bot-wake/session-stop-notice-rules.ts`。栅栏是「键 + `stateStartedAt`」，一次停留一个。

```mermaid
stateDiagram-v2
  [*] --> 空闲
  空闲 --> 等延迟: 停下（起单次定时器）
  等延迟 --> 空闲: 离开这次停留（取消定时器）
  等延迟 --> 等延迟: 同阶段重新开始（换栅栏并重起定时器）
  等延迟 --> 已通知: 到点且条件都满足
  等延迟 --> 空闲: 到点但条件不满足或读不到（丢弃）
  已通知 --> 等延迟: 新的一次停留
  已通知 --> 已通知: 同一栅栏再次出现（忽略）
```

- 到点的条件：来源现在读到的还是同一个 `stateStartedAt`、阶段仍停着、未读、未被排除。
- `seeded`（启动恢复、重连重放的行）既不开始也不结束一次停留。
- 已通知的栅栏每个键只记最近一个，总数上限 2000。

## 5. 远程主机的观察

`src/main/session-status-bot-wake/remote-session-stop-source.ts`。

```mermaid
sequenceDiagram
  participant C as 连接层
  participant R as 远程来源
  participant S as 远程 Orca 服务器
  C->>R: 主机在联系中（onStatusChanged）
  R->>C: 打开变化通知流（watchChanges）
  C-->>R: 流就绪
  R->>S: worktree.ps（基线，不产生停留）
  S-->>R: 会话行变化通知
  R->>S: worktree.ps（与上次比对，变化交给计时器）
  Note over R: 停留到点
  R->>S: worktree.ps（重读当前状态）
  C-->>R: 流关闭 / 主机不可用
  Note over R: 不再读；到点的停留丢弃；下次联系重新取基线
```

遵守「Remote Host Reads」的方式：

- 只读在联系中的主机：`describeRelayHosts` 给出 `health === 'available'`，并且变化通知流开着、仍是当前传输（`watch.current()`），两者都成立才读。
- 不重连、不重试、不退避：流关闭后什么也不做，等 `onStatusChanged` 报告主机回来才重新打开；一次读失败就放弃这次，等下一次变化通知。
- 恢复联系触发下一次读：流就绪后读一次作为基线。基线里已经停着的会话不算新停留。失联前已在计时的停留，只有服务器报告的仍是同一次停留才继续计时，否则取消。
- 推送优先：只听服务器推来的变化通知，不发布该能力的旧服务器不观察。变化通知合并成最多每 2 秒读一次（持续变化时最多等 5 秒）。
- 失联不等于进程死亡：失联只让停留被丢弃，不产生任何通知。

远程会话的排除：`worktree.ps` 的工作区行带 `bot`（这个工作区在哪个 Bot 之下）和 `botHome`（它就是某个 Bot 的主目录），定义在 `src/shared/worktree/catalog/runtime-worktree-contracts.ts` 第 160 至 163 行，由服务器在 `src/main/runtime/workspaces/process-listing/runtime-worktree-ps-summaries.ts` 第 249 至 292 行按「Bot 主目录，加上谱系里挂在主目录之下的工作区」算出。这与本机排除规则用的 `readBotWorkspacePlace`（`src/main/bots/bot-workspace-place.ts` 第 47 行起）是同一套主目录加谱系的判据。客户端读到任一字段就排除该工作区里的全部会话，另外仍排除 coordinator 派出的 worker。不需要再读 `bots.list`，也不按名字判断。

远程列表给不出的东西见需求文档「已知边界」：没有已读标记、分不出出错与做完、旧版服务器没有 `bot` / `botHome`。

仍走旧 relay 的 SSH 连接：状态行在客户端本机的 hook 存储里，由本机来源覆盖；到点时用 SSH 连接管理器的状态核对，不是「已连接」就不发。

## 6. 投递

`src/main/session-status-bot-wake/bot-wake-delivery.ts`，每个 Bot 一个发件箱，只用单次定时器。

```mermaid
flowchart TD
  A[会话成熟] --> B[按会话键放进发件箱，同一会话只留最新一条]
  B --> F[合并定时器到点]
  F --> G{在静默时段内?}
  G -- 是 --> H[定时器改到时段结束，标记为已推迟]
  H --> F
  G -- 否 --> I{近 60 分钟已送达 6 条?}
  I -- 是 --> J[定时器改到最早一条满 60 分钟时，标记为已推迟]
  J --> F
  I -- 否 --> K{被推迟过?}
  K -- 是 --> L[逐个向来源重读，只留仍然成立的]
  K -- 否 --> M[合成一条发出]
  L --> M
  M --> N{送达?}
  N -- 是 --> O[记一次，写入限速记录文件]
  N -- 否 --> P[只记日志，不计数，不重试]
```

- 正文由 `session-stop-notice-text.ts` 生成。名字类字段截 80 字并去掉换行和控制字符；会话 id 通过 `isOrcaSessionId` 校验、主机 id 只含安全字符时才拼出读取命令。
- 发送方是固定的「会话状态」，不再把被通知的会话列为发送方（避免被当成那些会话发来的邮件，也避免回信回到用户会话里）。
- 限速记录存在 `session-status-bot-wake-sent.json`，启动时读回。

## 7. 设置、RPC、CLI、界面

- 设置文件：客户端数据目录下的 `session-status-bot-wake.json`，先写临时文件再改名。延迟按秒存，界面也按秒显示和输入。
- 控制器（`bot-wake-controller.ts`）：开启且选了 Bot 且有触发状态时才启动两个来源。只有换 Bot 或关闭才停掉重来；延迟、触发状态、静默时段在用到时读当前值。
- RPC：`sessionStatusBotWake.get` 可读；`sessionStatusBotWake.set` 先过 `ownerOnly`。本机 CLI 的调用方身份一律是 agent（`rpc-caller-identity.ts` 第 20 至 22 行），所以 CLI 发起的修改对谁都会被拒绝。因此 CLI 只有 `status` 会发请求；`enable` / `disable` 两个名字保留，但不发任何请求，只提示「启用和修改在设置里做，CLI 只读」并以非零状态退出。修改只在设置页做。`set` 不再接受 `botName`。队友（共享 agent 的调用方）两个方法都不可调用。
- 所选 Bot 被删除后 `get` 的 `watching` 为 false，`status` 说明 Bot 已不存在。
- 设置页：Bot 下拉里有「不选 Bot」，选它同时关闭功能；静默时段的时间输入在失焦或回车时保存。

## 8. 接缝

| 上游文件                                                                                   | 改动                                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `src/main/runtime/orca-runtime.ts`                                                         | 构造函数里一行，调用 fork 的启动入口 `startForkRuntimeFeatures`                 |
| `src/main/fork-runtime/fork-runtime-startup.ts`（fork 共用文件）                           | 启动入口里调用本功能的安装函数                                                  |
| `src/main/startup/runtime-startup/main-process-runtime-launch.ts`                          | 把已创建的配对主机访问对象交给本功能（`provideRemoteSessionHosts(relayHosts)`） |
| `src/main/fork-runtime/lazy-fork-rpc-method-groups.ts`                                     | 注册 lazy RPC 组                                                                |
| `src/main/runtime/rpc/methods/rpc-method-registry.ts`                                      | 进入完整的 RPC 方法表                                                           |
| `src/shared/rpc-contract/rpc-params-catalog.generated.ts`                                  | 生成的参数目录                                                                  |
| `src/main/runtime/rpc/callers/teammate-method-classes.json`                                | 两个方法归入队友不可调用一类                                                    |
| `src/cli/specs/index.ts`、`src/cli/dispatch/handler-group-manifest.ts`                     | 注册 CLI 命令                                                                   |
| `src/renderer/src/components/settings/navigation/settings-navigation-types.ts`             | 小节 id                                                                         |
| `src/renderer/src/components/settings/navigation/settings-navigation-workflow-sections.ts` | 导航里列出小节                                                                  |
| `src/renderer/src/components/settings/page/settings-page-renderer.tsx`                     | 渲染小节                                                                        |
| `src/renderer/src/i18n/locales/en.json`、`zh.json`                                         | 文案                                                                            |
| `.gitignore`                                                                               | 放行本目录文档                                                                  |

为什么需要启动文件那个接缝：访问配对主机的代码会加载 Electron，而 runtime 的依赖图不允许带 Electron（`pnpm check:runtime-electron-ratchet`）。所以由启动代码把对象交进一个不含 Electron 的登记处（`remote-session-hosts.ts`），本功能只按类型引用它。

## 9. 测试

单测都调用真实代码、期望值写死：

- `session-stop-notice-rules.test.ts`：同一栅栏至多一条通知；离开事件让到点结果为空；已读不发。
- `session-stop-notice-text.test.ts`：名字里的换行、控制字符、伪造的读取命令都出不了自己的字段；未通过校验的会话 id 和主机 id 不会拼成命令；跨午夜的静默时段。
- `bot-wake-delivery.test.ts`：每个 Bot 任意 60 分钟不超过上限且不丢会话；被推迟的通知发出前重新核对、同一会话只留一条；失败的投递不计数；重启后限速继续算。
- `remote-session-stop-source.test.ts`：联系上之前就停着的会话不通知、之后停下的通知；到点时主机失联则不读也不发，主机回来后也不补发。

真实应用验证用例见 [tests/cases/真实应用验证用例.md](../tests/cases/真实应用验证用例.md)。

## 10. 工单跟着会话（REQ-13）

### 10.1 为什么不再补一种通知

之前每一轮修的都是「某条通知漏了」：等输入后的答复、30 秒合并窗口、静默时段。工单与会话之间没有机器可读的关系，Orca 只能凭「刚才发生了什么事件」决定要不要说，事件一漏（已读、不是选择框、重启、失联），工单就一直错到 Bot 下次碰巧被叫醒。这一节把判断换成比较两个时间：会话当前状态开始的时间，和工单最后一次被 Bot 或用户写入的时间。状态比工单新，Bot 就该知道。这个判断不依赖事件有没有被看到，所以重启和重连后可以原样再算一遍。

### 10.2 绑定：复用会话链接

Bot 的技能已经要求每张「会话在等你」的单写会话链接（REQ-11）。工单文字里的 `orca_session_id:会话id` 就是绑定，不新增链接类型、不改上游的工单表、不要求 Bot 学新命令，现有未关的工单立即生效。只读 Bot 和用户写的记录；Orca 自己留的行不带会话 id。

```mermaid
flowchart TD
  A[会话状态变化<br/>或启动、重连后的首次列表] --> B{有未关工单<br/>写了这个会话的 id?}
  B -- 没有 --> C[原有规则：未读才通知]
  B -- 有 --> D{回到干活?}
  D -- 是 --> E{工单仍是 等你/等待/普通<br/>且写入早于这次继续<br/>且这次写入后没留过继续行}
  E -- 是 --> F[工单上留一行<br/>发 继续干活 通知]
  D -- 停下 --> G{工单写入早于这次停留<br/>且这次停留没留过停下行}
  G -- 是 --> H[等延迟，不看已读<br/>工单上留一行，发停下通知]
```

### 10.3 结构

| 文件                                                                          | 职责                                                                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/shared/session-status-bot-wake/item-session-follow-rules.ts`             | 纯规则：从工单记录里读出跟的会话 id、工单已知时间、Orca 留言时间；判断哪些工单该知道一次继续或一次停下 |
| `src/main/session-status-bot-wake/item-session-followers.ts`                  | 读客户端工单库里该 Bot 的未关工单，按会话 id 建索引；往工单上写 Orca 留言                              |
| `session-stop-telling.ts`（从 `bot-wake-controller.ts` 拆出的观察与投递部分） | 读会话时附上跟它的工单；停下的判定加「有工单在跟」；回到干活时走工单判定；处理首次列表                 |
| `local-session-stop-source.ts`、`remote-session-stop-source.ts`               | 状态行带上会话 id；启动时恢复的行、重连后首次列表里的行作为「基线」报给控制器                          |

复用上游：`runtime.botItems.existingStore()` 的 `list`、`eventsBefore`、`orcaComment`（Orca 自己在工单上留言的现成入口，不给聊天发信）和 `runtime.botItems.changed`（让打开着的工单页重读）。叫醒 Bot 仍用本功能原有的主聊天投递，合并、限速、静默时段都沿用：停下通知受静默时段约束，继续干活通知不受。

### 10.4 去重为什么放在工单上

「这次状态说过没有」记在工单的 Orca 留言时间里，不另存文件：停下行晚于这次停留的开始，就是说过；继续行晚于工单最后一次写入，就是这一版工单说过。客户端重启、重连、换一台客户端都读同一份记录。留言失败只会多说一次，受每小时 6 条限速约束。

### 10.5 机器归属与失联

工单库在客户端；规则只在客户端跑。远程会话的 id、状态、开始时间来自执行主机的 `worktree.ps` 列表，本来就在读，没有新增请求：回到干活时只有命中工单才多读一次列表来取会话名和最后一问。主机不在联系中时不读；重新联系上后的首次列表才触发补发。

### 10.6 性能

工单索引只在会话状态变化时读，15 秒内复用上一次结果。每次刷新一条 `list`（上限 200 张未关工单）；某张单的记录只在它的 `lastEventId` 变了才重读（上限 300 条）。没有定时器，没有轮询；本功能关闭时不创建。
