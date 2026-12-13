---
title: '移动端在新会话中继续'
slug: '移动端在新会话中继续'
status: testing
created: 2026-09-13
updated: 2026-12-13
external_ids:
  - 'Fartown/orca#266'
---

# 移动端在新会话中继续 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                                                             | 状态             | 说明                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------- |
| 需求     | [requirements/移动端在新会话中继续.md](requirements/移动端在新会话中继续.md)                                                     | ready            | REQ-001~006：claude/codex 续接、只复用已开放能力、桌面行为不变、旧主机兼容、失败可感知、范围限定    |
| 交互     | -                                                                                                                                | not-required     | 以桌面端既有『在新会话中继续』对话框为交互基线，移动端按现有 ActionSheet 范式落地；无独立设计稿     |
| 调研     | [research/移动端「基于当前会话新建对话」的现状与技术链路调研.md](research/移动端「基于当前会话新建对话」的现状与技术链路调研.md) | ready            | 桌面端 continuation 全链路、移动端可复用能力、主机侧投递器与 RPC 白名单；含 2026-09-13 真机验证结论 |
| 方案     | [solutions/移动端续接会话终端通道方案.md](solutions/移动端续接会话终端通道方案.md)                                               | reviewing        | 共享 prompt 内核 + 终端长按入口 + 建终端→等就绪→投递编排；不新增 RPC；含 fork 注册条目与工作包      |
| 测试用例 | -                                                                                                                                | pending-decision | 需求尚未确认，不编写 Test Case                                                                      |

## 2. 决策点记录

### D-007 上游同步的冲突面与解决口径

- 日期：2026-09-13
- 背景：PR #14 共 37 文件 +3436/-306，其中 10 个是上游文件。`fork/integration` 已落后 `origin/main` 175 个提交，下次 `pnpm sync:upstream` 会一次性撞上。按 `origin/main` 近 90 天的改动频次逐个量了冲突概率与误解决后果
- 最终决定：保留当前 seam 结构，但把「必冲突且不能选边」的两处解决配方与「低概率高后果」的两处风险写进本记录；同时把续接 scope 的挂载点从 `use-mobile-session-controller.ts` 移到 `MobileSessionSheets.tsx`，去掉最热非测试文件上的 seam（已落地，seam 9 → 8）
- 原因：改动面最大的两个渲染层再导出反而是冷文件（90 天各 1–2 次），且 `check:fork-features` 的 `mustContain` 能兜住误解决；真正的高频冲突在移动端 session-route 家族与两个 ratchet
- 影响范围：seam 清单、`sync:upstream` 的冲突处理

#### 冲突面清单（origin/main 近 90 天改动次数）

| 文件                                                               | 次数 | 最近      | 冲突性质                                         |
| ------------------------------------------------------------------ | ---- | --------- | ------------------------------------------------ |
| `mobile/src/session/mobile-session-route-parity.test.ts`           | 17   | 33 小时前 | 必冲突，机械                                     |
| ~~`mobile/src/session/use-mobile-session-controller.ts`~~          | 8    | 33 小时前 | **已移除该 seam**，文件恢复与上游逐字一致        |
| `mobile/src/session/mobile-session-route-types.ts`                 | 5    | 7 天前    | 低，仅追加一个可选字段                           |
| `mobile/src/session/mobile-terminal-action-sheet-actions.ts`       | 5    | 6 周前    | 低，仅追加一个可选注入参数                       |
| `mobile/src/session/use-mobile-session-terminal-create-actions.ts` | 4    | 2 天前    | 中，返回类型由 void 改为联合，动到多个 return 点 |
| `mobile/src/terminal/terminal-webview-payload-hash.test.ts`        | 3    | 11 小时前 | 必冲突，**不能选边**                             |
| `mobile/src/session/MobileSessionSheets.tsx`                       | 2    | 10 天前   | 低                                               |
| `src/renderer/src/lib/agent-session-continuation.ts`               | 2    | 4 周前    | 低概率，**高后果**                               |
| `src/renderer/src/lib/agent-session-fork-context.ts`               | 1    | 2 月前    | 低概率，**高后果**                               |
| `mobile/scripts/build-terminal-webview-engine.mjs`                 | 1    | 2 月前    | 低                                               |

#### 两处必须重算、不能选边的 ratchet

两者都没有 `--fix` 或重算脚本，冲突时取任何一边都是错的：

- `mobile/src/terminal/terminal-webview-payload-hash.test.ts`：先 `node mobile/scripts/build-terminal-webview-engine.mjs` 重建产物，再重算 `XTERM_HTML` 的 length 与 sha256 填回。**重算前必须确认打包脚本里 `minifyWhitespace + minifyIdentifiers` 仍在**——若被上游改回 `minify: true`，产物里会重新出现 `(void 0||(i={}))`，xterm 的 DECRQM handler 再次失效。用 `grep -c 'void 0||(i=' mobile/src/terminal/terminal-webview-engine.generated.ts` 校验，应为 0。
- `mobile/src/session/mobile-session-route-parity.test.ts`：跑一次拿实际值重钉 hook 数、字符串数、JSX 数与各文件摘要。

#### 两处低概率高后果的再导出 seam

`src/renderer/src/lib/agent-session-continuation.ts` 与 `agent-session-fork-context.ts` 被掏成 11 行与 8 行的纯再导出。冲突时若取上游那边，会把完整实现原样恢复——编译与测试都会过，但 `src/shared/agent-session-continuation/` 就被孤立成第二份副本，桌面端与移动端的 prompt 从此各自演化。兜底是 `check:fork-features` 检查这两个文件仍包含指向 shared 的 import；解决冲突后务必跑一次。

#### 评估过但未采纳的重组

- **反转 transcript 依赖**（让 prompt builder 收一个已算好的字符串，从而完全不动 `agent-session-fork-context.ts`）：会把 1 个改动文件换成 5 个（3 处 source 构造点 + 2 处调用点），文件数变多、改动性质变碎，不划算。
- **改用 ref 读取新终端句柄**以避免改 `handleCreateTerminal` 的返回类型：隐式耦合且有竞态，正是 review 时特意改成显式返回值要避免的。

#### 关联文档与需求点

- REQ-002、REQ-003

### D-006 Agent History 页不加入口，功能只在终端 tab 长按菜单

- 日期：2026-09-13
- 背景：D-005 把用户对第 4 问的回答理解为『历史页入口应默认存在』并扩成双入口设计；用户随后两次澄清：不理解为何要在历史卡片上改动，并明确『这里不需要加入口，只在长按里加就行了』
- 最终决定：单一入口；D-005 中关于 Agent History 入口纳入第一期的部分作废，其余（两种模式、自动切换）保留；REQ-007 删除
- 原因：用户明确意图；历史页不改任何既有交互
- 影响范围：需求 In/Out of Scope 与 REQ-007；方案回到单一入口、8 个 seam

#### 备选项

- 双入口（终端长按 + 历史卡片图标）
- 单一入口：终端 tab 长按菜单（用户确认）

#### 关联文档与需求点

- 无

### D-005 方案评审结论：Agent History 入口纳入第一期，两种模式都提供，创建后自动切换

- 日期：2026-09-13
- 背景：首版方案把 Agent History 入口列为二期（D-004），把「完整会话记录」模式与「创建后是否切换」列为待确认。用户评审：入口放长按菜单；两种模式都提供、和 PC 一样；自动切换可以；不同意把 Agent History 入口推后——桌面端 AI Vault 行本来就带这个动作，它是同一功能的第二个入口而非附加特性。代码事实：移动端 Agent History 页已有 Resume 在做「直连建终端 → 发送 → 跳到目标工作区」，目标工作区解析、幂等键、卡片禁用态均可复用；唯一差异是历史页拿不到会话页的 handleCreateTerminal
- 最终决定：纳入第一期；D-004 中「Agent History 入口列为二期」失效，其余不变。两种上下文模式第一期都提供；新会话创建后自动切换为当前 tab
- 原因：用户明确要求与 PC 一致；技术上无阻塞，只是编排核心需要把『怎么建终端』抽成注入参数
- 影响范围：新增 REQ-007；REQ-001 补两种模式与自动切换；方案新增 7.7 节与 3 个 agent-history seam；Out of Scope 移除该项

#### 备选项

- 维持二期（缩范围）
- 纳入第一期，编排核心改为创建器可注入，两个入口各接一个薄创建器（用户确认）

#### 关联文档与需求点

- 无

### D-004 第一期范围：claude / codex 终端通道；其余延后

- 日期：2026-09-13
- 背景：用户确认先按 claude 和 codex 做；stdin-after-start 类 agent 的 tui-idle 判定依赖前台进程加静默兜底，本机 kimi 未验证；Agent History 入口与结构化通道各需独立设计
- 最终决定：第一期只做 claude / codex 终端通道；stdin-after-start 类 agent、Agent History 入口、结构化通道列为二期
- 原因：用户明确限定；未验证的就绪判定不进第一期
- 影响范围：REQ-006、Out of Scope

#### 备选项

- 第一期同时覆盖全部 TUI agent
- 第一期只做 claude / codex 终端通道（用户确认）

#### 关联文档与需求点

- 无

### D-003 入口放终端 tab 长按菜单，按源 agent、transcript 路径与主机能力三重门控

- 日期：2026-09-13
- 背景：桌面端入口在终端面板右键菜单与 AI Vault；移动端终端长按菜单现有 5 项动作，由 getMobileTerminalActionSheetActions 集中构造；主机能力门控已有 quickCommandsSupported 范式；移动端没有终端回滚缓冲的回退来源
- 最终决定：方案建议采用第二条，待用户评审确认；显示条件为 agent ∈ {claude, codex} 且 providerSession.transcriptPath 存在 且主机能力含 terminal.prompt-delivery.v1
- 原因：对位桌面端终端右键入口；复用既有动作构造与门控范式；terminal.prompt-delivery.v1 与 waitSubmitMs/提交观测同代引入，可作为主机具备 terminal.wait 与提交观测的代理，避免向旧主机发送会被剥离的字段
- 影响范围：REQ-004、REQ-006；方案模块「入口与门控」

#### 备选项

- 会话头部「⋯」更多菜单
- 终端 tab 长按菜单（方案建议）
- Agent History 卡片

#### 关联文档与需求点

- 无

### D-002 prompt 构建逻辑迁入 src/shared，桌面端原文件改为转发导出

- 日期：2026-09-13
- 背景：buildAgentSessionContinuationPrompt 与 buildBoundedSessionTranscript 是只依赖 shared 类型的纯函数，但物理位置在渲染进程 lib；移动端生产代码从不 import 渲染进程模块，既有共享方式为放 src/shared 或注释标注移植
- 最终决定：方案建议采用第二条，待用户评审确认
- 原因：单一实现才能满足 REQ-001『prompt 与桌面端逐字一致』与 REQ-003『桌面行为不变』；re-export 把上游 seam 收敛为 2 个文件，8 个调用方 import 不变，合并上游时冲突面最小
- 影响范围：REQ-001、REQ-003；fork 注册 seams

#### 备选项

- 移动端移植一份副本并注释 keep in sync
- 迁入 src/shared/agent-session-continuation/，桌面端两个原文件保留为 re-export（方案建议）
- 迁入 shared 并直接改桌面端 8 个调用方的 import

#### 关联文档与需求点

- 无

### D-001 首条 prompt 投递走终端通道：建终端后等就绪再发送

- 日期：2026-09-13
- 背景：移动端要把交接 prompt 送进新会话，主机侧有三条候选：session.tabs.createTerminal 携带 agentPrompt 由主机注入 argv（上限 6000 字符，原子）；建终端后 terminal.wait(tui-idle) 再 terminal.send（无 argv 长度约束，三个方法均在移动端白名单，2026-09-13 真机对 claude/codex 各验证通过）；结构化 agentSession.create 后 agentSession.send（创建不接受首条 prompt，且受 createSupport 限制）
- 最终决定：方案建议采用第二条，待用户评审确认
- 原因：与桌面端 submit-after-ready 语义一致（桌面端同样裸启动后粘贴提交，注释写明多行生成 prompt 不进 shell argv）；交接 prompt 中 lastAssistantMessage 单项上限 8000 字符，agentPrompt 的 6000 上限不够；结构化通道留二期
- 影响范围：REQ-001、REQ-002、REQ-005；方案模块「续接编排」

#### 备选项

- createTerminal + agentPrompt（主机 argv 注入）
- createTerminal → terminal.wait(tui-idle) → terminal.send（方案建议）
- agentSession.create → agentSession.send（结构化）

#### 关联文档与需求点

- 无

## 3. 开发记录

### 2026-12-13 TRAE 续接按评审补测试与文档

- 本轮目标：按 #272 评审补行为测试，需求状态与真机结果对齐，清掉文档里的内部平台名和内网地址
- 完成内容：新增测试：实时状态是 trae 且带 rollout 路径时可续接、源 agent 为 trae，没有路径时按 no-transcript 拒绝；名单去掉 trae 后测试失败。需求 REQ-006 状态改为 trae 主流程已验收，变更记录按时间排序；2026-09 两份运行记录与 journal 里的云真机平台名、内网地址删掉
- 代码或文档变更：分支 feat/mobile-continuation-trae：mobile/src/session-continuation/continuation-source.test.ts、需求、tests/runs 两份记录
- 验证证据：continuation-source.test.ts 8 条通过
- 未解决问题：TC-011 需要改主机环境的几步仍未执行；TC-008 旧主机兼容仍无旧版本主机
- 下一步：#261 合入后改指 fork/integration

### 2026-12-13 更正 TRAE 云真机验证记录的未执行项（评审修复）

- 本轮目标：上一条「TRAE 续接的云真机验证」里的步骤 6、7、8、10 是外部验证脚本的编号，不是 TC-011 的步骤，读者对不上；补一条更正，并把测试功能清单里只写 Codex、Claude 的目标面板改为含 Trae（Fartown/orca#266）
- 完成内容：更正：上一条的步骤编号来自 .docs/trae-agent-parity-ui-validation/2026-12-13/validation-mobile-session-continuation.md（步骤 1–10），不是用例文档。按用例对应，未执行的场景是：从未信任过的新目录里 TRAE 续接到 Trae（TC-011 步骤 5，脚本步骤 6）；主机 PATH 去掉 traecli 后选 Trae（TC-011 步骤 6，脚本步骤 7）；没装 traecli 的 SSH 远端打开面板（TC-011 步骤 8，脚本步骤 10）；普通 zsh、aider 等终端长按没有入口（TC-002，脚本步骤 8，被悬浮齿轮挡住）。已执行并通过的是 TC-011 步骤 1–4 与 7，其中步骤 3、4 只在 SSH 工作区做；步骤 7 的远端归属靠新会话 cwd 与 rollout 路径判断，因本机就是 SSH 主机，ps 分不出（见 .docs/trae-agent-parity-ui-validation/2026-12-13/recheck/mobile/results.md）。测试功能清单 F-02 改为列出主机检测到的 Claude、Codex、Trae，关联 TC-003、TC-011；TC-003 去掉「仅两个目标」的写法
- 代码或文档变更：docs/issue/移动端在新会话中继续/tests/cases/移动端续接会话.md（F-02、TC-003）；本条记录。代码不变
- 验证证据：对照外部脚本 validation-mobile-session-continuation.md 的步骤表与 TC-011 的操作步骤逐条核对编号；check:fork-docs、check:fork-features、check:architecture-policies --base Fartown/main、check:changed --base=b41cbeceb8 全部通过（只改文档，check:changed 跑 2 项）
- 未解决问题：上面四个场景仍未执行；TC-008 旧主机兼容仍无旧版本主机
- 下一步：由测试代理补跑 TC-011 步骤 5、6、8 与 TC-002

### 2026-12-13 TRAE 续接的云真机验证

- 本轮目标：在云真机上验证手机端「在新会话中继续」支持 TRAE 终端（Fartown/orca#266），本机与 SSH 都测
- 完成内容：本机与 SSH 的 TRAE 终端都有入口，目标只有 Claude、Codex、Trae；续到新 TRAE 会话约 4 秒开始处理、只有一条用户消息；完整记录模式下 TRAE 到 Codex 读到 TRAE 的 rollout；Codex 到 TRAE 收到交接并答复；SSH 新会话 cwd 正确
- 代码或文档变更：分支 feat/mobile-continuation-trae
- 验证证据：.docs/trae-agent-parity-ui-validation/2026-12-13/recheck/mobile/results.md（Honor PPG-AN00，Google WebView 151，网页包 id 与本次构建一致）；首轮两台云真机因网络和 WebView 过旧未测成，见 .docs/trae-agent-parity-ui-validation/2026-12-13/names-mobile/results.md
- 未解决问题：TC-011 步骤 6、7、10 需要重启主机或改环境未执行；步骤 8（zsh 终端无入口）在手机上被悬浮齿轮挡住未执行
- 下一步：PR 以 feat/trae-agent-parity 为基准等作者评审，#261 合入后改指 fork/integration

### 2026-12-13 续接名单加入 TRAE CLI

- 本轮目标：手机上的「在新会话中继续」支持 TRAE 终端，与 codex 同等（Fartown/orca#266）
- 完成内容：源会话与目标候选名单加入 trae，判断改为按名单；无可用 agent 的提示列出三者；需求 REQ-006、用例 TC-011 与功能登记的标题同步更新。交付流程、prompt 构建与 RPC 调用不变
- 代码或文档变更：分支 feat/mobile-continuation-trae，叠在 feat/trae-agent-parity（PR #261）上
- 验证证据：功能自带的两组测试通过；真机验证待做，步骤见 .docs/trae-agent-parity-ui-validation/2026-12-13/validation-mobile-session-continuation.md
- 未解决问题：新 TRAE 终端在 terminal.wait tui-idle 下的就绪耗时未实测；运行时依赖 #261 的状态上报与目录预信任
- 下一步：与 #261 合在同一构建里做本机、SSH、手机真机验证，通过后开 PR 关联 #266

### 2026-11-21：上游同步到 fa60d0a566（testing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`，冲突都在第一次），保持手机端「在新会话中继续」的入口、两种模式与投递参数不丢。
- 完成内容：本功能 8 个冲突（UU 5、UD 3）。上游把手机会话拆进 `mobile/src/session/tabs/` 与 `mobile/src/terminal/session/{creation,tab-actions}/`：`mobile-session-route-types.ts`（UD）的类型改用 `mobile/src/session/tabs/mobile-session-tabs.ts`，`mobile-session-terminal-create-request.ts`（UD）移植到 `terminal/session/creation/`；`use-mobile-session-terminal-create-actions.ts` 的结果改由 `options.onCreateResult` 回调上报，删掉只有续接会用、却从不进入的 `createTerminalWithResult` 返回值与结构化分支，host `agent.launch` 的绕行条件从「设了 cwd 或 clientMutationId」改为「设了 onCreateResult」，现有唯一调用方（续接）等价。`MobileSessionSheets.tsx` 为不超过 400 行，fork 改动压成 2 行：在 actions 参数位直接调 `useMobileSessionContinuationActions()`，续接状态与选择表挂在 `MobileSessionSurface.tsx` 的 `<MobileSessionContinuationScope controller={controller}>` 里。桌面 `agent-session-continuation.ts`、`agent-session-fork-context.ts` 随上游搬到 `lib/agent-session/context/` 后重放。上游删掉的 `loadMobileNewTabAgentOptions` 改用 `loadMobileAgentLaunchContext` + `newTabAgentOptionsFrom`，续接会话因此叠加上游新增的服务器智能体策略，与「+ 新标签页」一致；`MOBILE_TUI_AGENT_LABELS` 改用 `mobileTuiAgentLabel`；自有 `terminal-create-feedback.ts` 删除，改用上游等价的 `createMobileSessionTerminalCreateFeedback`；`continuation-prompt.ts` 移植上游对 hermes 的判断。`MobileSessionSheets.test.tsx`、`mobile-terminal-action-sheet-actions.test.ts`、`mobile-web-app-session-terminal-closure.test.mjs` 与桌面 4 个续接相关测试被上游删除，fork 未改过它们，从接缝、tests 与 checks 去掉。`verify-mobile-web-app-bundle.mjs` 随上游搬到 `config/scripts/build/mobile-web-app/`，分块扫描表按重测改为 `['./h/_layout.tsx', 104]`。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 10 条：6 条换路径，`MobileSessionSheets.tsx` 改 mustContain 为 `sessionContinuationActions: useMobileSessionContinuationActions()`，新增 `MobileSessionSurface.tsx` 一条，`verify-mobile-web-app-bundle.mjs` 换路径与数值，退役 `MobileSessionSheets.test.tsx`；`tests` 换成新路径的 `build-mobile-web-app-bundle.test.mjs`；3 条 checks 都只留自有目录或新路径；`dependsOn` 18→21 条（14 条换路径，`transport/types.ts` 拆成两份，补 `terminal/session/creation/` 下两个文件，`telemetry-events.ts` 换成 `telemetry/schemas/telemetry-property-schemas.ts`）。合并后没有本功能的单独修复提交。新棘轮基线未登记本功能条目。
- 验证证据：登记 checks 桌面 1 文件 10 项、手机 7 文件 33 项、手机网页包测试 1 文件 4 项通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；冲突解法见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/report-C-mobile.md`、`phase2-C.tsv`、`decisions.tsv`；手机网页包与类型检查在最终门禁里通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`）。真机抽查（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md`）未覆盖本功能：手机真机、本机与 SSH 都没有在同步后走一次续接。
- 未解决问题：续接现在会叠加上游服务器智能体策略，属行为变化，没有真机确认；桌面侧 4 个续接相关测试随上游删除后，桌面入口只剩 `src/shared/agent-session-continuation` 的单测。
- 下一步：下次手机真机回归按 2026-09-13 的验收流程走一遍续接（两种模式、本机与 SSH 工作区）。

### 2026-10-22：New Tab 测试夹具补齐续接 scope（testing）

- 本轮目标：修复完整 Mobile verify 暴露的既有测试夹具缺口。
- 完成内容：补齐 client、deviceTokenRef、showToast 与 createTerminalWithResult，不发起主机请求。
- 代码或文档变更：MobileSessionSheets.test.tsx 及注册接缝。
- 验证证据：续接与 New Tab 共 8 文件 35 项通过；架构、注册、文档检查通过。
- 未解决问题：远端 CI 与合入未完成；未部署应用。
- 下一步：更新 PR #57，复验完整移动端检查。

### 2026-10-22 显式列出既有投递失败状态

- 本轮目标：消除完整 fork 类型感知门禁发现的穷尽性错误，保持既有反馈行为。
- 完成内容：将原 default 处理的 not-ready / send-rejected 显式列为 case，返回文案、ok 和投递行为不变；本地及 SSH 主机结果仍使用相同映射。
- 代码或文档变更：移动端 outcome 映射、两种 agent 的等价回归、当前记录；与终端日志分支分开提交。
- 验证证据：改前完整 fork type-aware 指向 use-mobile-session-continuation.ts:37；改后完整 fork 的 quality/type-aware/React Doctor 均零新增问题，移动端 7 文件 33 项回归通过，mobile tsc 无错误。该变更只把原默认分支显式列出，不需要重做无变化的 UI/SSH 交互验收。
- 未解决问题：本轮不改变 UI、wire 或续接编排，不代替原功能未完成的整体验收。
- 下一步：验证原返回值等价，独立 PR 合入后重跑日志分支全 fork 门禁。

### 2026-10-06 测试夹具跟上上游类型（testing）

- 本轮目标：让三个续接测试文件重新通过手机端测试类型棘轮（PR #45、#48、#50 的 CI 都因此报红）
- 完成内容：上游收紧了 `AgentStatusEntry`（去掉 `idle` 状态，新增必填的 `updatedAt`、`stateStartedAt`、`paneKey`、`stateHistory`，`providerSession` 必带 `key`）和 `RpcClient`；测试里的状态行改由新的 `continuationAgentStatus` 夹具构造完整对象，交付测试的发送桩补全参数签名，客户端断言注明只经 `sendRequest` 到达主机。生产代码不变
- 代码或文档变更：`mobile/src/session-continuation/continuation-agent-status-fixture.ts`（新增）、`continuation-actions.test.ts`、`continuation-source.test.ts`、`continuation-delivery.test.ts`
- 验证证据：手机端 `check:tests-typecheck` 通过；`src/session-continuation` 5 个文件 30 例通过；手机端 `tsc` 通过
- 未解决问题：无
- 下一步：合入后各 PR 合并 `fork/integration` 重跑 CI

### 2026-10-06 用请求模式守护测试替换整文档哈希钉子（testing）

- 本轮目标：让 PR CI 的手机端测试恢复通过；D-007 所说的「必须重算、不能选边」的 `terminal-webview-payload-hash.test.ts` 已失效
- 完成内容：上游在 #21878 删除了该测试，fork 当时保留了它，但钉住的长度与 sha256 之后再没人更新，fork 构建实际产出 746246 字节（钉的是 734707），CI 一直红，只是被前面的测试类型棘轮挡住没暴露。整文档哈希每次上游改动都会失效，真正需要守住的是「打包产物里没有 `void 0||(i=`」（DECRQM 失效的标志）。删除该钉子，新增 `mobile/src/session-continuation/terminal-engine-request-mode.test.ts` 自动断言这一点，取代 D-007 里的手工 grep
- 代码或文档变更：删除 `mobile/src/terminal/terminal-webview-payload-hash.test.ts`；新增上述测试并登记到功能清单的 tests
- 验证证据：用 fork 的 `build-terminal-webview-engine.mjs` 重建产物后，`void 0||(i=` 计数为 0，新测试通过
- 未解决问题：无
- 下一步：随本次上游同步一起推送

### 2026-10-06 修正续接入口的打开函数类型（testing）

- 本轮目标：修掉合并前就存在、移动端类型检查报出的续接入口类型错误。
- 完成内容：`useMobileSessionContinuationSheet` 把 `openContinuation` 声明成无参函数，实际实现要接收被续接的标签，调用方也会把标签传进去；声明改为 `(tab: MobileContinuationTarget) => void`，运行行为不变。
- 代码或文档变更：`mobile/src/session-continuation/MobileSessionContinuationSheet.tsx`。
- 验证证据：`mobile` 下 `tsc --noEmit` 零错误（修复前唯一的错误即此处），移动端 222 个测试文件 2108 个用例通过。
- 未解决问题：续接仍走上游标注待删的兼容建终端路径。
- 下一步：PR 合入 `fork/integration`。

### 2026-10-06 上游重测路由前缀表后重新登记 fork 实测值（testing）

- 本轮目标：上游在新提交里重新测量了移动端路由前缀表，让基线门禁重新反映 fork 树。
- 完成内容：上游表最后三项为 71、72、74；fork 树实测 70、71、73，与此前记录的续接共享效应一致（clipboard 分块并入 agent-catalog 分块）。表与推导出的资源上限断言（29 条路由 250、30 条路由 260 超出设备上限）按 fork 实测更新，两条基线接缝重新登记。
- 代码或文档变更：`config/scripts/verify-mobile-web-app-bundle.mjs`、`config/scripts/build-mobile-web-app-bundle.test.mjs`、`config/fork-features.jsonc`（提交 `d9232b31ae`）。
- 验证证据：逐前缀测量脚本 `.docs/upstream-sync/2026-10-05/scripts/measure-mobile-route-sweep.mjs` 与真实构建均为 73 个分块；两份包测试 52/52 通过，见 `.docs/upstream-sync/2026-10-05/sync3/`（git 忽略）。
- 未解决问题：续接走上游标注待删的兼容建终端路径，仍待迁移。
- 下一步：随 `fork/integration` 推送。

### 2026-10-06 同步上游 d17351401d：续接建终端适配上游新建终端动作，基线接缝撤下（testing）

- 本轮目标：同步上游后保住移动端续接的建终端与投递，处理上游删除的源码文本测试和过时的包基线。
- 完成内容：上游重写移动端建终端动作，续接改用拆出的 `createTerminalWithResult`（带 `cwd` 或 `clientMutationId` 时不走上游的 agent.launch 新路径，因为续接需要拿回新终端句柄）；`continuation-prompt.ts` 移植上游的 OpenCode sqlite 记录过滤；上游删除 `mobile-session-route-parity.test.ts` 与会话路由模块计数常量，对应接缝撤下；上游的路由前缀基线表已落后于它自己的代码（上游代码实测 73 个脚本、表中记 69，上限 73），fork 树实测 72，未重写上游表，撤下两条基线接缝。
- 代码或文档变更：`mobile/src/session/use-mobile-session-terminal-create-actions.ts`、`mobile/src/session-continuation/use-mobile-session-continuation-scope.ts`、`src/shared/agent-session-continuation/continuation-prompt.ts`、`config/fork-features.jsonc`；新增测试 `mobile/src/session-continuation/continuation-terminal-create.test.ts`；测量脚本 `.docs/upstream-sync/2026-10-05/scripts/measure-mobile-route-sweep.mjs`。
- 验证证据：同步后 `pnpm sync:upstream` 的功能登记门禁、架构门禁（14 个策略集）与 25 条功能检查全部通过（`.docs/upstream-sync/2026-10-05/sync-run3.txt`），`pnpm tc` 通过，暂存的 10259 个代码文件 oxlint 零错误；移动端测试通过，新测试做过反向验证；`build-mobile-web-app-bundle` 与 `verify-mobile-web-app-bundle` 通过（72 个分块，与逐前缀测量一致，同一脚本在纯上游树上测得 73）。
- 未解决问题：续接仍走上游标注待删的兼容路径（`COMPAT(agent.launch.v2)`），上游删除时需把续接迁到能接收 `cwd` 并返回句柄的新路径；移动端 Web 包只剩 1 个脚本余量；`MobileSessionContinuationSheet.tsx:18` 的类型错误在合并前已存在，未在本轮修复。
- 下一步：随 `fork/integration` 推送；单独开分支修类型错误。

### 2026-09-23 重录 mobile web bundle 闭包与分块基线

- 本轮目标：修复续接功能合入后遗留的 mobile web bundle 基线漂移，让 integration packaging gate 对当前代码给出真实判定
- 完成内容：以 fork 的 upstream merge-base `3bb9a4e261` 和当前 integration `ef98278cfc` 分别运行全部 mobile postinstall generator 后重测；session route 从 4211 / 1025 个总计 / 本地模块变为 4226 / 1040，新增 15 个均归属于续接链路；完整 route-prefix sweep 尾部从 63 / 64 / 66 变为 62 / 63 / 65，确认是 `clipboard-text.ts` 与 agent catalog 的 importer set 相同后被 esbuild 合并，不是代码或预算缺失
- 代码或文档变更：`config/scripts/mobile-web-app-session-terminal-closure.test.mjs`、`config/scripts/verify-mobile-web-app-bundle.mjs`、`config/scripts/build-mobile-web-app-bundle.test.mjs`；`config/fork-features.jsonc`、`config/architecture-policies.jsonc`；TC-010 与本轮测试记录
- 验证证据：定向 bundle 套件 2 文件 / 49 测试、续接桌面侧 33 测试、移动侧 34 测试全过；完整 typecheck、changed-code quality、四项 localization、check:fork-features、check:fork-docs、check:architecture-policies 全绿；当前构建 108 个 assets、7,682,447 bytes；脚本 margin 保持 4，设备 manifest 上限保持 256，派生边界按实测从 31 路由顺延到 32 路由
- 未解决问题：无
- 下一步：提交独立 PR，先合回 `fork/integration`，再重跑 integration packaging PR

### 2026-09-13 合入上游同步：两处 ratchet 重算，投递迁到 typed RPC operation

- 本轮目标：把同步后的 `fork/integration`（领先 196 个上游提交）合进本分支，并处理上游新门禁
- 完成内容：合并冲突恰好是 D-007 预判的那两个 ratchet，按记录的配方重算而非选边；上游 #20018 新增「新代码必须走 RpcOperation、且禁止往旧清单里加」的边界测试，把 `continuation-delivery.ts` 从裸 `sendRequest` 迁到 `runRpcOperation`，新增 `continuation-rpc-operations.ts` 声明 `terminal.wait` 与 `terminal.send` 两个 operation
- 代码或文档变更：mobile/src/session-continuation/continuation-rpc-operations.ts（新增）；mobile/src/session-continuation/continuation-delivery.ts；mobile/src/session/mobile-session-route-parity.test.ts；mobile/src/terminal/terminal-webview-payload-hash.test.ts；config/fork-features.jsonc（dependsOn 增删）
- 验证证据：payload-hash 重算为 734707，比上游新基线 730472 多 4235 字节——与此前实测的关闭 minifySyntax 代价完全一致，说明修复与上游改动正确叠加；`grep -c 'void 0||(i=' ...generated.ts` 为 0，DECRQM 缺陷未复活；parity 只有 nested-function 与 runtime-string 两个摘要移动；`pnpm tc` 通过，mobile 571 文件 / 4698 测试全过，feature 注册的桌面 checks 33 测试通过，`check:fork-features`、`check:fork-docs`、`check:architecture-policies`（9 个策略集）全绿
- 未解决问题：上游 #20155 收紧了 `tui-idle` 的判定（名字型标题不再单凭静默就算 idle，需叠加流静默；已知 agent 启动中不再被前台进程证明为 idle），回包形状未变、本功能无需改动，但此前实测的就绪耗时（claude 2312ms / codex 2146ms）是旧语义下的数字，真机复测时应重新采集
- 下一步：推送更新 PR #14

### 2026-09-13 按 D-007 收缩冲突面：续接 scope 改挂在 sheets

- 本轮目标：按 D-007 的量化结论，去掉上游改动最频繁的那个非测试 seam
- 完成内容：`useMobileSessionContinuationScope` 不再插进 `use-mobile-session-controller.ts` 的 Object.assign 链，改为在唯一消费者 `MobileSessionSheets.tsx` 里调用；控制器恢复与 `fork/integration` 逐字一致；`fork-features.jsonc` 与两处架构策略同步摘掉该路径
- 代码或文档变更：mobile/src/session/use-mobile-session-controller.ts（还原）；mobile/src/session/MobileSessionSheets.tsx；mobile/src/session/mobile-session-route-parity.test.ts（重钉基线）；config/fork-features.jsonc；config/architecture-policies.jsonc；docs/issue/移动端在新会话中继续/journal.md
- 验证证据：控制器相对 fork/integration 的 diff 为 0 行；`MobileSessionSheets` 在 `MobileSessionSurface` 根 View 里无条件渲染，hook 生命周期与原挂载点等价；parity 基线只移动 3 处（hook 数 267→266、main-hook 摘要、hook-binding 摘要），其余 15 个摘要未变；`pnpm tc` 通过，mobile 533 文件 / 4371 测试全过；seam 由 9 减至 8
- 未解决问题：无
- 下一步：推送更新 PR #14

### 2026-09-13 补齐失败分支与桌面回归，并把 xterm 打包修复并入本分支

- 本轮目标：把没跑的 case 补完，并按用户要求把终端 WebView 的 xterm 打包修复并进本分支而非单开
- 完成内容：TC-006 用可注入失败的 mock 复现四种失败态；TC-007 用差分回归 + 桌面 dev 构建运行时三方比对完成；新增 TC-009 覆盖新会话首屏渲染并通过；xterm 修复落地为 `build-terminal-webview-engine.mjs` 两行，并在 `fork-features.jsonc` 登记 seam、在 `architecture-policies.jsonc` 两处规则放行
- 代码或文档变更：mobile/scripts/build-terminal-webview-engine.mjs；config/fork-features.jsonc；config/architecture-policies.jsonc；docs/issue/移动端在新会话中继续/tests/cases/移动端续接会话.md；docs/issue/移动端在新会话中继续/tests/runs/2026-09-13-round-3-failure-branches-and-desktop.md；docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md；.docs/mobile-session-continuation-ui-validation/2026-09-13/（desktop 证据与两个比对脚本）
- 验证证据：TC-007 差分 2304 组输入零差异、桌面运行时 prompt 三方 1395/1395/1395 全等；TC-006 四种失败提示正确且失败后不再调用后续 RPC、四次重试复用同一 clientMutationId；TC-009 冷启动后 engine error 与 DROPPED 均为 0 次且首屏实时渲染；check:fork-features、check:fork-docs 通过，check:architecture-policies 只剩两条既有违规
- 未解决问题：TC-008 需要真实旧版本主机，本机只有 1.4.197，作为已接受风险保留
- 下一步：提交本轮改动

### 2026-09-13 真 Orca 主机端到端验收：整条链路跑通，并记录一个上游渲染问题

- 本轮目标：把「移动端触发 → 主机建终端 → agent 被拉起 → 收到 prompt 并按其行事」在真实 Orca 主机上串一遍，补上 mock host 覆盖不到的主机侧行为
- 完成内容：用 `--user-data-dir` 在隔离 profile 上起了一个真 Orca runtime（端口 6770，不动用户正在运行的 app，也不需要退出它），手机配对过去，在真 claude 会话上跑通 focused 与 full 两种模式；发现并归因了投递后新 tab 首屏不刷新的问题
- 代码或文档变更：docs/issue/移动端在新会话中继续/tests/runs/2026-09-13-real-host-round-2.md；docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md；.docs/mobile-session-continuation-ui-validation/2026-09-13/README.md 与 evidence/device/22~32、evidence/prompts/realhost-*、scripts/build-expected-prompt-realhost.ts；.docs/mobile-real-device-testing/云真机真机测试流程.md
- 验证证据：主机为不含本分支任何改动的 Orca 1.4.197 发布版二进制；focused 模式 prompt 1546/1546、full 模式 1434/1434 与共享内核逐字一致（source 字段从主机 agent status 与磁盘 transcript 独立取，非从收到文本反推）；被拉起的新 claude 复述了上一轮停点、核对 git status 与文件内容、判断无遗留工作后停下等指令
- 未解决问题：投递后新 tab 首屏停在启动行。根因已查实并在真机验证修复——移动端终端 WebView 打包的 xterm 里 `InputHandler.requestMode` 被 esbuild 打坏（`target=chrome74` 降级 `||=` 时丢掉只写 `let` 的声明），DECRQM 查询触发 `ReferenceError` 打死渲染器；两行改 `build-terminal-webview-engine.mjs`（`minify` → `minifyWhitespace + minifyIdentifiers`，产物 +0.68%）即修好，但 `check:architecture-policies` 以「非本功能 seam」拒绝在本分支落地，须单独开分支。TC-007 桌面回归需用本分支桌面构建，TC-008 需带 startupCwd 的源会话 + 旧版本主机
- 下一步：按用户决定处理上述独立问题与 TC-007 / TC-008；文档改动待用户确认后提交

### 2026-09-13 云真机真机验收：入口、两种模式与投递参数全部通过

- 本轮目标：在真机上跑通移动端「在新会话中继续」的完整用户路径，并核对投递出去的 prompt 与桌面端是否逐字一致
- 完成内容：云真机小米 15 装 arm64 debug 包 + 本机 Metro 加载本分支代码，连 mock host（PORT=6769，避开用户在跑的 Orca 占用的 6768）；验证长按入口只在 agent 终端出现、面板三行、模式双向切换且每次重开回到 focused、两种模式 prompt 与共享内核输出逐字一致、投递后自动切到新会话 tab；抓到 createTerminal / wait / send 三组真实入参；临时 fixture 已还原
- 代码或文档变更：docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md（六条 REQ 状态按真机结果分级更新）；.docs/mobile-session-continuation-ui-validation/2026-09-13/README.md 与 evidence/device、evidence/prompts、scripts/build-expected-prompt.ts；.docs/mobile-real-device-testing/云真机真机测试流程.md（补续期弹窗坑与 mock host 验证章节）
- 验证证据：full 模式 prompt 1140/1140 字节逐字一致、focused 模式 1252/1252 逐字一致；wait 入参 for=tui-idle timeoutMs=60000；createTerminal 带 cwd=/Users/dev/app/packages/api、clientMutationId=mobile-continuation:surface-claude:*；zsh 终端长按无该入口；截图 evidence/device/13~21；git status 干净
- 未解决问题：桌面端 UI 回归与旧版本主机兼容未实测（REQ-003 / REQ-004 仍为「已实现」）；失败分支（create-failed / not-ready / send-rejected）仅单测覆盖；本轮主机为 mock，主机侧建终端与 tui-idle 真实行为由 2026-09-13 早些时候的 orca CLI 真机探针覆盖
- 下一步：按需补 tests/cases 与 tests/runs；用户批准后推分支并开 PR

### 2026-09-13 代码评审修正

- 本轮目标：按 `/code-review` 的发现与自查结果修正实现，并让每条结论都有核实依据
- 完成内容：补断线保护；去掉对移动端恒为空的提交观测并收窄 delivered 语义；去掉建立在该错误前提上的主机能力门控（连带撤回两个 seam，seam 10→8）；编排改持 client 对象；新增 created-without-handle 终态；忙碌/无连接给出反馈；模式行改为开关语义并删死代码；按源 tab 复用创建幂等键以真正满足 REQ-005
- 代码或文档变更：mobile/src/session-continuation/ 全部 8 个文件与 4 个测试；mobile/src/session/ 的 5 个 seam（其中 2 个撤回）；config/fork-features.jsonc、config/architecture-policies.jsonc；方案变更记录
- 验证证据：核实依据——`terminal-send-method.ts` 的 `useSettledAgentPrompt` 要求 desktop 客户端、`ensureUnsupportedTerminalPromptReceipt` 额外要求编排上下文；`terminal.wait` 自 2026-07-04 起在移动端白名单内；`DirectRpcClient.sendRequest` 是读 `this` 的类方法。测试——移动端 163 文件 1532 项通过（含 parity 基线重取，EFFECT 与 CAPABILITY 回到原始值，反证门控接线已彻底撤回）；桌面端与白名单共 8 文件 38 项通过；pnpm tc、oxlint、check:fork-features、check:fork-docs 通过
- 未解决问题：check:architecture-policies 仍有 2 条既有违规（`orcad-entry.ts`、`electron-builder-config.test.mjs`），在干净的 fork/integration 上同样复现，与本功能无关
- 下一步：云真机（小米）真机验收，并把可复用的真机流程写入 .docs/

### 2026-09-13 实现 WP0–WP4：共享 prompt 内核、门控、入口与投递编排

- 本轮目标：按已批准方案完成移动端「在新会话中继续」的代码实现与门禁验证
- 完成内容：prompt 构建与有界转录迁入 src/shared（桌面端两文件转为转发导出，调用方零改动）；新增 mobile/src/session-continuation（允许集与主机能力门控、源采集、菜单项、面板行、投递编排、文案、controller 适配层）；10 处上游 seam 接线（长按菜单注入、面板挂载、建终端返回 handle 与 cwd、能力探测与状态、tab 类型补 startupCwd、controller 接入、路由 parity 基线并把新门控纳入其 capability 名单）；注册 fork feature、架构策略、上游 diff 预算与 .gitignore 放行
- 代码或文档变更：src/shared/agent-session-continuation/（新增，含 2 个迁入文件与 1 个测试）；mobile/src/session-continuation/（新增 8 个文件，含 4 个测试）；10 个上游 seam 文件（src/renderer/src/lib/ 2 个；mobile/src/session/ 8 个）；config/fork-features.jsonc、config/architecture-policies.jsonc、.gitignore、docs/issue/README.md
- 验证证据：pnpm tc 全量通过；oxlint 无告警；feature checks 桌面 33 项 + 移动 37 项通过；移动端全量 1526 项通过；check:fork-features / check:fork-docs / check:max-lines-ratchet / check:ts-nocheck-ratchet / verify:rpc-params-catalog / 四项 localization 全部通过；REQ-002 三条硬约束逐条核验：mobile-rpc-allowlist.test.ts 未改即过（其正则跨行匹配到新增的 terminal.wait 与 terminal.send）、src/shared/rpc-contract 与 protocol-version.ts 零改动、移动端新代码对 src/renderer 零 import
- 未解决问题：无
- 下一步：真机 UI 验收（WP5）：需构建移动端 App 并按方案 §10 自测场景逐项执行；随后补 tests/cases 与 tests/runs

### 2026-09-13 按用户澄清回滚 Agent History 入口

- 本轮目标：让方案与用户意图一致：只在终端长按菜单加入口
- 完成内容：删除 REQ-007 并把历史页入口写入 Out of Scope；方案撤回 §7.7、可注入创建器、3 个 agent-history seam，恢复单一入口设计；Journal 新增 D-006
- 代码或文档变更：docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md；docs/issue/移动端在新会话中继续/solutions/移动端续接会话终端通道方案.md
- 验证证据：validate_task 阶段校验；方案 Mermaid 图经解析器验证
- 未解决问题：无
- 下一步：用户批准后进入 WP0

### 2026-09-13 撤回历史卡片图标形态的用户询问，按既有范式定为第二内联图标

- 本轮目标：消除方案最后一个开放问题
- 完成内容：历史卡片新动作按卡片既有内联图标范式放在 ▶ 旁；Resume 与展开行为不改；需求未决问题清零
- 代码或文档变更：docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md；docs/issue/移动端在新会话中继续/solutions/移动端续接会话终端通道方案.md
- 验证证据：validate_task 阶段校验
- 未解决问题：无
- 下一步：用户批准方案后进入 WP0：注册 fork feature、切 feat/mobile-session-continuation 工作树

### 2026-09-13 方案评审：吸收四项结论并更新方案

- 本轮目标：根据用户评审更新需求与方案，使第一期与桌面端入口对等
- 完成内容：需求新增 REQ-007、REQ-001 补两种模式与自动切换、四项未决问题关闭；Journal 新增 D-005；方案改为双入口 + 可注入创建器，新增 7.7 Agent History 入口，注册条目与工作包同步
- 代码或文档变更：docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md；docs/issue/移动端在新会话中继续/solutions/移动端续接会话终端通道方案.md
- 验证证据：validate_task 阶段校验；方案 Mermaid 图经解析器验证
- 未解决问题：无
- 下一步：用户确认历史卡片第二内联图标形态；确认后进入 WP0 注册与实现

### 2026-09-13 完成调研、真机验证与首版技术方案

- 本轮目标：回答移动端能否与桌面端一样基于当前会话新建对话，并给出第一期（claude / codex）方案
- 完成内容：代码调研文档（含桌面端全链路、移动端可复用能力、主机侧三套投递器、RPC 白名单、95 个索引文件）；真机验证 claude / codex 各一次建终端→等就绪→投 14 行 prompt 全部跑通；需求 REQ-001~006；决策 D-001~D-004；技术方案进入评审
- 代码或文档变更：docs/issue/移动端在新会话中继续/research/移动端「基于当前会话新建对话」的现状与技术链路调研.md；docs/issue/移动端在新会话中继续/requirements/移动端在新会话中继续.md；docs/issue/移动端在新会话中继续/solutions/移动端续接会话终端通道方案.md；.docs/mobile-session-continuation-ui-validation/2026-09-13/（README、探针脚本、两组证据；git 忽略）
- 验证证据：调研文档结构校验通过；方案与调研文档共 9 张 Mermaid 图经 mermaid 解析器验证；真机：claude wait 2312ms / codex 2146ms 均 satisfied，send 均 accepted 且 stages 含 turn_started，agent 各回复 PROBE-OK ZEBRA
- 未解决问题：无
- 下一步：用户评审方案（入口位置、完整记录模式是否第一期提供、是否自动切到新 tab）；评审通过后 WP0 注册 feature 并在 feat/mobile-session-continuation 工作树实现

## 2026-10-21 上游 orcad 迁移（done）

- 本轮目标：按用户确认迁移 fork 能力，并通过官方同步入口合入上游 `2eae220b2ef`。
- 完成内容：续聊保留工作目录与 provider 身份；适配上游终端创建结果和菜单接口，把 fork 回调放入功能自有模块。
- 代码或文档变更：注册表的接缝、依赖与测试随上游结构迁移；未删除或禁用已注册功能。详见集成分支的 `2026-10-21-orcad上游同步.md` 方案。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-21/evidence/`；四目标类型检查、最终 Web 类型复验、三项本地化、功能注册及全部注册功能回归通过；隐藏 Electron + 真实 SSH 隔离 orcad 验收通过。完整记录见 sync-upstream-gates.log、attachment-grant-matrix.log 与 remaining-feature-checks.log。
- 未解决问题：本轮实现无未解决问题；提交后需从干净 integration 复核架构门禁并观察远端构建。不在本次安装用户应用或升级已有远程服务。
- 下一步：推送通过门禁的 integration，跟踪远端检查；保留当前应用及会话。
