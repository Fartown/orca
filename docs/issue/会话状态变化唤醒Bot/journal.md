---
title: '会话状态变化唤醒 Bot'
slug: '会话状态变化唤醒Bot'
status: testing
created: 2026-12-08
updated: 2026-12-08
external_ids: ['Fartown/orca#207']
---

# 会话状态变化唤醒 Bot 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                 | 状态             | 说明                                  |
| -------- | ------------------------------------------------------------------------------------ | ---------------- | ------------------------------------- |
| 需求     | [requirements/会话状态变化唤醒Bot.md](requirements/会话状态变化唤醒Bot.md)           | ready            | REQ-1～REQ-9，含机器归属              |
| 交互     | -                                                                                    | not-required     | 设置页小节沿用现有设置行组件          |
| 调研     | -                                                                                    | not-required     | 复用点见方案第 1 节                   |
| 方案     | [solutions/会话状态变化唤醒Bot技术方案.md](solutions/会话状态变化唤醒Bot技术方案.md) | approved         | 状态机、投递、设置、接缝              |
| 测试用例 | [tests/cases/真实应用验证用例.md](tests/cases/真实应用验证用例.md)                   | ready            | 单测 2 项已通过；真实应用用例尚未执行 |
| 测试记录 | -                                                                                    | pending-decision | 真实应用验证（本机、SSH、配对）还没做 |

## 2. 决策点记录

### D-1 直接订阅状态转变探测器，不复用 TerminalAgentTurnNews

- 日期：2026-12-08
- 背景：`TerminalAgentTurnNews` 是手机推送和连接器共用的「回合新闻」层，自带 1.5 秒静默窗口，并主动跳过聊天视图会话（带 `structuredHost` 的行），因为那类会话另有结构化通道负责提醒人。
- 最终决定：本功能直接订阅 `AgentTransitionDetector.subscribeHostLists`，自己按面板跟踪停留。
- 原因：探测器对终端会话和聊天视图会话的状态行一视同仁地发事件，一个订阅就能覆盖两类会话；本功能需要的是分钟级延迟后重新核对状态与已读标记，用不上 1.5 秒窗口和它的可选分支。
- 影响范围：REQ-1、REQ-2；聊天视图会话不需要另接回合完成订阅。

#### 备选项

- 直接订阅探测器（采纳）
- 复用 `TerminalAgentTurnNews`，再为聊天视图会话另接结构化通道的回合完成订阅

#### 关联文档与需求点

- [方案第 1、2 节](solutions/会话状态变化唤醒Bot技术方案.md)

### D-2 Bot 主目录及其下的工作区一律排除

- 日期：2026-12-08
- 背景：`isBotSpawnedAgent` 把「Bot 主目录里、不向上级汇报的聊天」算作 Bot 自己的聊天，不算 Bot 派出的 agent；而本功能要排除的恰好包含 Bot 自己的聊天。
- 最终决定：只要工作区是某个 Bot 的主目录或在其下（`readBotWorkspacePlace` 不为空）就排除，不再区分是否向上级汇报；向 coordinator 汇报的 worker 另按 `reportsToCoordinator` 排除。
- 原因：Bot 的聊天（包括被通知的那个 Bot 自己）都开在它的主目录里，一条规则同时排除 Bot 自己的聊天和它派出的 agent，也避免 Bot 收到关于自己的通知而循环。
- 影响范围：REQ-3。

#### 备选项

- 主目录及其下一律排除（采纳）
- 用 `isBotSpawnedAgent` 再单独识别 Bot 自己的聊天

#### 关联文档与需求点

- [REQ-3](requirements/会话状态变化唤醒Bot.md)

### D-3 延迟按秒保存

- 日期：2026-12-08
- 背景：默认延迟是 3 分钟和 10 分钟，真实应用验证如果只能按分钟设置，一轮用例要等很久。
- 最终决定：设置里按秒保存（最小 5 秒），界面按分钟显示和输入，CLI 用 `--attention-delay-seconds`、`--finished-delay-seconds`。
- 原因：验证时可以用 20 秒的延迟，用户界面仍是分钟。
- 影响范围：REQ-8。

#### 备选项

- 按秒保存、界面按分钟（采纳）
- 按分钟保存，另加一个只给测试用的环境变量

#### 关联文档与需求点

- [方案第 5 节](solutions/会话状态变化唤醒Bot技术方案.md)

### D-4 runtime 构造函数里的 fork 启动调用收成一个入口

- 日期：2026-12-08
- 背景：`src/main/runtime/orca-runtime.ts` 的有效行数正好是 lint 上限 300 行，再加一行 import 和一行调用就超限。
- 最终决定：新增 fork 共用文件 `src/main/fork-runtime/fork-runtime-startup.ts`，导出 `startForkRuntimeFeatures`，里面依次调用「跨主机项目会话」已有的 `registerProjectClientSessionRelay` 和本功能的安装函数；`orca-runtime.ts` 里原来那两行换成对它的一行 import 和一行调用，行数不变。
- 原因：不为绕开行数上限去改 lint 配置或压缩上游代码；以后别的 fork 功能要在 runtime 启动时挂载，也加在这个入口里，不再占上游文件的行数。
- 影响范围：「跨主机项目会话感知与协作」在 `orca-runtime.ts` 上的接缝登记随之改为两条（`orca-runtime.ts` 里的入口调用、入口文件里的 `registerProjectClientSessionRelay`），行为不变；它的文档没有改动，这条决定只记在这里。

#### 备选项

- fork 启动入口（采纳）
- 把安装调用放到别的上游文件（要新增一个上游接缝）
- 放宽该文件的行数上限

#### 关联文档与需求点

- [方案第 7 节](solutions/会话状态变化唤醒Bot技术方案.md)

## 3. 开发记录

### 2026-12-08 第一版实现

- 本轮目标：实现会话停留唤醒 Bot 的第一版：状态机、投递、设置、RPC、CLI、设置页小节，登记 fork 功能，本地门禁全绿后提 PR。不做真实应用验证。
- 完成内容：纯状态机与通知正文（shared）；观察、排除、投递、设置存储、每 runtime 一个控制器、RPC 方法、安装入口（main）；CLI 三个命令；设置页小节与中英文文案；两类单测；需求、方案、测试用例文档；功能清单与架构策略登记。
- 代码或文档变更：`src/shared/session-status-bot-wake/**`、`src/main/session-status-bot-wake/**`、`src/renderer/src/session-status-bot-wake/**`、`src/cli/session-status-bot-wake/**`、`src/shared/rpc-contract/session-status-bot-wake-params.ts`；接缝见方案第 7 节；`config/fork-features.jsonc`、`config/architecture-policies.jsonc`、`.gitignore`、`docs/issue/README.md`；本目录文档。
- 验证证据：两个单测文件 9 条用例通过（`pnpm exec vitest run --config config/vitest.config.ts src/main/session-status-bot-wake/bot-wake-delivery.test.ts src/shared/session-status-bot-wake/session-stop-notice-rules.test.ts`）；`pnpm tc` 通过；本地化、RPC 参数目录、fork 功能、fork 文档、架构策略门禁的结果见 PR 描述。没有真实应用证据。
- 未解决问题：
  - 真实应用验证（本机、SSH、配对的 Orca Server）一项都没做，用例在 [tests/cases/真实应用验证用例.md](tests/cases/真实应用验证用例.md)。聊天视图会话靠「探测器对带 `structuredHost` 的状态行同样发转变事件」这一代码阅读结论覆盖，没有在真实应用里看到过通知。
  - 跨 runtime 投递不在第一版：会话在配对的服务器上、Bot 在客户端上时不通知。
  - 只靠终端标题判断状态、没有 hook 状态行的 agent 不覆盖。
  - 主 agent 做完但后台子任务还在跑的面板，要等整个面板停下才开始计延迟。
  - 重启后不为重启前的停留补发；改任何设置都会丢弃正在等延迟和等投递的会话。
  - Goal 守卫等由 Orca 自动开出的会话，如果不在 Bot 主目录下也不是 worker，目前会被当成用户的会话。
  - 配对服务器场景下，在客户端窗口里看过会话是否会写回服务器的已读标记，没有核实（用例 P-4）。
  - SSH 主机名取 SSH 目标的显示名，取不到时显示主机 id。
  - 设置页小节在网页客户端不显示；其他语言回退英文。
  - 通知的发送方把列出的会话填进 `senders`，Bot 主聊天里如何显示、Bot 是否会因此把回复当成给这些会话的邮件，没有在真实应用里看过。
- 下一步：由验证方按用例文档做本机、SSH、配对三种场景的真实应用验证并写测试记录；通过后把对应 REQ 改为已实现。
