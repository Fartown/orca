---
title: '手机打开工作区终端身份恢复'
slug: '手机打开工作区终端身份恢复'
status: testing
created: 2026-10-24
updated: 2026-12-27
external_ids: ['STA-3859', 'Fartown/orca#92', 'Fartown/orca#148', 'Fartown/orca#165']
---

# 手机打开工作区终端身份恢复 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                     | 状态         | 说明                                                                              |
| -------- | ---------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------- |
| 需求     | [requirements/手机打开工作区终端身份恢复.md](requirements/手机打开工作区终端身份恢复.md) | ready        | REQ-001 至 REQ-007 待整体验收；REQ-007 补数字 PTY 缓存碰撞                        |
| 交互     | -                                                                                        | not-required | 不新增 UI，也无独立交互事实源                                                     |
| 调研     | [research/手机激活终端认领证据.md](research/手机激活终端认领证据.md)                     | ready        | 现场、受控实验、上游历史及证据限制                                                |
| 方案     | [solutions/手机工作区原终端身份恢复方案.md](solutions/手机工作区原终端身份恢复方案.md)   | approved     | 最终窄版源码经指定 Claude 代码 review APPROVE；仅代表本次 slice，不是全量产品验收 |
| 测试用例 | [tests/cases/手机终端原身份恢复.md](tests/cases/手机终端原身份恢复.md)                   | ready        | 包含 TC-022 数字恢复；执行结果在本 Journal 与 ignored 原始证据中分开记录          |

## 2. 决策点记录

### D-001 先登记设计阶段边界

- 日期：2026-10-24
- 背景：手机打开工作区触发空终端已完成本机受控调查；完整修复与 SSH 尚未验证。
- 备选项：直接登记产品实现文件；先登记需求、调研和评审方案。
- 最终决定：本轮先做文档阶段 Fork 登记，在独立 `feat/mobile-terminal-surface-recovery` worktree 评审方案。
- 原因：尚未确认最终模块接线，不能虚构 owned 源码、seams、测试或声称 REQ 已实现。
- 影响范围：REQ-001 至 REQ-006；实施时按方案扩展 registry、scope 和检查。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[证据](research/手机激活终端认领证据.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)。

### D-002 保留后台呈现语义并按宿主三态认领

- 日期：2026-10-24
- 背景：首轮 Claude 评审指出后台创建和唤醒投影不应混同，执行主机已退出与暂不可验证也不能混同；静态审计发现窗口会话成员关系还需收敛验证。
- 备选项：创建时即时显示标签或将所有认领失败都视作退出；保留后台创建语义并在后续 wake/显示时恢复原身份，按宿主活性结论分流。
- 最终决定：保留后台创建不即时桌面 reveal；后续投影使用原 tab/leaf。`live` 严格认领，`unverifiable`、关闭和冲突不 fresh，只有原执行主机正向确认 `exited` 且 surface 有效时交回原有恢复。主进程 durable 成员关系先于 renderer 投影，收敛路径待实施验证。
- 原因：受控实验仅证明 `terminal.create` 的后台语义，不能替代完整 `terminal.createAgentSession`；失联不是退出证据；renderer 单方面保存新成员无法代替 host binding。
- 影响范围：REQ-001 至 REQ-006；完整配对入口 V11 和恢复后持久化 V12 仍待验证。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[证据](research/手机激活终端认领证据.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)。

### D-003 设计批准不授权产品实施

- 日期：2026-10-24
- 背景：指定 Claude 第三轮定向复核给出 APPROVE，剩余非阻断 P2-7 指向首次接回 remount 的标记转交；全部验证仍为设计与源码阅读。
- 备选项：将设计批准视为实施和验收完成；仅结束方案评审并等待后续实施确认。
- 最终决定：方案标 `approved`，整体任务保持 `designing`，REQ-001 至 REQ-006 全部待实现；把 P2-7 同身份 remount 转交规则及 V08 验证写入设计，实施待用户后续确认。
- 原因：第三轮未运行单测、真机或 SSH 验证，且只定向复核第二轮剩余问题；设计批准不能替代产品修复或用户实施授权。
- 影响范围：REQ-006、W2、V08；当前不新增产品代码或正式测试。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[证据](research/手机激活终端认领证据.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)。

### D-004 撤回旧方案批准并重评技术路径

- 日期：2026-10-24
- 背景：指定 Claude 在第三轮批准后发出新消息撤回 APPROVE；上游 `79b87c4f7c` 三组本机对照显示单文件实验补丁可在该场景恢复原身份，而现行 SSH 唤醒路由与旧方案的覆盖假设不符。
- 备选项：继续按旧 10 处接缝方案推进；暂止旧方案，以新证据重新形成单文件方向并复核。
- 最终决定：旧方案降为 `draft` 并停止按其 10 处接缝推进，整体保持 `designing`，六项 REQ 全部待实现；单文件方向与 SSH 范围待新稿和独立复核，本轮不把实验补丁视为可发布实现或实施授权。
- 原因：设计批准已被原评审人明确撤回；三组结果仅是本机受控对照，SSH 仍是代码核查未实测，不能据此完成原需求。
- 影响范围：REQ-001 至 REQ-006、技术方案与后续验证矩阵；既往 D-001 至 D-003 保留为当时决策及历史记录，由本决策更新当前状态。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[证据](research/手机激活终端认领证据.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)。

### D-005 收缩为原身份兜底并进入实施

- 日期：2026-10-24
- 背景：用户明确授权推进到实际验证、代码 review 与 PR；上游单文件对照支持原身份方向，但调用方和关闭竞态反证不支持“全局只改一个文件”的保证。
- 备选项：继续已撤回的 10 文件路线；直接照搬仍带随机 fallback 的实验补丁；用 owned 策略与一个上游产品接缝完成原身份止血，并按实证决定是否扩边界。
- 最终决定：实施临时修复，新增 `src/renderer/src/mobile-terminal-surface-recovery/` 策略和测试，在 `worktree-agent-live-surface-adoption.ts` 一个产品接缝删除随机兜底；更新旧 gate 测试断言。REQ-006 限于本次 adoption 失败，通用连接 unknown 另列后续。默认不加 RPC/IPC、不启用布局 owner 暗开关；边界实测失败时仅增加必要接缝并重新评审。
- 原因：保留上游 stable pane 与现有激活行为，避免把 desktop `empty` seed 误当成 adoption 失败，也避免把本机单场景对照当作 SSH 验收。
- 影响范围：REQ-001 至 REQ-006；当前整体 `implementing`、方案 `reviewing`、正式 Test Case `draft`，全部 REQ 先保持待实现；实现结果和实际验证另记录。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[证据](research/手机激活终端认领证据.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)、[用例](tests/cases/手机终端原身份恢复.md)。

### D-006 保留非目标路径的上游 fallback

- 日期：2026-10-25
- 背景：指定 Claude 代码 review 给出 REQUEST_CHANGES；其 daemon 上游实测证明随机标签 fallback 可以 `isReattach:true` 接回同一 live PTY，无新增进程。此前“非目标全部 decline”会把原 agent 藏起来。
- 备选项：维持统一 decline；只新增 recorded tab 完全缺失时的原身份分支，其余保持上游 fallback。
- 最终决定：采用后者；REQ-006 限定新原身份分支不引入第二 writer，原 `bindToRecordedSurface` 先行，无 recorded、占用、原 leaf 缺失、跨工作区等仍按上游随机 fallback。numeric 本地 PTY 在这些非目标情形下可能继续留下空 shell，明确记为残留与后续范围。
- 原因：保留 daemon 的实测可用接回，不把本机 numeric 缺陷扩成所有 provider 的回归。关闭镜像迟到和跨轮多 leaf 尚需验证，不能提前宣称解决。
- 影响范围：REQ-006、临时方案、TC-003/004/005 及相关测试；整体 `testing`、方案 `reviewing`，全部 REQ 的实际验收状态待证据。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[调研](research/手机激活终端认领证据.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)、[用例](tests/cases/手机终端原身份恢复.md)。

### D-007 批准窄版代码评审并按用例范围结案

- 日期：2026-10-25
- 背景：Claude 第二轮解决阻断 P1，最终防御复核对四个源码文件的哈希一致快照给出 APPROVE（0 P0、0 P1）；本地和 SSH runtime 已有窄版执行证据，但多 leaf numeric、legacy relay、mixed peer 与 list→bind 微竞态未全量验收。
- 备选项：将局部证据升级为六项 REQ 全面完成；只批准当前有效 recorded、缺 tab、单 leaf slice，并逐 TC 报告结果与残留。
- 最终决定：方案标 `approved`，整体保持 `testing`；已执行的本地/daemon/SSH Git 与 folder repo 结果按 TC 和证据快照记录，未跑或被 selector 跳过的实例不标通过。上游 layout owner 正式翻转并完成本机、folder、SSH、关闭与迁移验收之前，不删除临时接缝。
- 原因：代码 review 与局部运行证据只覆盖窄版条件；P2-4 本机数字 PTY 多 leaf 循环和独立 folder selector 兼容边界仍在。
- 影响范围：REQ-001 至 REQ-006 的部分 slice，TC-001/004/006/013/014 及未运行用例；整体需求未标 `done`。
- 关联文档：[需求](requirements/手机打开工作区终端身份恢复.md)、[方案](solutions/手机工作区原终端身份恢复方案.md)、[用例](tests/cases/手机终端原身份恢复.md)。

### D-008 按完整恢复链补齐并保留严格验收

- 日期：2026-11-05
- 背景：用户再次要求完成空 tab 修复。本机 .55→.71 实际安装后，原 8 个 PTY/incarnation 保留，但标签 8→11、live PTY 8→10，两个旧 terminal handle 失效；前后快照不能单独确定新增 shell 的调用点。
- 最终决定：扩展本功能的恢复和激活接缝；先验证已知 live 但无法认领时不会返回 `empty`，再补原 surface 恢复、严格接回、关闭/冲突与失联边界。保留 daemon 的可用接回，不通过全局拒绝、暗开关、删除标签或放宽身份断言取得绿色结果。
- 原因：旧窄版未覆盖已有 tab 的残缺布局及失败后的 seed/connect 路径。2026-11-02 上游已修好的同轮多 leaf 合并继续复用，不重复实现。
- 影响范围：REQ-001～REQ-006；旧窄版批准只作为历史证据，新增范围须本地/SSH、Git/folder、多窗格、关闭竞态和旧 peer 的实际验证。

## 3. 开发记录

### 2026-12-27 同步上游后：激活时只有文件夹工作区走通用解析

- 本轮目标：不改变上游解析 git 工作区的路径
- 完成内容：先判断是不是文件夹工作区，是才走通用解析，其余交回上游的 git 工作区解析
- 代码或文档变更：工作区激活接缝收窄
- 验证证据：工作区运行时与手机终端恢复相关测试通过，含插件激活中途被撤销授权的用例
- 未解决问题：无
- 下一步：随 2026-12-26 上游同步合入

### 2026-12-27 同步上游到 c032b848d75

- 本轮目标：确认手机打开工作区仍接回原终端
- 完成内容：本机兜底终端用例的前提过时：标签由主进程持有，窗口里手工清空标签不再代表真实状态。改成从主进程还没放置的终端开始，三次激活后仍是原标签、原进程，没有多出空终端
- 代码或文档变更：tests/e2e/mobile-terminal-surface-recovery.spec.ts
- 验证证据：tests/e2e/mobile-terminal-surface-recovery.spec.ts 全过，记录见 .docs/upstream-sync-ui-validation/2026-12-26/README.md
- 未解决问题：真手机没有重测；SSH 工作区的恢复这次没有重走
- 下一步：无

### 2026-12-18 上游同步到 2a1cb763a8（testing）

- 本轮目标：`fork/integration` 从 `175ea8ca75f` 合入上游到 `2a1cb763a8`，确认手机激活工作区时不丢、不重复、不凭空新建终端。
- 完成内容：上游 `b7c176b0faf`（#63447）去掉布局归属开关后，主进程在连接就绪时用自己的 PTY 清单把没有面板的本机存活终端收进标签；窗口侧闸门 `worktree-agent-activation-gate.ts` 合并前后零差异，仍在清单不可用时拒绝补种。渲染进程往本机与 SSH 分区写 `sleepingAgentSessionsByPaneKey` 会被主进程持有的视图剥掉，休眠前落盘睡眠记录在这两类主机上不再写入。
- 代码或文档变更：e2e「phone activation preserves a live … terminal while its surface census is …」4 条改为接受主进程放置原终端（最多 1 个标签，仍断言只有原 PTY）；`hibernation-sleep-session-write.test.ts` 删 3 条依赖渲染进程写睡眠记录的用例；`folder-workspace-terminal-inventory.test.ts`、`deferred-session-reattach-live-bookmark.test.ts` 夹具跟上上游；删除 `restored-surface-session-write.test.ts`。
- 验证证据：登记 checks 17 文件 47 项通过；`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-12-18/README.md`「第一条」4 个用例标签绑定的 ptyId 等于原终端、进程号不变；「第三轮」4 条 e2e 通过；SSH 工作区休眠与唤醒成功（同文件 SSH 两项）。
- 未解决问题：休眠前落盘在本机与 SSH 上已是空操作，窗口侧 `restoreRecordedLiveTerminalSurface` 可能不可达，SSH 无主终端只剩警告没人显示；是重做还是下线待决定。e2e 第 363 行用例合并前就失败（提示条拦截点击）。
- 下一步：决定后改接缝说明与需求里对应条目。
- 同步后补记（2026-12-19）：PR CI 的全量测试指出两处 fork 接缝让上游用例变红，已修到上游用例原样通过。其一，智能体已退出（只剩会话记录的段、shell 标题下，或用户 Ctrl+D 结束）时，完成态回落不再报智能体类型，跟上游 #71577 的规定一致，活着的智能体仍保留身份与完成信息；`fallback-done-agent-status.test.ts` 两条期望随之改为不报。其二，接回返回空且未证明终端退出时保留绑定的分支，对会话对象上可能不存在的 `settlePaneAttachAttempt` 改为可选调用。验证：上游 `runtime-mobile-agent-status-restated-agent.test.ts`、`server-user-quit-frame-mark.test.ts`、`main-pane-attach-lifecycle.test.ts` 通过，日志 `/Users/bytedance/dev/orca/tmp/tasks/2026-12-18-upstream-sync/six-local-after.log`；没有在真机上看智能体退出后手机卡片的显示。

### 2026-12-01 修复瞬态缺席重入导致 `RendererStatusReplica` 永久锁死与超龄 `done` 兜底退化

- 本轮目标：修复 dbox 实证定位的两环叠加故障——（1）休眠唤醒出现瞬态 `tab_missing` 后，窗格带着同一 `(paneKey, leafId, rendererPtyId)` 重入 `RendererStatusReplica` 时因 `retired` 黑名单未解除而永久吞掉后续实时状态且不再同步静置 `done` 行；（2）跌落主进程 `buildRuntimeMobileAgentStatus` 兜底后，活进程 `done` hook 超过 30 分钟被新鲜度窗口剥空且漏回退 `providerSessionAgentType`，导致退化为无 `agentType` 的 `? 完成 - Agent`。
- 完成内容：
  1. 新增 `src/main/mobile-terminal-surface-recovery/renderer-status-reentry-recovery.ts`，在 `RendererStatusReplica.reconcileGraph` 成员重入时解除对应占位的 `retired` 标记（保留缺席期间防迟到旧包回魂以及 `A -> B` 原地替换隔离旧占位/unbound 的不变量），并在已 seeded 状态下置位 `snapshotRequested`。
  2. 沿 `reconcileRendererStatusMembership` → `syncWindowGraph`（`RuntimeSyncWindowGraphResult.rendererStatusSnapshotRequired`）→ `graph-publication.ts` → `rendererStatusGraphAccepted(snapshotRequired)` → `RendererStatusSender.graphAccepted(snapshotRequired)` 回传快照恢复信号，并在 `RendererStatusReplica.apply` 上同步附带 `snapshotRequired` 直到恢复快照落地，确保无新 hook 的静置 `done` 窗格也立即恢复完整副本状态。
  3. 新增 `src/main/mobile-terminal-surface-recovery/fallback-done-agent-status.ts`，在 `buildRuntimeMobileAgentStatus` 兜底分支补齐 `hookRow.providerSessionAgentType` 回退，并在 `state === 'done'`、无新标题工作回合（`restatedDone !== null`）、非 shell 标题且非 `providerSessionOnly`/`restoredUnconfirmed` 时保留 `prompt`、`model`、`lastAssistantMessage`、`lastAssistantMessageIsToolOutput`。
- 代码或文档变更：新增 `src/main/mobile-terminal-surface-recovery/renderer-status-reentry-recovery.ts`、`src/main/mobile-terminal-surface-recovery/fallback-done-agent-status.ts` 及 3 份回归测试（`renderer-status-reentry-recovery.test.ts`、`fallback-done-agent-status.test.ts`、`renderer-status-snapshot-reentry.test.ts`）；最小接缝修改 `renderer-status-replica.ts`、`session-window-publisher.ts`、`session-window-graph.ts`、`runtime-session-contracts.ts`、`graph-publication.ts`、`renderer-status-publication.ts`、`renderer-status-sender.ts`、`runtime-mobile-agent-status-builder.ts`，并同步更新 `config/fork-features.jsonc`、`config/architecture-policies.jsonc`、需求 `REQ-010`、用例 `TC-025` 与本记录。
- 验证证据：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm exec vitest run --config config/vitest.config.ts src/main/mobile-terminal-surface-recovery src/renderer/src/mobile-terminal-surface-recovery src/renderer/src/mobile-terminal-surface-recovery/notified-workspace-activation.test.ts --maxWorkers=2`：18 文件 55 用例全绿（含新增 `renderer-status-reentry-recovery.test.ts`、`fallback-done-agent-status.test.ts`、`renderer-status-snapshot-reentry.test.ts`）。
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm check:changed --base=fork/integration`：42/42 全绿（含 `format`、`oxlint`、`typecheck`、`unit tests`、3 项本地化门禁与全部架构 ratchet，含上游既有 `renderer-status-replica.test.ts` 与 `runtime-mobile-session-projection-lineage.test.ts`）。
  - `pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies`（31 组策略）全绿。
- 未解决问题：Desktop 侧“切回 Chat 视图门禁一致性与 `claude-agent-teams` 支持”按用户指示不纳入本轮修复；dbox 实机仍需待发包重启后复验。
- 下一步：运行 `pnpm check:changed` 及 Fork 门禁确认全绿后提交并创建 PR（关联 `#165`）。

### 2026-11-28 修复休眠重连循环、旧退出墓碑误关活标签与 rebaseTabGroups 丢序

- 本轮目标：彻底阻断 `experimentalAgentHibernation` 场景下“休眠与配对端自动重连 60s 互搏 → 同 ID 重生残留旧 `preHandlerPtyExit` 墓碑 → 手机激活误走 `pty-exit` 关掉原标签并永久拉黑 hook → 主进程 `rebaseTabGroups` 丢弃原 `tabOrder`/layout”的连锁故障，同时将上游改动压至最小注册点。
- 完成内容：
  1. `hibernation-sleep-session-write.ts` 在 `terminal-pane-hibernation.ts` 写入 `suppressedPtyExitIds` 和终止 PTY **之前**，直接按目标执行主机分区把 `worktree-sleep` 刷给主进程（失败或 `skipped` 时 fail-closed 不杀 PTY）；`await` 返回后复核 tab/PTY/输入/agent 状态，若期间变化则回滚主进程并中止；`pty.kill`/`stopExact` 失败时只回滚自己写入的记录并显式清回目标宿主分区（覆盖本地、SSH、folder 宿主）。同时在 `agent-hibernation-pane-age.ts` 用 `isPaneSleepRecord` 跳过并清除已休眠 pane 的计时，避免 60s tick 重新写入旧绑定年龄。
  2. 新增 `host-spawned-terminal-recovery.ts`，在既有接缝 `worktree-event-runtime.ts` 订阅主进程全路径推送的 `window.api.pty.onSpawned`，调用 `pty-pre-handler-buffer.ts` 末尾追加的 `clearStalePreHandlerPtyExitsOnSpawn` 按 `incarnationId` 仅剔除异代/无代旧退出墓碑（保留 `preHandlerPtyData` 启动输出及同代快退）并重置该 PTY 对应 pane 的休眠计时；覆盖前台、后台、分屏及恢复路径，无需修改 `terminal-presentation-ipc-bridge.ts` 或 `worktree-agent-live-surface-adoption.ts`。
  3. `rebase-retained-tab-groups.ts` 在主进程因高 revision 保留原 `tabsByWorktree` 与 `unifiedTabs` 时，按原序与 pinned 前置不变量恢复 `tabGroups.tabOrder`（兼容 `tab.id !== tab.entityId`、尊重 `incoming` 改组、去重并对缺失目标组回退到首组对齐 `groupId`），并同步恢复 `tabGroupLayouts` 分屏结构与 `activeGroupIdByWorktree`（含 `collectMembershipRewrites` 上报）。
- 代码或文档变更：新增 `src/renderer/src/mobile-terminal-surface-recovery/hibernation-sleep-session-write.ts`、`src/renderer/src/mobile-terminal-surface-recovery/host-spawned-terminal-recovery.ts`、`src/main/mobile-terminal-surface-recovery/rebase-retained-tab-groups.ts` 及 3 份回归测试；最小接缝修改 `terminal-pane-hibernation.ts`、`agent-hibernation-pane-age.ts`、`agent-hibernation-coordinator.ts`、`pty-pre-handler-buffer.ts`、`worktree-event-runtime.ts`（既有接缝）、`workspace-session-terminal-membership-authority.ts`、`workspace-session-membership-rewrites.ts`，并同步更新 `config/fork-features.jsonc`、`config/architecture-policies.jsonc` 与本记录。
- 验证证据：
  - 静态与单测门禁：`pnpm check:architecture-policies`、`pnpm check:fork-features`、`pnpm check:fork-docs` 全绿；`mobile-terminal-surface-recovery` 注册单测 16 文件 50 用例全绿；`ORCA_BACKGROUND_LAUNCH=1 pnpm check:changed --base=HEAD` 39/39 全绿。
  - 真实 Electron 页面验证（隔离 HOME，`ORCA_BACKGROUND_LAUNCH=1`，`1440x900` 隐藏渲染 + CDP 截图）：既有 `tests/e2e/mobile-terminal-surface-recovery.spec.ts` 6/6 本机用例通过（1 SSH 夹具用例跳过）；新增 TC-024 三场景真实页面验证全部通过（休眠立即落盘 `worktree-sleep`；同 `ptyId` 重生经真实 `pty:spawned` 清理旧退出墓碑后切换标签不误关且 xterm 完整渲染 `HIBERNATION_RESPAWN_VERIFIED_165`；stale `rev: 80` 写入后 reload 仍保留 3 个原标签、垂直 30%/70% 双分屏与 `activeGroupId: group-2`）。证据归档于 `.docs/hibernation-reattach-surface-loss-ui-validation/2026-11-28/`。
- 未解决问题：Desktop 跨主机休眠配对远端 `runtime:<envId>` 时经 `terminal.stopExact` 原子持久化远端 `worktree-sleep` 涉及跨版本 RPC 协议，留作独立后续项；本机运行中的 `preview.95` 需待新包安装/重启后真机复验。
- 下一步：确认全量门禁全绿后按指示提交并走 PR。

### 2026-11-05 完整恢复链诊断与回归登记

- 本轮目标：把仍能生成空 tab 的实际路径补齐并走到正式安装后验收。
- 完成内容：基于正式 .71 建立独立 worktree；核对窄版边界、激活门的 `empty` 语义和底层 attach-only 能力，登记宿主认领未完成时的回归范围。
- 代码或文档变更：扩展功能登记和激活接缝，新增 live inventory 回归；产品修改和整体 REQ 状态不得提前记为通过。
- 验证证据：`.docs/mobile-terminal-recovery-ui-validation/2026-11-05/`；正式安装前后身份快照来自 `.docs/linux-desktop-update-ui-validation/2026-11-05/`，不代替新修复验收。
- 未解决问题：新增 shell 的调用点、残缺/重复 surface、关闭竞态、SSH/旧 peer 边界均待证明；手机 acp-workspace 的连接主机尚未提供。
- 下一步：先得到失败回归和受控复现，再实现、运行相关门禁与本地/SSH 实际验证。

### 2026-11-02 同步上游 c9845c5f9c：多窗格残留已由上游修复（testing）

- 本轮目标：合并上游 #33978（396e3f1b2f）后保住原终端身份恢复，并核对已声明的残留 P2-4（多 leaf 记录标签的第二个起的 leaf 仍会循环）。
- 完成内容：
  - 以上游代码为底，只让「缺标签」那条分支经过 `restoreRecordedLiveTerminalSurface`。
  - 实测：同一标签的第二个 live leaf，现在按原 leaf id 并进已恢复的标签，`createTab` 只调用一次，不再多出随机标签。原测试断言的是残留行为，已改为断言新行为。
- 代码或文档变更：`worktree-agent-live-surface-adoption.ts`（接缝）、`recorded-live-terminal-surface.test.ts` 与本记录。
- 验证证据：`recorded-live-terminal-surface.test.ts` 与 `worktree-agent-activation-gate.test.ts` 共 48 个用例通过。
- 未解决问题：
  - 上游已覆盖本功能的主要场景，本功能现在只多一道准入检查（tab id 是否有效、是否刚关闭）。是否下线待用户决定。
  - 手机真机还没复验。
- 下一步：装上合并后的包，在手机上复验打开工作区。

### 2026-10-25 最终代码复核与窄版真实验证

- 本轮目标：根据最终四文件代码快照、Claude 复核与隔离本机/SSH 证据，按实际执行粒度更新方案和测试追踪。
- 完成内容：feature-owned helper 增加 `isValidHostTerminalTabId` 防御，不合规 web surface id 落回单次上游 fallback；最终 Claude 复核 APPROVE（0 P0、0 P1），剩 P2-4 本机 numeric 多 leaf 已知残留。隔离本机 numeric 三次激活及 renderer reload 保持原 PTY/PID/incarnation、新空 shell 0；daemon 三次激活后关闭再开未复活且 0 新 shell；手机先关闭从未在桌面显示的 tab、再激活三次，最终未复活且 0 新 shell。SSH managed orcad 的 Git 与 folder repo 各三次 mobile E2EE executionHost 激活，远端 PTY/incarnation 不变、本机和远端新 PTY 均 0。独立 `folder:<id>` 可远端创建终端，但三次 `worktree.activate` 都返回 `selector_not_found`，手机按 best-effort 跳过，未验证恢复分支。
- 代码或文档变更：Fork dependsOn 补 `src/shared/terminal-tab-id.ts`；方案改 `approved`、整体仍 `testing`，长期测试规格拆到可单独判定的 17 个 TC，README 重新生成。产品源码由实现代理修改，本 Journal 不代替其提交记录；本轮未提交或推送。
- 验证证据：本轮汇总 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/results.md`；最终 review `evidence/claude-code-review-final.md` 与 `evidence/code-review-manifest-final.json`；本机最终 guard 版 `evidence/final-local-reload-ready/steps.json`、`build/final-local-reload-ready.log`，此前本地原始 `evidence/narrow-local-reload/`、`evidence/narrow-daemon-close/`、`evidence/narrow-phone-close-never-shown/`，关闭顺序离线核对 `evidence/local-acceptance-summary.json`；SSH `evidence/ssh-runtime/steps.json`，清理 `evidence/ssh-cleanup-final.json`（夹具进程 0、专用 key 0、两处临时目录已删除）。最终静态门禁 `build/final-tc.log`、`build/final-tests.log`（59/59）、`build/final-code-quality.log`（按 PR base 扫描 0 finding）均 exit 0；本地化 extraction、catalogs、coverage 三门见 `build/dod-localization-*.log`，均通过。以下为当前证据快照，不把用例规格或代码 review 算作执行通过：

  | 用例/实例                         | 结论                      | 证据边界                                                                                                                                             |
  | --------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
  | TC-001 本机 numeric 三次＋reload  | PASS（最终 guard 版源码） | 三次激活原 tab/leaf、PTY/PID/incarnation 连续，0 新空 shell；reload 后标签总数仅 baseline＋原 tab，PID/incarnation 不变；静止/后续输出由 TC-016 单测 |
  | TC-004 手机先关从未桌面显示的 tab | PASS（正常先关后开）      | 三次再打开 0 新空 shell、最终无原 tab；offline store 仅有关闭后快照，不覆盖 list→bind 微窗口                                                         |
  | TC-006 ssh-git / ssh-folder       | PASS / PASS               | managed orcad 各三次 activated true；远端 PTY/incarnation 连续，本机/远端新 PTY 0；不代表 SSH UI 映射 TC-017                                         |
  | TC-013 daemon 关闭后再开          | PASS                      | 三次激活 0 新 shell，关闭后最终 `noRevival:true`                                                                                                     |
  | TC-014 SSH 独立 folder            | INCONCLUSIVE              | `terminal.create` 成功；三次 activate 均 `selector_not_found` 并按既有 best-effort 跳过，0 新 PTY 仅证明安全跳过                                     |
  | TC-002/003/005/007～012/015～017  | NOT RUN                   | 含 legacy relay 真机、mixed peer、微竞态、内容/UI 及多 leaf；源码推导和上游对照不算当前运行                                                          |

- 未解决问题：独立 folder 恢复分支、legacy relay 真机、mixed peer、list→bind 微竞态、同/跨轮多 leaf、普通 connect unknown 与所有宏观 REQ 均未全量验收。SSH 长路径 Unix socket `EINVAL` 是初次夹具问题，已改短 `/private/tmp` 路径重跑，不记产品 FAIL；此前最终 guard 版 reload 立即请求曾遇瞬时 `runtime_unavailable`，驱动记录 readiness 等待后重跑通过，产品代码未增加重试。
- 下一步：由主代理统一格式化、暂存、提交与推进 PR，并核对 PR CI；PR 记录当前 slice 和已知残留，整体保持 `testing`。

### 2026-10-25 Claude 代码 review 后收窄实现边界

- 本轮目标：处理代码 review 的 daemon 反例，修订需求、方案、测试规格与 Fork 依赖，不预记修订代码通过。
- 完成内容：review 为 REQUEST_CHANGES（0 P0、1 P1、3 P2）。P1 推翻非目标统一 decline：仅新增有效 recorded 且原 tab 完全缺失时的原身份分支，其他随机 fallback 保留。将 other-client close-never-shown 的幽灵标签风险、daemon 非目标接回、同 tab 多 leaf 跨轮残留写入验证清单。
- 代码或文档变更：需求、调研、方案、测试用例、Journal 与依赖登记按实现代理最终 imports 对齐；产品修订由实现代理负责，本记录不回退或覆盖其文件。未提交或推送。
- 验证证据：Claude 原始报告 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/evidence/claude-code-review.md`；其 daemon 对照在上游 `79b87c4f7c`，不是本 PR 修订代码的运行验收。修订文档后 task-leader 结构校验通过（5 文档、6 REQ、11 TC、6 决策），`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies` 与 `git diff --check` 通过；主代理正在做本机/SSH 实验，本记录尚未收到结果。
- 未解决问题：review 的 P1 修订仍需复审；关闭镜像迟到与跨轮多 leaf 未证明解决；本机 numeric 不可恢复情形的旧空 shell 残留；实际验收和全部 REQ 状态待证据。
- 下一步：实现代理稳定后重跑当前代码门禁、隔离本机/SSH 用例和 Claude 复审；据实际结果逐项更新状态并推进 PR。

### 2026-10-24 Fork 实施登记与临时修复新稿

- 本轮目标：将用户授权的原身份止血落到 Fork 登记、精简方案和可追踪测试规格，不预记产品运行结果。
- 完成内容：与实现代理确认一个上游产品接缝、feature-owned 策略与测试、旧 gate 测试接缝及直接依赖；登记 scope、dependsOn、seams、checks。重写撤回旧稿为临时修复设计，说明 desktop `empty` 可 seed、手机 background 不消费 `empty`，以及关闭镜像、SSH runtime/legacy 的验收边界。建立关联 REQ 的本机/folder/SSH Test Case。
- 代码或文档变更：`config/fork-features.jsonc`、`config/architecture-policies.jsonc`、需求、方案、测试用例与本 Journal；产品文件由并行实现代理负责，未由本记录预判其结果。未提交或推送。
- 验证证据：以当前 integration `f3a9db157f` 为基线，task-leader 结构校验通过（5 文档、6 REQ、9 TC、5 决策），`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies` 均通过（架构检查 21 组 policy）；`git diff --check` 通过。此为文档与登记门禁，不代表产品验收。
- 未解决问题：实际 Claude 代码 review、本机/SSH/配对运行验收及旧 peer 构建数据未完成；全部 REQ 待实现或待验收。
- 下一步：产品实现后运行结构、类型、定向与 Fork 门禁；按用例采集真实证据，修复发现的问题并送 Claude review，完成后再由主代理推进 PR。

### 2026-10-24 单文件方向的调用方与关闭边界复核

- 本轮目标：回答单文件止血是否足以覆盖激活链，并核对 renderer 关闭镜像与 main 守卫各自能保证什么。
- 完成内容：上游实验补丁命中原 recorded surface 时有效，但其他情形仍保留随机 fallback。adoption 若仅返回 `declinedPtyIds`、`surfaced=false`，gate 可转为 `empty`；显式激活及启动 watcher 可能据此 seed 新 tab，手机后台 wake 不消费 `empty`，但 gate 前已有 wake/mount 且 gate 仍可能 resume。renderer 先建原标签、main 后续拒绝连接或绑定时，不能保证标签未短暂复活；`empty` 另建随机身份时也不能靠原 tombstone 保证不 spawn。
- 代码或文档变更：仅更新[调研](research/手机激活终端认领证据.md)与本 Journal；主方案仍 `draft`，整体 `designing`，全部 REQ 待实现。未改需求、产品源码、配置、索引，未提交。
- 验证证据：源码静态核查 `src/renderer/src/lib/worktree-agent-live-surface-adoption.ts:181-255`、`worktree-agent-activation-gate.ts:211-262`、`worktree-activation-gated-empty-reseed.ts:24-56`、`wake-sleeping-agents-in-background.ts:171-219`、`use-terminal-watcher-effects.ts:220-262`、`src/main/ipc/pty/pane/pane-spawn-operation.ts:41-64`；上游 `stopgap-experiment.patch` 仍有随机 fallback。本轮未重跑三组本机对照、未运行新测试或 SSH 实验。
- 未解决问题：单文件方向尚未形成新稿；关闭竞态、caller 端到端、完整 SSH runtime/legacy 路由待验证。Fork 新策略暂以 owned 路径、目标一个上游接缝的原身份止血为约束，不承诺最终只有一个产品文件；默认不新增 RPC/IPC、不顺带修通用 unknown 错误，边界证据失败时只增所需最小接缝。
- 下一步：把上述调用方结果和竞态列入新方案验证矩阵，取得新稿复核后再决定实施范围；本轮不启动产品实施。

### 2026-10-24 第三轮批准撤回与上游对照登记

- 本轮目标：按指定 Claude 新消息更正当前评审状态，记录上游本机对照及 SSH 证据边界。
- 完成内容：将方案状态由 `approved` 改为 `draft`，停止推进旧 10 处接缝路径；保留需求行为目标并标明技术方案待重写。上游 `79b87c4f7c` 三组本机对照分别为发布版新增 3 个空 shell、布局暗开关版新增 0 个但即时桌面 reveal、单文件实验补丁版新增 0 个且原 tab/leaf 接回。SSH 唤醒路由结论仅来自代码核查，未实测。
- 代码或文档变更：本轮仅更新需求、调研和 Journal；未改主方案、产品源码、配置或索引，未提交。
- 验证证据：新评审消息 `msg_35993fb35a08`；原调查 `.docs/mobile-empty-terminals-investigation/2026-10-24/README.md` 的“上游对照实测”及 `evidence/upstream-79b87c4f7c/`。本轮没有重跑三组实验。
- 未解决问题：单文件方向尚无新方案或复核；无记录 orphan、关闭竞态、SSH 旧 relay 与完整产品场景未验收；全部 REQ 待实现。
- 下一步：基于新证据重新界定技术方案和 SSH 范围，交回指定评审人复核；是否实施另待用户确认。

### 2026-10-24 第三轮设计通过与 remount 边界收尾

- 本轮目标：记录指定 Claude 第三轮定向复核结论，并同步非阻断 P2-7 的需求与证据边界。
- 完成内容：评审结果为设计层面 APPROVE，剩余 0 P0、0 P1、1 P2；主方案补首次接回未完成时同 executionHost/worktree/tab/leaf/ptyId/incarnation remount 的严格分类转交、旧回调不能清继任标记，以及 V08 用例。Journal 方案状态改 `approved`，整体仍 `designing`，所有 REQ 待实现。
- 代码或文档变更：本轮仅更新需求、调研和 Journal；主方案由并行负责者更新；未改产品源码、配置、正式测试，未提交。
- 验证证据：第三轮只读报告 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/evidence/claude-review-3.md`；评审人未运行测试，补入主稿的 P2-7 规则也未经过产品验证。
- 未解决问题：V01～V12 全部待实施后实测，本机/SSH 真实验收未完成；实施须用户后续确认。
- 下一步：在用户确认实施后登记真实 owned source、seams、dependsOn 和检查，完成产品实现与本机/SSH 验收。

### 2026-10-24 第二轮评审反馈与 v3 定向修订

- 本轮目标：逐条核对第二轮 Claude 只读报告，并使需求、调研、Journal 与 v3 的 W2 边界一致。
- 完成内容：第二轮仍为 REQUEST_CHANGES；首轮 9 条中 8 条在设计层面解决，P1-3 余项转为 P1-6；本轮新增 0 P0、1 P1、2 P2。v3 将两个 renderer 接缝改为 W2 确定修改：本次接回标记限定 unknown/无 PTY id 的失败分类，人工 retry 保持严格上下文；live 成功接回不因无回放和睡眠记录退役原 PID；明确退出证据为 SessionNotFound、sessionExpired、isSshSessionGoneError，HostGone 不由 renderer 猜退出。
- 代码或文档变更：本轮仅更新需求、调研和 Journal；主方案由并行负责者修订；未修改产品源码、测试、配置，未提交。
- 验证证据：Claude 第二轮只读报告 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/evidence/claude-review-2.md`；v3 §5.4/§5.5 与 V04/V08 已对应。报告未运行单测、真机或 SSH 验证。
- 未解决问题：v3 等待原评审人定向复核；W2 仍未实现；V04/V08、完整配对入口 V11、持久化时序 V12 未运行；全部 REQ 待实现。
- 下一步：取得定向复核结论；实施阶段先固定已知错误分支，再验证普通恢复不受影响及本机/SSH 真实路径。

### 2026-10-24 首轮评审反馈与 v2 文档对齐

- 本轮目标：处理指定 Claude 的首轮评审，核对后台创建和窗口会话收敛证据，使需求、调研与 v2 方案一致。
- 完成内容：首轮结论为 REQUEST_CHANGES，0 P0、5 P1、4 P2；v2 方案补主进程 durable 成员关系提交、既有保存重基、后台不即时 reveal、`live`/`unverifiable`/`exited` 分流及 V11/V12 验证边界。需求和调研同步明确待实现、待验证。
- 代码或文档变更：本轮仅更新需求、调研和 Journal；主方案由并行负责者修订；未改产品源码、正式测试，未提交。
- 验证证据：首轮报告 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/evidence/claude-review-1.md`、收敛审计 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/evidence/convergence-audit.md`、后台源码审计 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/evidence/background-source-audit.md`；均为忽略目录中的只读/受控证据，不是自然手机或 SSH 验收。
- 未解决问题：v2 尚待复审；完整配对 `terminal.createAgentSession`（V11）与恢复后新建/关闭/split、patch/set/unload/重启的本机和 SSH 收敛（V12）未验；全部 REQ 待实现。
- 下一步：复审 v2；实施阶段按最终方案补产品接线与高价值测试，再分别完成本机和 SSH 真实验收。

### 2026-10-24 正式方案送交指定 Claude 审阅

- 本轮目标：完成技术方案并交由用户指定的既有 Claude 对话独立审查。
- 完成内容：写成 376 行主方案，包含系统/用户/状态三张图、复用评估、目标 TypeScript/Zod 契约、主机所有权、失败回退与验证矩阵；通过 Orca 会话邮箱发送给“排查频繁报错原因”，收件会话已显示 working。
- 代码或文档变更：主方案及本 Journal；未修改产品源码、正式测试或用户配置，未提交/推送。
- 验证证据：task-leader 结构与链接校验通过；Fork docs/features 原脚本通过；架构仍有与基线一致的 13 条 reference-drift，详见仓库根目录 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/README.md`。投递消息 msg_e581ab68737a，原回执在同证据目录 evidence/claude-review-send.json。
- 未解决问题：Claude 尚未返回结论；产品修复与 SSH/关闭竞态等验收仍未完成，不能标 approved 或 done。
- 下一步：读取指定 Claude 的实际报告，逐条处理方案问题并记录评审结论；未获实施授权前不写产品代码。

### 2026-10-24 设计阶段 Fork 登记

- 本轮目标：建立手机终端身份恢复的可审查事实与 Fork 文档登记。
- 完成内容：按主方案测试矩阵整理六个待实现 REQ 的本机/SSH 行为和验收，记录本机证据、上游来源及运行限制；声明无新增 UI、测试规格待决定。
- 代码或文档变更：仅需求、调研、Journal、Fork registry/文档 scope/白名单和生成索引；未修改产品源码或测试实现，未提交。
- 验证证据：文档与功能门禁通过；架构门禁的 13 条 reference-drift 与未改动 root 基线完全相同。原始输出记于 `.docs/mobile-terminal-surface-recovery-ui-validation/2026-10-24/build/`；本地调查原始证据见[调研](research/手机激活终端认领证据.md)。
- 未解决问题：方案仍在评审；关闭竞态、旧 peer、SSH 与配对 runtime 未完成产品验收；所有 REQ 待实现。
- 下一步：评审主方案；实施前按实际接线扩展 owned 源码、seams、测试和检查，再执行本机与 SSH 真机验证。

### 2026-11-05 恢复链对照与失败回退修复

- 本轮目标：把 live 归属未知、附着无答复与已确认退出分开，验证真实窗口行为和原进程连续性。
- 完成内容：gate 拒绝把尚未安置的 live PTY 判成 empty；三个附着失败分支保留原绑定并沿用现有人工/连接层恢复入口；已附着 transport 的无返回值仍按成功 payload 处理；明确退出仍用原 cold restore。
- 代码或文档变更：登记 activation gate 和三个 attach 接缝、修订旧测试中以 undefined/普通抛错模拟退出的夹具、补 TC-018～020 和真实 Electron E2E。复用 Nov 2 上游同轮多 leaf 修复，不复制实现或启用暗开关。
- 验证证据：忽略目录 `.docs/mobile-terminal-recovery-ui-validation/2026-11-05/`：`baseline-e2e.log` 在正式基线复现额外 Terminal 1；`restart-baseline-e2e.log` 复现无答复转发 fresh 请求；修复后 `final-e2e.log` 的 Git/folder 重复手机激活与 reload 三项通过；PTY/incarnation/PID、tab/leaf 和输出均有断言。73 项定向单测通过；完整终端回归与本轮最终门禁尚在执行，不能据此写全量 done。
- 未解决问题：SSH/旧 peer 与关闭/多 leaf 的本轮真机矩阵尚未完成；用户截图的 acp-workspace 不在当前 Linux 项目清单，尚未定位其实际宿主。现场快照证明身份投影变化，但不能单凭它归因新增进程；历史空 tab 不按名称删除。
- 下一步：完成剩余回归、SSH 隔离真机与发布/安装后实际窗口验收，再更新已通过项；不把代码、下载或单次重载当作全部修复。

### 2026-11-05 独立文件夹查询与激活补齐

- 本轮目标：完成真实 SSH 矩阵中此前未通过的独立 `folder:<id>` 路径，保留主机、进程与窗口身份。
- 完成内容：真实 SSH 先复现独立文件夹 live 终端清单为空，再复现 `worktree.activate` 的 `selector_not_found`。活性清单改为走现有 workspace 解析；激活复用 folder/worktree 解析、原执行主机 wake partition 和既有 folder UI 入口，文件夹目录刷新不请求不存在的 repo。
- 代码或文档变更：登记 `runtime-terminal-list.ts`、`workspace-activation.ts` 和激活事件接缝及对应测试；不加 wire 字段、不改 opcode、不启用暗开关。原 Git 激活 host 解析保留既有路径。
- 验证证据：`folder-inventory-before.log` 与 `folder-activation-before.log` 分别在修复前失败；`folder-inventory-after.log` 27 项通过，`folder-activation-after.log` 59 项通过。`final-connection-regressions.log` 75 个文件、1140 项通过、1 项原有跳过；`host-scope-regressions.log` 24 项通过。最终真实应用 `final-e2e.log` 六项全部通过：本机 Git/folder 的不可读 census 与旧 hostScope 缺失、三次串行及三次并发手机激活、无答复附着跨 reload、SSH Git 与独立文件夹手机激活/客户端导航/桌面重启。`evidence/final-real-app/` 保存实际截图与身份 JSON；SSH 两类均核对原 handle/tab/leaf/PTY/非空 incarnation、前后同一 shell PID、静止内容及后续输出。
- 未解决问题：用户截图中的 acp-workspace 不在本机目录或当前项目清单，当前 `mobileRelay.hosts.list` 为空，不能读不在联系中的主机来猜现场。六项测试证明本轮覆盖路径；不构成所有关闭微竞态、所有旧服务端或真实手机客户端的全量认证。历史多余标签尚未按名称清理。发布/安装后与截图实际宿主的验收仍待完成。
- 下一步：运行最后门禁，按 Fork PR 流程发布修复并核对实际安装结果；拿到截图实际宿主后对原标签与进程做现场验证。

### 2026-11-05 PR 全量回归的 activation seam 校正

- 本轮目标：testing；校正全量 CI 发现的旧集成测试契约，覆盖归属从不可验证到恢复的完整激活行为。
- 完成内容：PR #82 的打包、静态检查和真实应用分片通过；全量单测第 11 分片有一项旧断言要求 unverifiable census 下新建空终端，与本轮修复目标冲突。改为先断言 blocked 且零替代标签，再恢复权威 census，断言 adopted 且唯一标签引用原 live PTY。
- 代码或文档变更：只更新既有 activation seam 测试、登记和 TC-018；产品代码没有扩大。
- 验证证据：原失败日志 `build/ci-unit-11.log`；本机 `build/activation-seam-after.log` 10 项通过。均在本轮忽略证据目录。修订提交的全量 CI 尚待运行。
- 未解决问题：发布安装及截图实际宿主的验证仍待完成，不能标 done。
- 下一步：完成修订提交门禁，待完整 PR 检查通过后合并发布，再按已有授权安装并检查实际版本和终端连续性。

## 2026-11-09 数字 PTY 现场补修

- 本轮目标：implementing；修复 REQ-007，保留现有六个 live 会话并阻止重复空 shell。
- 完成内容：连接用户提供的新 Mac 地址，核实 `.76` 及构建提交；关联 19:33 的 renderer 新 tab 与 provider 新 PTY `14/15`。读取现场 renderer，定位其他工作区旧 `4/5` mounted 缓存挡住原身份恢复，数字 ID fallback 随后新建 shell。
- 代码或文档变更：登记 REQ-007、现场分析与数字恢复回归。修复工作区范围的竞争绑定判断，数字 PTY 无法恢复原身份时 decline，非数字旧路径保留；没有改 provider 防碰撞规则或 wire 协议。
- 验证证据：`.docs/mobile-terminal-recovery-ui-validation/2026-11-09/evidence/` 下 `regression-before.log` 四项失败；`feature-tests.log` 125项通过；`typecheck.log`、architecture/features/docs及三项 localization 通过；`numeric-e2e.log` 真实 local fallback 数字 PTY 通过，`ssh-e2e.log` SSH Git/folder 与旧 host 配对通过。`TC-022` 记录范围。
- 完成内容补充：生产 Mac 先保存 `renderer-before.json` 备份，再仅移除其他两个工作区 mounted 列表中已由新鲜主机证明属于当前工作区的裸 `4/5` 缓存，使用现有 createTab 恢复原 tab/leaf。桌面4→6，主机发布6；`mac-host-after-repair.json` / `mac-renderer-after-repair.json` 对比确认六个 handle/incarnation 不变、两个根 PID/启动时间不变、导航不变、主进程仍为19549；没有退出应用、关闭 tab 或向生产终端输入。
- 未解决问题：永久代码尚未正式发布/安装，真实手机13标签的当前画面未获得；当前状态 testing，不是 done。完整 e2e 类型检查有 cloud/mobile 未装独立依赖的诊断，目标 spec 无诊断。初次旧场景 E2E 被上游 setup script 提示卡挡住，复用现有 dismiss helper 后重跑，不改产品提示卡。
- 下一步：收齐重跑与 PR 检查，发布防复发版本；正式安装重启须取得该 Mac 的明确许可，不能把现场状态修复当作永久代码已经安装。

### 2026-11-18 已接管终端的首次连接

- 本轮目标：REQ-008，修复首次激活已创建终端却返回句柄失效的问题。
- 完成内容：宿主按原实例发布已接管的终端；镜像遇旧宿主误报后，只读核实同一工作区与分屏。
- 代码或文档变更：登记两个接缝、身份检查、回归用例和本地及 SSH 验收条件。
- 验证证据：本地及 SSH 隔离 Electron 均读回原实例输出，执行端仅收到一次测试输入。SSH 客户端在真实激活成功后注入 stale 回复，重新读取同一分屏后成功接入。记录见 `.docs/restored-terminal-adoption-ui-validation/2026-11-18/`。
- 未解决问题：已安装的旧版本需随包更新。
- 下一步：通过 fork 门禁后合入。

### 2026-11-21 上游同步到 fa60d0a566（testing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`，冲突都在第一次），保持手机激活与自动恢复沿用宿主原终端身份、未证实退出时不创建替代 shell。
- 完成内容：本功能 20 个冲突（UU 6、UD 14）。上游把相关代码搬到 `pty-transport/remote-runtime/`、`hooks/ipc-events/workspace-catalog/`、`runtime/terminal/query/`、`pty-connection/reattach/`、`lib/workspace/activation/` 与 `runtime/workspaces/startup/`，以上游为底重放。`worktree-agent-live-surface-adoption.ts` 采用上游 #40950 的写法（计数型 PTY id 不再补开新标签），取代 fork 的 `canMintLiveTerminalFallback`，该函数留在自有 `live-terminal-placement-verdict.ts` 里已无调用方；`worktree-agent-activation-gate.ts` 超过 300 行，活终端落位跟踪移到自有 `trackLiveTerminalPlacement`，接缝 mustContain 从 `liveTerminalPlacementIsPending` 改为 `trackLiveTerminalPlacement`。上游删除的测试里守护本功能的部分移植为自有测试：`project-group-folder-workspace-selectors.test.ts` → `src/main/mobile-terminal-surface-recovery/folder-workspace-terminal-inventory.test.ts`；`reattach-success-settle.test.ts`、`deferred-session-reattach-live-bookmark.test.ts` → `src/renderer/src/mobile-terminal-surface-recovery/` 同名文件；`deferred-session-reattach-newer-daemon-hold.test.ts` → `deferred-session-reattach-connect-retain.test.ts`（原文本「restored pane refused for a newer daemon」已不在上游，改走远端 runtime 场景，覆盖抛错、无回复且无 PTY，不等价）；`worktree-agent-activation-gate.test.ts` 与 `worktree-agent-activation-seam.test.ts` → `activation-gate-live-placement.test.ts`（整店夹具被上游删，集成测试降为闸门层测试，新夹具 `activation-gate.test-fixture.ts`）。挂在上游已删的 6 个 pty-connection spec/test 上的 `sessionExpired` 接缝撤登记。合并后 e2e 修复提交 `cd160468da`：`tests/e2e/mobile-terminal-surface-recovery.spec.ts` 改用上游搬迁后的夹具路径。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 24→12 条（10 条换路径，`worktree-agent-activation-gate.ts` 换路径并改 mustContain，退役 12 条随上游删除或已移植的测试接缝）；`tests` 8 条换成 2 条新路径与 5 个自有测试；checks 换成自有目录加 `workspace-catalog/` 两个测试；`dependsOn` 12→22 条（9 条换路径，`runtime-types.ts` 换成 `src/shared/terminal/runtime/runtime-terminal-contracts.ts`，按导入审计补 `connect-pane-pty-session.ts`、`pane-owner-recovery.ts`、`cold-restore-resume-startup.ts`、`newer-daemon-hold-state.ts`、`pty-listed-session.ts` 等）。新棘轮基线未登记本功能条目。
- 验证证据：登记 checks 12 文件 40 项通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；冲突解法见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/report-C-mobile.md`、`report-G-shared.md`、`phase2-C.tsv`、`decisions.tsv`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。真机抽查（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md`）未覆盖本功能：手机打开工作区、本机与 SSH 的原终端恢复都没有在同步后复验；`cd160468da` 改过的 e2e 在资料里没有运行记录。
- 未解决问题：与上游重叠变大（计数型 id 已由上游处理），是否评估部分下线、清理 `canMintLiveTerminalFallback` 待定；`deferred-session-reattach-connect-retain.test.ts` 未覆盖「本地 + 挂起释放后」；上游现存其他 pty-connection 测试若依赖「重连返回空就新起 shell」会与 fork 规则冲突，目前登记 checks 未见失败。
- 下一步：跑一次 `tests/e2e/mobile-terminal-surface-recovery.spec.ts`；下次手机真机回归按「手机终端原身份恢复」用例覆盖本机与 SSH；评估是否走下线流程收缩与上游重叠的部分。

### 2026-11-21 同步后兜底终端恢复回归修复（testing）

- 本轮目标：修复同步到 `fa60d0a566` 后 `tests/e2e/mobile-terminal-surface-recovery.spec.ts` 数字兜底用例的失败，跟上上游对兜底 id 的有意改动，并保持「原 tab/leaf、原 PTY、不新建 shell」的验收强度。
- 完成内容：定位到两个原因。一是上游 #43098（`956ba85de3b`）把本地兜底 provider 的 `allocatePtyId` 从计数 `String(++ptyCounter)` 改为 `mintPtySessionId(worktreeId)`（`src/main/providers/local-pty/local-pty-provider-state.ts:129-140`），真实应用不再产生数字 PTY，这是上游有意改动。二是与 id 格式无关的回归：临时恢复计数 id 后原数字用例同样失败。手机激活后窗口重建原标签页，但这个标签页要经 150ms 防抖才写入主进程；分屏先发起接回，主进程 `adoptStablePane` → `assertPaneStillExists`（`src/main/ipc/pty/pane/pane-spawn-operation.ts:52`）在已保存会话里找不到该标签页，返回 `terminal_pane_owner_changed`，界面报「无法验证此终端的所属主机」，输出为空。探针记录显示：接回时主进程该工作区的 tabs 为 `[]`，1.5 秒后才出现。修法是 fork 重建原标签页后立即把 `tabsByWorktree`、`terminalLayoutsByTabId` 写给主进程，复用上游的 `patchWorkspaceSessionByHost` 与已确认条目缓存，按执行主机分区写入，本机与 SSH 走同一路径。e2e 改名为 local fallback provider recovery，纯数字断言改成「`工作区ID@@8位十六进制`」，并新增断言：该 id 不在守护进程会话列表中，以证明确实落在本地兜底。其余强度断言不变。
- 代码或文档变更：新增 `src/renderer/src/mobile-terminal-surface-recovery/restored-surface-session-write.ts` 及同名测试；`recorded-live-terminal-surface.ts` 在重建成功后调用写入；`tests/e2e/mobile-terminal-surface-recovery.spec.ts` 用例按上面改动；`config/fork-features.jsonc` 的 `dependsOn` 补 4 个上游 persistence 模块，`tests` 登记新测试；需求 REQ-007 边界与 TC-022 写明 #43098 的影响以及这次回归。没有改上游文件。
- 验证证据：复现（同步后数字用例失败，日志里有 STARTUP FAILED 兜底和 `@@` 格式 id）`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/repro-run1.log`；计数 id 对照实验 `/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/experiment-counter-ids.log`；接回时主进程缺标签页的探针 `/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/probe-run1.json`、`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/probe-run2.log`；修复后单跑兜底用例 `/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/fix-fallback-run1.log`；整 spec：`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/spec-final-run1.log`（6 过、SSH 用例因缺夹具跳过）、`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/spec-final-run2-with-ssh.log`（7/7，含 SSH Git/folder）、`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/spec-final-run3-with-ssh.log`；功能 checks 13 文件 41 项 `/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/feature-checks.log`；`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/tc.log`、`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/check-fork-features.log`、`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/check-architecture-policies.log`、`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/check-fork-docs.log`。SSH 主机用本机 root sshd 2222 加强制命令隔离 HOME，脚本为 `/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/numeric-recovery/scripts/surface-ssh-host.sh`；真实 `~/.orca-remote` 前后一致。
- 未解决问题：两处数字分支只做评估，本轮不删。`src/renderer/src/mobile-terminal-surface-recovery/live-terminal-placement-verdict.ts:33-34` 的 `canMintLiveTerminalFallback` 是 fork 自有代码，全仓已无调用方，#43098 之后本机也不再产生数字 id，已不必要，建议走下线流程删除。`src/renderer/src/lib/workspace/activation/worktree-agent-live-surface-adoption.ts:261` 的 `isLocalCounterPtyId` 分支是上游 #40950（`9ee8feaf9d`）的代码，不属于 fork；本机虽已不再铸造数字 id，但它仍挡住旧构建保存、仍以数字绑定的面板，应随上游处理，fork 不动。写入不等主进程确认，靠的是同一窗口 IPC 的先后顺序：写入在重建标签页时同步发出，早于分屏挂载后才发出的 spawn。
- 下一步：合入后在手机真机上按 TC-022 复验本机与 SSH；评估删除 `canMintLiveTerminalFallback`。
