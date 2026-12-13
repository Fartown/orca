---
title: '会话状态变化唤醒 Bot'
slug: '会话状态变化唤醒Bot'
status: testing
created: 2026-12-08
updated: 2026-12-13
external_ids:
  [
    'Fartown/orca#207',
    'Fartown/orca#274',
    'Fartown/orca#217',
    'Fartown/orca#219',
    'Fartown/orca#221',
    'Fartown/orca#222',
    'Fartown/orca#234',
    'Fartown/orca#251',
    'Fartown/orca#268'
  ]
---

# 会话状态变化唤醒 Bot 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                 | 状态             | 说明                                |
| -------- | ------------------------------------------------------------------------------------ | ---------------- | ----------------------------------- |
| 需求     | [requirements/会话状态变化唤醒Bot.md](requirements/会话状态变化唤醒Bot.md)           | ready            | REQ-1～REQ-13，含机器归属与已知边界 |
| 交互     | -                                                                                    | not-required     | 设置页小节沿用现有设置行组件        |
| 调研     | -                                                                                    | not-required     | 会话状态来源的代码实证见方案第 1 节 |
| 方案     | [solutions/会话状态变化唤醒Bot技术方案.md](solutions/会话状态变化唤醒Bot技术方案.md) | approved         | 来源、状态机、远程观察、投递、接缝  |
| 测试用例 | [tests/cases/真实应用验证用例.md](tests/cases/真实应用验证用例.md)                   | ready            | 单测 4 项已通过；真实应用用例待重跑 |
| 测试记录 | -                                                                                    | pending-decision | 第二轮改动后的真实应用验证还没做    |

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
- 最终决定：设置里按秒保存（最小 5 秒），界面也按秒显示和输入。
- 原因：验证时可以用 20 秒的延迟。第一版界面按分钟显示并保留一位小数，实测 20 秒显示成 0.3 分、保存后变成 18 秒，所以界面改成与存储同一单位。
- 影响范围：REQ-8。

#### 备选项

- 按秒保存、界面按秒（采纳）
- 按秒保存、界面按分钟（第一版，已弃用）
- 按分钟保存，另加一个只给测试用的环境变量

#### 关联文档与需求点

- [方案第 7 节](solutions/会话状态变化唤醒Bot技术方案.md)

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

- [方案第 8 节](solutions/会话状态变化唤醒Bot技术方案.md)

### D-5 远程主机的会话在客户端主进程里观察，投递只给本客户端的 Bot

- 日期：2026-12-08
- 背景：第一版假设 SSH 主机上的 relay 会把状态行推到客户端。真实应用验证里 SSH 会话 3 次都没通知。读代码确认：探测器只接本机 hook 服务；现在的 SSH 主机是一台托管的 Orca 服务器，会话状态留在那台服务器上。证据见方案第 1 节。
- 最终决定：客户端主进程对每台在联系中的配对主机（含 SSH 主机的托管服务器）打开上游已有的变化通知流，收到会话行变化通知后读那台主机的 `worktree.ps`，与上次列表比对得出停留。通知只投给本客户端自己的 Bot。原来的「第一版不做跨 runtime 投递」改为「观察跨主机，投递不跨」。
- 原因：判断、计时、投递都在主进程，没有窗口也要工作；主进程这条通道就是共享连接层的一部分，可达性和重连都归它，本功能只跟随它的判定。渲染端的 `createRuntimeClientEventsSync` 只存在于渲染进程，主进程里对应的是 `watchRuntimeEnvironmentChanges`。
- 影响范围：REQ-1、REQ-7；新增接缝 `main-process-runtime-launch.ts`；需求文档新增「已知边界」（远程没有已读标记、分不出出错、排除规则只认 worker、两边都开会各通知一次）。

#### 备选项

- 主进程经配对主机访问对象观察（采纳）
- 渲染端用 `createRuntimeClientEventsSync` 观察，再把结果报给主进程（要多一层渲染端到主进程的协议，没有窗口时不工作）
- 让服务器把通知转投给客户端的 Bot（要改服务器端协议，旧服务器不支持）

#### 关联文档与需求点

- [方案第 1、3、5 节](solutions/会话状态变化唤醒Bot技术方案.md)
- [REQ-1、REQ-7](requirements/会话状态变化唤醒Bot.md)

### D-6 修改设置只允许所有者，CLI 只保留 status

- 日期：2026-12-08
- 背景：评审指出任何 agent 的 CLI 都能改这份设置，agent 可以把通知指向自己造成回路。评审要求参照 `bots.create` 用 `ownerOnly`。
- 最终决定：`sessionStatusBotWake.set` 先过 `ownerOnly`；`get` 不限制。CLI 只有 `status` 会发请求；`enable` / `disable` 两个名字保留但不发请求，只提示去设置里改并以非零状态退出（先是整个删掉，真实应用复验时只报「未知命令」不够明确，于是改成这样）。修改只在设置页做。
- 原因：Orca 把本机 CLI 的调用方一律算作 agent（分不出是用户在终端里敲的还是 agent 敲的），所以加上限制后 CLI 的 `enable` / `disable` 对谁都会被拒绝。对谁都被拒绝的命令不留，所以删掉。为了让「未选 Bot」这个状态仍然可达，设置页的 Bot 下拉加了「不选 Bot」。
- 影响范围：REQ-8；测试用例的准备步骤改为用设置页或预置设置文件。

#### 备选项

- 修改一律所有者专属，删掉 CLI 的修改命令（采纳）
- 修改一律所有者专属，保留会被拒绝的 CLI 命令
- 只放开 CLI 的 `disable`（关闭不会造成回路，但 agent 能关掉所有者的功能）
- 不限制（第一版，已弃用）

#### 关联文档与需求点

- [方案第 7 节](solutions/会话状态变化唤醒Bot技术方案.md)
- [REQ-8](requirements/会话状态变化唤醒Bot.md)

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

### 2026-12-08 第二轮：SSH 与配对服务器的观察重做，评审与实测问题修复

- 本轮目标：修掉独立评审和第一轮真实应用验证发现的问题。最要紧的一条是 SSH 主机上的会话完全不通知。只做实现、单测和门禁，不做真实应用验证。
- 完成内容：
  - 读代码确认第一版的前提不成立（证据见方案第 1 节），改为在客户端主进程里观察每台在联系中的配对主机（含 SSH 主机的托管服务器），通知只投给本客户端的 Bot（D-5）。
  - 计时器改成与来源无关：到点向来源重读当前状态，读不到（状态行没了、主机失联、读失败）就丢弃，不拿旧状态发。恢复联系后的第一次列表只作基线。
  - 投递：被静默时段或限速推迟的通知发出前重新核对；按会话去重；投递失败不计入限速；限速记录写到设置文件旁边，重启后继续算。
  - 通知正文：工作区写成「项目 › 工作区」；名字类字段截断并去掉换行和控制字符；会话 id 和主机 id 校验后才拼读取命令；远程会话的读取命令带 `--environment`。
  - 发送方改为固定的「会话状态」，不再把被通知的会话列为发送方。
  - 定时器回调都包了异常处理，只记日志。
  - 改延迟、触发状态、静默时段不再清空正在计时和待发的会话，只有换 Bot 或关闭才清。
  - 修改设置只允许所有者（D-6）；所选 Bot 被删后 `status` 不再显示在观察。
  - 设置页：延迟按秒显示和输入；Bot 下拉加「不选 Bot」；静默时段的时间在失焦或回车时保存。
  - CLI 报错信息写明收到的值和允许的范围；`status` 列出本机的 Bot。
  - `unrefTimer` 改为功能目录里自带，不再从上游的终端 worker 重启恢复模块导入。
  - 需求、方案、测试用例文档按新行为重写，写明每样东西归哪台机器和已知边界。
- 代码或文档变更：新增 `src/shared/session-status-bot-wake/remote-session-rows.ts`、`src/main/session-status-bot-wake/local-session-stop-source.ts`、`remote-session-stop-source.ts`、`remote-session-hosts.ts`、`unref-timer.ts` 和两个单测文件；改动本功能目录下其余文件；新增上游接缝 `src/main/startup/runtime-startup/main-process-runtime-launch.ts`（一行 import、把已有的对象存成变量后多交一次）；`config/fork-features.jsonc`、`config/architecture-policies.jsonc`、`en.json`、`zh.json`、`docs/issue/README.md`；本目录文档。
- 验证证据：
  - 单测 4 个文件 15 条通过：`pnpm exec vitest run --config config/vitest.config.ts src/main/session-status-bot-wake src/shared/session-status-bot-wake`。
  - `pnpm check:changed`（基准为与 `fork/integration` 的合并基准）、`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies -- --base Fartown/main`、`pnpm check:runtime-electron-ratchet` 的结果见 PR 描述。
  - 没有真实应用证据。远程观察只有用假主机驱动的单测，没有在真实 SSH 主机或配对服务器上跑过。
- 未解决问题：
  - 第二轮的全部改动都没有做真实应用验证，尤其是 SSH 主机和配对服务器上的会话能否通知到客户端的 Bot。
  - 远程会话没有已读标记、分不出出错与做完、排除规则只认 worker；服务器自己也开启时两边各通知一次。这些写在需求文档「已知边界」。
  - 不发布会话行变化通知的旧服务器不观察。
  - 与主机短暂失联期间到点的停留被丢弃，恢复后不补发。
  - 「会话状态」发送方在 Bot 主聊天里实际怎么显示，没有在真实应用里看过。
  - 新建 Bot 的第一条通知被首次运行规则处理、信任弹窗阶段的会话没有会话 id，没有改，记为已知边界。
  - 已在计时的停留沿用起表时的延迟；改延迟只对之后的停留生效。
  - 远程主机上会话行频繁变化时，客户端最多每 2 秒读一次那台主机的完整列表（持续变化时最多等 5 秒），列表很大时的开销没有实测。
- 下一步：由验证方按重写后的用例文档重跑本机、SSH、配对三种场景并写测试记录；确认 D-6 的 CLI 取舍。

### 2026-12-08 第三轮：删掉 CLI 的 enable / disable

- 本轮目标：D-6 的取舍已定，删掉对谁都会被拒绝的两个 CLI 命令，只保留 `status`；同步命令说明和文档。
- 完成内容：CLI 处理器、命令说明、handler group 里只剩 `session-status-bot-wake status`；需求、方案、测试用例里涉及 `enable` / `disable` 的步骤改成设置页或预置设置文件；需求文档「已知边界」补上两条（客户端 Bot 在远程主机上启动的会话不排除；远程变化通知走主进程的 `watchRuntimeEnvironmentChanges`）。
- 代码或文档变更：`src/cli/session-status-bot-wake/bot-wake-cli-handlers.ts`、`bot-wake-command-specs.ts`、`bot-wake-handler-group.ts`；`config/fork-features.jsonc`（去掉不再引用的 CLI 依赖）；本目录文档。
- 验证证据：`pnpm check:changed`、`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies -- --base Fartown/main` 的结果见 PR 描述。没有真实应用证据。
- 未解决问题：第二轮列出的各项不变。RPC `sessionStatusBotWake.set` 仍接受 `botName` 参数，现在没有调用方用它。
- 下一步：真实应用验证。

### 2026-12-08 第四轮：远程主机上的 Bot 会话排除，CLI 提示

- 本轮目标：真实应用复验 30 项里 29 项通过，修剩下两处。一是配对服务器上的 Bot 每回复一次，客户端的 Bot 就收到一条通知，约 5 分钟耗光每小时 6 条的额度；二是敲 `enable` / `disable` 只报未知命令。
- 完成内容：
  - 远程会话行里有可靠判据：`worktree.ps` 的工作区行带 `bot` 和 `botHome`，由那台主机按自己的 Bot 主目录加谱系规则算出（依据见方案第 5 节）。客户端读到任一字段就排除该工作区里的会话，不读 `bots.list`，不按名字判断。
  - `enable` / `disable` 两个名字加回 CLI，但不发任何请求，只提示「启用和修改在设置里做，CLI 只读」并以非零状态退出；旧参数照样接受，敲了也能看到提示。
  - `sessionStatusBotWake.set` 去掉没有调用方的 `botName` 参数。
- 代码或文档变更：`src/shared/session-status-bot-wake/remote-session-rows.ts`、`src/main/session-status-bot-wake/remote-session-stop-source.ts` 及其单测、`bot-wake-controller.ts`、`src/shared/rpc-contract/session-status-bot-wake-params.ts`、`src/shared/session-status-bot-wake/bot-wake-settings.ts`、`src/cli/session-status-bot-wake/` 下三个文件；需求文档的已知边界和 REQ-3、REQ-8，方案第 5、7 节，测试用例 L-17、P-3、新增 P-6。
- 验证证据：单测 4 个文件 16 条通过，新增一条「那台主机上 Bot 的聊天和它之下工作区里的会话不通知，用户自己的会话照常通知」。门禁结果见 PR 描述。没有真实应用证据；CLI 的提示没有实际敲过。
- 未解决问题：没有 `bot` / `botHome` 字段的旧版服务器标不出 Bot 的工作区，它上面 Bot 的会话仍会通知。服务器上 Bot 群聊的主目录不在 `bot` 字段的覆盖范围内，没有核实它在列表里怎么出现。
- 下一步：真实应用复验 P-3、P-6、L-17。

### 2026-12-09 第五轮：提问在会话里答了，也告诉 Bot（REQ-10）

- 本轮目标：用户在会话里直接答了 Bot 已经转成工单的提问，工单却一直挂着（#217）。让 Bot 在答复后几秒内知道，自己关单。
- 完成内容：
  - 新增纯规则 `session-answer-rules.ts`：只记真正送达 Bot 的「等输入」停留；该会话下一次移动若回到干活就算已答复，其他移动（新提问、做完、关闭）只清掉记录。
  - 控制器在停下通知送达后记下这些停留；本机和配对服务器两个来源的每次变化都过一遍规则；已答复的走第二个投递队列：不受静默时段扣留，30 秒合并，每小时最多 6 条，与停下通知分开计数。
  - 配对服务器的变化补上会话现在的阶段（`to`），本机变化本来就带。
  - 新增「已答复」通知正文 `sessionAnsweredNoticeText`。
- 代码或文档变更：新增 `src/shared/session-status-bot-wake/session-answer-rules.ts` 及单测；改 `session-stop-notice-rules.ts`（变化类型加可选的 `to`）、`session-stop-notice-text.ts`、`src/main/session-status-bot-wake/bot-wake-controller.ts`、`remote-session-stop-source.ts`；需求文档加 REQ-10。
- 验证证据：单测 5 个文件 17 条通过（`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/shared/session-status-bot-wake/ src/main/session-status-bot-wake/`）；`pnpm tc:node` 通过。真实应用验证见 PR 描述。
- 未解决问题：客户端重启后不记得之前通知过的停留，重启前问、重启后答的不发；SSH 主机失联期间答复的不补发。两者由 Bot 每天的清点兜底。
- 下一步：真实应用验证 REQ-10 的本机场景。

### 2026-12-09 第六轮：REQ-10 真实应用验证与三处修正

- 本轮目标：真实应用验证 REQ-10，修验证里发现的问题。
- 完成内容：
  - 通知带上会话正在问的问题：停下通知多一行「在问：」，已答复通知的「当时的问题」优先用它。本机和 SSH 会话取状态里的提问原文（复用 `parseAskFromStatus`）；配对服务器的会话列表只有工具名和输入预览，只有权限类提问能带上。
  - 停留在开始发送时就记为告诉过 Bot，发送失败再撤销，所以发送还没结束时的答复不会漏；Bot 拒收的通知不算送达。
  - 查明配对服务器场景第一轮 6 次只过 2 次的原因：机器 1 分钟负载 50 到 107，Bot 聊天的消息库读取进程 10 秒内没起来（日志 `journal SQL reader did not open within 10000 ms`），那段时间对该聊天的所有操作都失败，不是本功能的缺陷。
- 代码或文档变更：新增 `src/shared/session-status-bot-wake/session-stop-question.ts`；改 `session-answer-rules.ts` 及单测、`session-stop-notice-text.ts` 及单测、`remote-session-rows.ts`、`src/main/session-status-bot-wake/bot-wake-controller.ts`、`local-session-stop-source.ts`、`remote-session-stop-source.ts`；`config/fork-features.jsonc` 的依赖加 `src/shared/native-chat/input/native-chat-ask.ts`。
- 验证证据：单测 5 个文件 18 条通过；`pnpm check:changed` 31 项通过。真实应用（隔离实例，证据在 `.docs/session-status-bot-wake-ui-validation/2026-12-09/evidence/`）：本机、静默时段内答复不发、静默时段内照常送达、SSH 主机、配对服务器三次（负载 10 左右，读取命令带 `--environment`）、答复后紧接着新提问、停下通知后 2 到 3 秒答复三次，全部通过；通知里的提问原文与会话记录一致。端到端两次：Bot 开单、用户在会话里答、Bot 收到已答复后评论并关单，没有给会话发消息，从答复到关单 46 秒和 42 秒。
- 未解决问题：配对服务器上用提问工具问的问题，通知里仍是（无）。「发送还没结束时答复」和「Bot 拒收」两条路径只有单测，真实应用里没有构造出来。发送失败不重试，由 Bot 每天的清点兜底。重启后和 SSH 失联期间的答复不补发，同上一轮。
- 下一步：合入后观察一周真实使用。

### 2026-12-09 第七轮：通知带会话链接，点了直接打开会话（REQ-11）

- 本轮目标：用户反馈 Bot 开的「会话在等你」工单点不进会话，看不到它做了什么，没法决定（#219）。让工单和聊天里的会话名可以直接点开那个会话。
- 完成内容：
  - 新增链接格式：Markdown 链接的目标写 `orca_session_id:会话id`，配对服务器上的会话后面带 `@服务器`（id 或名字）。解析和生成放在 `session-link.ts`，id 和服务器名都只接受安全字符。
  - 停下通知里每个能寻址的会话多一行「链接：」，Bot 原样写进工单或聊天即可。
  - 电脑端聊天和工单页的 Markdown 把这种链接画成可点的会话名；点了调用现有的按地址打开（`openOrchestrationDispatch`），由运行会话的主机回答它在哪，聊天视图的会话切标签，终端会话聚焦终端，失败提示沿用现有的。目标里的服务器在本机没配对时单独提示。
- 代码或文档变更：新增 `src/shared/session-status-bot-wake/session-link.ts` 及单测、`src/renderer/src/session-status-bot-wake/session-link-markdown.tsx`；改 `session-stop-notice-text.ts` 及单测；接缝 `src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.tsx`（登记进 `config/fork-features.jsonc` 和 `config/architecture-policies.jsonc`）；中英文案各一条；需求文档加 REQ-11，测试用例加第 6 节。
- 验证证据：单测 4 个文件 12 条通过（`pnpm test src/shared/session-status-bot-wake --maxWorkers=2`）；`pnpm tc:web` 通过。真实应用验证见 PR 描述。
- 未解决问题：手机端不识别这种链接，显示为普通文字。工单弹窗（聊天输入框上方的提问卡片）只显示摘要和选项，链接要点进工单页才看得到。
- 下一步：真实应用验证 K-1 到 K-8。

### 2026-12-09 第八轮：真实应用验证查出的两处缺陷修复与复测（REQ-11）

- 本轮目标：修掉第一轮真实应用验证查出的缺陷并复测。
- 完成内容：
  - Bot 回复和工单说明会先把 `orca_session_id:` 链接改写成文件链接（下划线不算合法协议名，被当成路径），会话链接因此认不出来。改为读取链接原本的写法（`authoredNativeChatLinkUrl`）再识别。
  - 终端里的智能体会话点了提示「此聊天已不在这台主机上」：主机按地址找会话时只查聊天记录。改为先向会话所在主机问 `agent.show`，是终端会话就用 `terminal.resolvePane` 取终端再聚焦，其余仍走原来的按地址打开。
  - SSH 主机上的会话和配对服务器一样由远端来源观察，链接带 `@主机环境 id`；需求和用例的表述按实际改正。
- 代码或文档变更：`src/renderer/src/session-status-bot-wake/session-link-markdown.tsx`；`config/fork-features.jsonc` 的 `dependsOn` 加 5 个上游模块；需求文档和用例 K-5、K-8 的表述。
- 验证证据：`pnpm check:changed --base=fork/integration` 46 项通过，三个 fork 门禁通过。隔离实例复测（`.docs/session-status-bot-wake-ui-validation/2026-12-09/session-link/README.md` 的「复测」一节）：工单页点终端会话、Bot 回复里点聊天会话、SSH 主机的聊天和终端会话、配对服务器会话、会话不存在、服务器没配对、网址与文件链接不变，均通过。
- 未解决问题：
  - Bot 刚回复、文字还在淡入的那条消息里，会话链接和工单链接都点不动，重进聊天后可点。这是上游缺陷，上游 12-06 已修（#58220），下次同步上游后带入；工单页不受影响。
  - 后台隐藏窗口里点本机终端会话的链接，工作区和标签切对了但终端没拿到键盘焦点（SSH 终端正常）；没在可见窗口里复核。
  - 手机端不识别这种链接，显示为普通文字。
- 下一步：合入后随下一个 integration 构建生效。

### 2026-12-09 第九轮：会话链接遗留问题（REQ-11，#221）

- 本轮目标：解决第八轮留下的三处：刚到的回复里链接点不动、本机终端拿不到键盘焦点、提问卡片里看不到会话链接。
- 完成内容：
  - 回复淡入时上游会把这条消息里所有 `span` 的渲染换成逐词淡入，会话链接跟着失效。会话链接改用 `var` 元素承载（清洗规则允许、不被淡入替换），不再套在别的 `span` 渲染外面，接缝也因此更小。上游 12-06 的修复（#58220）同步进来后工单链接也会恢复，本功能不依赖它。
  - 本机终端：本窗口持有那个标签时，走侧栏行同一条激活路径（`activateWorktreeAgentPane`），切过去后键盘焦点落在终端里；其余情况仍按主机回答聚焦。
  - 提问卡片本来就用聊天的 Markdown 渲染提问正文，链接写在提问正文里即可点，不需要改代码；Bot 的技能改为在提问正文开头写会话链接。
- 代码或文档变更：`src/renderer/src/session-status-bot-wake/session-link-markdown.tsx`；接缝 `NativeChatMarkdown.tsx`；`config/fork-features.jsonc` 的 `dependsOn`；用例加 K-9 到 K-11。
- 验证证据：见 PR 描述。
- 未解决问题：手机端点会话链接会被当成文件打开，另行处理（#221）。
- 下一步：手机端识别会话链接。

### 2026-12-09 第十轮：手机端点会话链接打开会话（REQ-11，#222）

- 本轮目标：手机上的聊天、工单页和提问卡片里，会话链接点了打开那个会话；顺带让格式写错的会话链接在电脑和手机上都不再被当成文件。
- 完成内容：
  - 手机的 Markdown 把没有网页协议的链接目标交给文件打开器。聊天 Markdown 的文件打开器前面加一层：目标是会话链接就打开会话，否则照旧打开文件。会话页给自己的聊天提供打开器；工单页画在会话页的组件树之外，由承载它的组件再提供一次。
  - 打开过程复用现有通路：先问运行会话的主机这个会话在哪（`agent.show`），终端里的会话直接跳到它的工作区和面板；聊天视图的会话走手机已有的「打开发信方会话」流程。打不开时用手机已有的提示文案，没有新增文案。
  - 远端：不带 `@` 的链接发给当前工作区所在的主机；带 `@` 的链接只有当前工作区在配对电脑上时才经电脑转给那台主机，规则与工单里打开另一台服务器上的 worker 相同。
  - 写成 `orca_session_id:` 但格式不对的链接：电脑端画成普通文字，手机端点了不做任何事。
- 代码或文档变更：新增 `mobile/src/session-status-bot-wake/MobileSessionLinkScope.tsx`、`open-mobile-session-link.ts`；接缝 `mobile/src/session/native-chat/transcript/message-content/MobileNativeChatMarkdown.tsx`、`mobile/src/session/MobileSessionSurface.tsx`、`mobile/src/session/MobileSessionBotItemsHost.tsx`；改 `src/shared/session-status-bot-wake/session-link.ts`、`src/renderer/src/session-status-bot-wake/session-link-markdown.tsx`；`config/fork-features.jsonc`、`config/architecture-policies.jsonc` 登记手机端路径、接缝和依赖；需求文档 REQ-11、用例 K-8 和 K-12 到 K-15。
- 验证证据：`pnpm check:changed` 44 项、三个 fork 门禁、手机端类型检查通过，手机端测试 277 个文件通过。真实应用验证（隔离实例提供的手机页面包，在无头浏览器里按手机页面操作；证据在 `.docs/session-status-bot-wake-ui-validation/2026-12-09/session-link/retest3/`）：手机聊天里点同工作区和另一工作区的聊天会话、终端会话；工单页的说明、评论、提问卡片里点链接；SSH 主机和配对服务器上的聊天与终端会话；会话不存在、终端已关闭、服务器名不存在时给出提示并停在原处；格式不对的链接点了什么都不发生；网址和文件路径照旧。电脑端格式不对的链接在刚到的回复、重进聊天后、工单页里都是普通文字。
- 验证中发现并已改：电脑到 SSH 主机的连接短暂不可用时（机器负载高，命令行同样失败），手机点终端会话的链接会提示「聊天已不在此主机上」。现在主机联系不上时直接提示暂不可用。
- 未解决问题：无。
- 下一步：合入后随下一个 integration 构建生效；手机页面来自电脑端的页面包，电脑升级后手机即生效。

### 2026-12-10 第十一轮：手机会话页的 fork 包装挪出上游文件（#234）

- 本轮目标：2026-12-10 同步上游时 `mobile/src/session/MobileSessionSurface.tsx` 冲突，原因是 fork 在这个上游文件里用三层 JSX 包住上游组件（续接、附件、会话链接），上游改被包的行就冲突。把接缝改薄，行为不变。
- 完成内容：三层包装移到 fork 文件 `mobile/src/fork-runtime/MobileSessionForkSurface.tsx`，从外面包住上游的会话页；上游的 `MobileSessionSurface.tsx` 还原成与上游一致，上游文件只在 `MobileSessionRouteScreen.tsx` 改一行 import。续接和附件的选择面板是弹层（Modal），挂载位置移到会话页外层不影响显示。
- 代码或文档变更：新增 `mobile/src/fork-runtime/MobileSessionForkSurface.tsx`；`mobile/src/session/MobileSessionRouteScreen.tsx` 改 import；`mobile/src/session/MobileSessionSurface.tsx` 还原；`config/fork-features.jsonc`、`config/architecture-policies.jsonc` 里会话链接、续接、附件三个功能的接缝改登记到这两个文件。
- 验证证据：`check:fork-features`、`check:architecture-policies`、手机端类型检查（6389 个文件）通过；手机网页包构建与体积校验通过。真实页面验证见 `.docs/upstream-sync-ui-validation/2026-12-10/seam/README.md`。
- 未解决问题：无。
- 下一步：合入后随下一个 integration 构建生效。

### 2026-12-11 第十二轮：读取命令支持 Antigravity 会话，静默时段默认关闭（REQ-12、REQ-5，#251）

- 本轮目标：用户反馈 Bot 不管配对主机上的会话。查实观察没有漏报，问题在两处：Antigravity 会话读不了全文，Bot 只能凭 300 字判断；静默时段默认开启，夜里停下的会话到早上才通知。
- 完成内容：
  - `orca agent read` 支持 Antigravity 终端会话。解码复用上游已有的 Antigravity 记录解码器；读取入口原先只放行聊天视图支持的智能体，这里加一条放行。路径只认这个会话自己的记录目录，钩子报的路径对不上会话 id 就不用。
  - 静默时段默认值改为关闭，已保存的设置不变。
- 代码或文档变更：新增 `src/main/session-status-bot-wake/antigravity-session-read.ts` 及测试；接缝 `src/main/runtime/orchestration/workers/transcripts/worker-transcript-read.ts`；`src/shared/session-status-bot-wake/bot-wake-settings.ts` 默认值；`config/fork-features.jsonc`、`config/architecture-policies.jsonc` 登记接缝和依赖；需求文档 REQ-5、REQ-12，用例 L-1 到 L-3。
- 验证证据：见 PR 描述。
- 未解决问题：只存分片记录的会话和 WSL 里的会话读不了；读取结果不带状态。配对服务器要升级后才生效。这条放行同时让协调者读 Antigravity worker 的输出走同一条路径。
- 下一步：合入后随下一个 integration 构建生效；配对服务器升级到同一版本。

### 2026-12-13 第十三轮：有未关工单在跟的会话，状态变了就告诉 Bot（REQ-13，#268）

- 本轮目标：用户反馈 Bot 列的待办很多已经过期、状态总是不对。查实不是偶发：90 张工单里未关的 23 张，过期的集中在没有任何触发条件的「普通」状态；工单是 Bot 被通知时的快照，会话之后的变化有三种不通知（做完后在会话里答复、已读后的停下、重启或失联期间的变化）。
- 完成内容：
  - 工单文字里的会话链接即绑定。被跟的会话回到干活或再次停下，只要状态比工单最后一次写入新，就通知 Bot 并在工单上留一行；停下不再看已读。
  - 启动时恢复的会话行、重连后首次列表里的行按同一规则补一次；去重记在工单的 Orca 留言时间上，重启后仍有效。
  - 通知正文加「工单：#编号」和「用户已看过」。
- 代码或文档变更：新增 `src/shared/session-status-bot-wake/item-session-follow-rules.ts` 及测试、`src/main/session-status-bot-wake/item-session-followers.ts`；`session-stop-telling.ts`（从 `bot-wake-controller.ts` 拆出观察与投递）；改 `local-session-stop-source.ts`、`remote-session-stop-source.ts`、`session-stop-watch.ts`、`session-stop-notice-rules.ts`、`session-stop-notice-text.ts`、`remote-session-rows.ts`；`config/fork-features.jsonc` 登记文件与依赖；需求 REQ-13、方案第 10 节、用例 M-1 到 M-10。没有改上游文件。
- 验证证据：隔离实例真实验证 M-1 到 M-10 全部通过（本机、配对服务器、SSH 主机断开重连），见 `.docs/session-status-bot-wake-ui-validation/2026-12-13/README.md`。继续干活通知实测约 40 秒到（30 秒合并窗口加状态探测），验收写法已改为一分钟内；通知里读不到上一答时不再写「（无）」。
- 未解决问题：会话换了 id 或被关闭后工单跟不上；Orca 不改工单状态，工单的「等你」要等 Bot 处理通知后才变。
- 下一步：合入后随下一个 integration 构建生效；Bot 的技能补上「收到带工单编号的通知就更新那张单」。

### 2026-12-13 第十四轮：用户看过的会话，停满 1 小时没人回才通知（REQ-14，#274）

- 本轮目标：用户反馈「我正在看的对话」也被列进待办，太重复；要求超过 1 小时没有响应的才列。
- 完成内容：
  - 查实来源：远程主机会话的已读标记一直写死为「没看过」（当时主机列表不带标记）；第十三轮让被跟的会话已读也立刻通知。
  - 已读的停留到延迟时不发，停满 1 小时仍在同一次停留上才发；只对等输入、出错和有工单在跟的会话补发。
  - 远程主机的已读标记改为到点时向主机读（上游 12 月已提供各设备共用的 `agentActivity.marks`），读不到按没看过。
- 代码或文档变更：`session-stop-notice-rules.ts`（`SEEN_STOP_DELAY_MS`、到点再看）、`session-stop-watch.ts`（再次计时）、`remote-session-stop-source.ts` 与 `remote-session-rows.ts`（读主机已读标记）、`session-stop-notice-text.ts`（文案）、`session-stop-telling.ts`；`config/fork-features.jsonc` 登记依赖；需求 REQ-14，用例 N-1 到 N-7、M-3 改写。没有改上游文件。
- 验证证据：隔离实例真实验证 N-1 到 N-7、M-3、M-4 全部通过（本机、配对服务器、SSH 主机；等待时长在验证产物里临时改为 120 秒），见 `.docs/session-status-bot-wake-ui-validation/2026-12-13-seen-hour/README.md`。「出错」类停留未单独实测。
- 未解决问题：旧版主机读不到已读标记，仍按没看过通知；1 小时的等待不跨重启。
- 下一步：合入后随下一个 integration 构建生效。
