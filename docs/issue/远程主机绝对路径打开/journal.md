---
title: '远程主机绝对路径打开'
slug: '远程主机绝对路径打开'
status: testing
created: 2026-09-16
updated: 2026-12-30
external_ids:
  - 'Fartown/orca#334'
---

# 远程主机绝对路径打开 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                       | 状态         | 说明                                |
| -------- | ------------------------------------------------------------------------------------------ | ------------ | ----------------------------------- |
| 需求     | [requirements/远程主机绝对路径打开.md](requirements/远程主机绝对路径打开.md)               | ready        | REQ-801～REQ-805                    |
| 交互     | -                                                                                          | not-required | 无新 UI；成功路径就是文件正常打开   |
| 调研     | -                                                                                          | not-required | 主机既有 grant 机制的盘点写在 D-302 |
| 方案     | -                                                                                          | not-required | 要点记在 D-301、D-302               |
| 测试用例 | [tests/cases/远程主机绝对路径打开功能测试.md](tests/cases/远程主机绝对路径打开功能测试.md) | ready        | TC-801 真机，TC-802～TC-810 单元    |
| 测试记录 | [tests/runs/2026-09-16-配对真机与单元验证.md](tests/runs/2026-09-16-配对真机与单元验证.md) | completed    | TC-801 真机通过并带反向对照         |

## 2. 决策点记录

### D-304 软链接写法在主机上换成工作区登记的写法

- 日期：2026-12-30
- 背景：工作区登记 home 的软链接写法，智能体的工作目录是真实路径，工作区自己的文件被当成外部文件
- 最终决定：主机判断归属时比较真实路径，只在文字比较没有结果、且请求带 crossWorkspace 时进行
- 原因：工作区编号里带着路径，改登记会让已有会话和标签页对不上；只约束智能体，换台机器还会出现。授权续期不带 crossWorkspace，不受影响，升级前打开的标签页能继续保存
- 影响范围：REQ-808；files.resolveTerminalPath 的归属判断

#### 备选项

- 把工作区登记路径改成真实路径
- 要求智能体写登记的路径
- 主机判断归属时比较真实路径，再换成登记的写法

#### 关联文档与需求点

- 无

### D-303 文档图片沿用本机文档的范围，不照搬聊天图片

- 日期：2026-12-30
- 背景：主机按单个文件授权打开的文档，图片都被拒绝。聊天图片已有逐张申请授权的做法，但不限制路径
- 最终决定：沿用本机文档的范围；工作区里的文件按工作区读取，文件夹里的文件申请授权读取
- 原因：文档内容会自动加载，不该由它决定读主机上的哪些文件，本机文档早就是这个规则。files.readChatImage 只支持位图和约 3 MB 以内的文件，SVG、大图和嵌入的 HTML 文件会显示不出来
- 影响范围：REQ-807；桌面客户端和网页客户端。手机端保持原有做法

#### 备选项

- 照搬聊天图片：主机上任何路径都读
- 用手机端的 files.readChatImage
- 沿用本机文档的范围：工作区里，或文档自己的文件夹里

#### 关联文档与需求点

- 无

### D-302 复用主机既有的 grant 机制，不新造一套授权

- 日期：2026-09-16
- 背景：主机已有 `absolute-file` grant（`grantId` + TTL + 客户端绑定 + 读写 RPC），由终端链接与 native-chat 使用；缺的只是"肯为无出处的路径发放"与"桌面客户端会消费"
- 最终决定：新增一个只负责发放的 RPC，读写沿用 `files.*TerminalArtifact`
- 原因：撤销、过期、客户端绑定、硬链接与规范化检查全都现成；另造一套等于把这些护栏重写一遍并重新犯错
- 影响范围：REQ-801～REQ-805

#### 备选项

- 给 `files.read`/`files.write` 增加可选的绝对路径入参
- 新造一套独立的主机路径授权
- 复用既有 grant，只新增发放入口

#### 关联文档与需求点

- [需求 REQ-801](requirements/远程主机绝对路径打开.md)

### D-301 放开到整台主机，不限 provenance

- 日期：2026-09-15
- 背景：主机既有 grant 只发给"有出处"的路径（本终端打印过、native-chat 产出），且终端产物还限定在 /tmp 根下。用户实际要打开的是另一个已知工作区里的文件，走既有的 `crossWorkspace` 改投即可覆盖，无需扩大暴露面
- 最终决定：仍然放开到整台主机
- 原因：已把"既有机制足以覆盖你这次的路径"与"放开等于任何配对客户端可读写本机任意文件"两条摆明后，用户重申按最宽的做
- 影响范围：REQ-801、REQ-802，以及 13 处上游接缝带来的长期同步成本

#### 备选项

- 只走既有的 crossWorkspace 改投
- 白名单若干目录
- 放开整台主机

#### 关联文档与需求点

- [需求 REQ-801](requirements/远程主机绝对路径打开.md)、[docs/agents-md-refs/ssh-execution-boundary.md](../../agents-md-refs/ssh-execution-boundary.md)

## 3. 开发记录

### 2026-12-30 工作区外文档的图片与软链接工作区

- 本轮目标：从聊天里点开的远程文档能显示图片；软链接写法的工作区路径按工作区文件打开（Issue #334）
- 完成内容：REQ-807、REQ-808 已实现。客户端按本机文档的范围向主机读取图片；主机判断归属时比较真实路径并换成登记的写法
- 代码或文档变更：无
- 验证证据：真机走查通过：修复前三种文档的图片都不显示；修复后配对主机和 SSH 主机都显示，软链接文档只有一个标签页，文件夹外的图片仍拒绝。旧主机加新客户端也能显示；主机原地升级后，升级前打开的标签页能编辑保存。证据在 .docs/remote-document-images-ui-validation/2026-12-30/README.md
- 未解决问题：Windows 和 WSL 主机没有真机验证；主机刚重连的几秒内保存会提示稍后再试，修复前也一样，本轮没改
- 下一步：PR 合入后随集成构建发布：客户端升级后图片可见，主机升级后软链接写法按工作区文件打开

### 2026-10-09 同步上游 main 13c9f1fcc8

- 本轮目标：同步上游并保留已登记功能行为。
- 完成内容：保留主机路径授权接缝，适配上游新增 RPC 权限字段和附件读取入口。
- 代码或文档变更：对应功能接缝、功能登记与本记录。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-09/`；首组冲突回归 65 项通过；合并提交后继续执行完整门禁与功能检查。
- 未解决问题：完整同步检查仍在进行，结果以该目录 README 和日志为准；本次记录不改变此前未完成验收的状态。
- 下一步：完成同步门禁后推送集成分支。

### 2026-10-06 同步上游 d17351401d：改用上游用户点名访问（testing）

- 本轮目标：上游删除主进程授权接口、改为“用户点名”访问后，保住主机路径授权打开。
- 完成内容：地址栏绝对路径打开改用上游 `statUserOpenedPath` 作为检查步骤，保留主机授权、SSH 归属标记与授权印记；运行时文件读写客户端同时携带 `hostPathGrant` 与上游 `access`；持有授权的 CSV 标签不走上游新加的分页预览，仍按授权整读。
- 代码或文档变更：`src/renderer/src/components/tab-bar/tab-create-entry-absolute-file.ts`、`tab-create-entry-action.ts`（及测试）、`src/renderer/src/runtime/runtime-file-read-client.ts`、`runtime-file-mutation-client.ts`、`runtime-file-client-types.ts`、`src/shared/rpc-contract/files-params.ts`、`useEditorPanelFileContentLoader.ts`；新增测试 `src/renderer/src/runtime-host-path/host-path-csv-read.test.tsx`。
- 验证证据：同步后 `pnpm sync:upstream` 的功能登记门禁、架构门禁（14 个策略集）与 25 条功能检查全部通过（`.docs/upstream-sync/2026-10-05/sync-run3.txt`），`pnpm tc` 通过，暂存的 10259 个代码文件 oxlint 零错误；新测试做过反向验证；真机本机地址栏打开工作区外绝对路径、SSH 上工作区外路径按授权打开且可读（3/3），见 `.docs/upstream-sync-ui-validation/2026-10-05/README.md`（git 忽略）。
- 未解决问题：项目外的大 CSV 在授权标签里整读，超限时报“文件过大”而不分页。
- 下一步：随 `fork/integration` 推送。

### 2026-09-16 合流时发现并堵上一个交互缺口

- 本轮目标：把本分支更新到已合入 #20、#23 的集成分支。
- 完成内容：`runtime-file-read-client.ts` 与「远程大文件编辑器读取」冲突（两者都改 `readRuntimeFileContent`），实为 import 块冲突，函数体内两条分支位置不同、自动合好。但合流暴露出一个新口子：`files.readTerminalArtifact` 同样会截断，而授权路径没有 `files.readChunk` 的分块形式，我原先的实现忽略了 `truncated`，会把前缀当成可编辑内容交出去——一保存就抹掉主机文件后半截。新增 REQ-806 明确拒绝并补单测。
- 代码或文档变更：`host-path-file-client.ts` 解析 `truncated`/`byteLength` 并拒绝；对应单测；本 issue 需求新增 REQ-806 与未决项。
- 验证证据：单元 11 条通过；`pnpm tc` 通过；`check:fork-features`、`check:fork-docs`、`check:architecture-policies` 通过（13 个策略集，四个功能全在）。
- 未解决问题：授权路径上的大文件目前只能拒绝，要支持需要主机提供按 grant 的分块读。
- 下一步：跑真机复验后合入。

### 2026-09-16 把上游接缝压成一行调用

- 本轮目标：降低这个功能长期的上游同步成本。
- 完成内容：13 处接缝里有 5 处是"往上游函数体里插一段逻辑"，是冲突真正会疼的地方。新增 `src/renderer/src/runtime-host-path/host-path-grant-seams.ts`，把这几段逻辑搬进功能自有目录，上游文件里只留一行调用：读 `readHostPathFileForTab`、写 `writeHostPathFileForTab`、弹窗 `resolveAbsoluteTabEntryReach`。
- 代码或文档变更：新增 seams 模块；`runtime-file-read-client.ts`、`runtime-file-mutation-client.ts`、`tab-create-entry-absolute-file.ts` 相应缩减；`fork-features.jsonc` 的 `mustContain` 改指新函数名，`requiredFiles` 与 `dependsOn` 补齐。
- 验证证据：三处接缝的新增行数 13→10、26→7、36→21，结构性改动合计 75→38 行；单元 284 文件 2027 条通过；真机 TC-801 重跑通过（`1 of 1`，标签页仍持有 grant）。`pnpm tc`、`oxlint`、`check:fork-features`、`check:code-quality:changed`(319，与基线同)通过。
- 未解决问题：`check:architecture-policies` 报 1 条 `src/main/runtime/rpc/errors.ts` 的 reference-drift。已在**一行未改**的 `fork/integration` 上复现，成因是 `origin/main` 前进而集成分支尚未同步，与本分支无关，下次 `pnpm sync:upstream` 后消失。
- 下一步：与其余 PR 一起合回 `fork/integration`。

### 2026-09-16 主机发放与客户端消费打通

- 本轮目标：配对客户端能打开主机上 worktree 之外的绝对路径。
- 完成内容：主机新增 `files.grantHostPath` 与策略模块 `src/main/remote-host-path-grant/`；客户端新增 `src/renderer/src/runtime-host-path/`（申请、读、写、过期换发）；`RuntimeFileOperationArgs`、`OpenFile`、编辑器上下文与内容加载器接上 grant；弹窗在 worktree 外改为申请 grant。同时把 2026-09-15 那轮里前提被证伪的"按环境目录校验"一段撤除，只保留"不按路径位置拦截"。
- 代码或文档变更：见 `config/fork-features.jsonc` 的 `remote-host-path-open` 条目（2 个自有目录 + 13 处接缝）；本 issue 全部文档。
- 验证证据：单元 `src/main/remote-host-path-grant` 6 条、`src/renderer/src/runtime-host-path` 10 条、`src/renderer/src/components/tab-bar` 542 条通过；真机 TC-801 通过并带反向对照（摘掉主机 RPC 后同一条用例失败）。`pnpm tc` 通过。
- 未解决问题：保存与 grant 过期只有单测证据，真机未构造；本功能引入 13 处上游接缝，后续 `pnpm sync:upstream` 的冲突面相应变大。
- 下一步：跑完其余门禁，与其他 PR 一起合回 `fork/integration`。

### 2026-09-16 真机暴露的两个实现缺陷

- 本轮目标：记录真机 UI 测试抓到而单测抓不到的两处。
- 完成内容：其一，主机铸造 grant 时没有规范化路径，macOS 上 `/var/...` 与 `/private/var/...` 的差异触发主机自身的 `terminal_file_grant_stale`；改为铸造前规范化，标签页也随之改用主机规范化后的路径命名。其二，编辑器内容加载器有一条既有拒绝「远程工作区不支持外部本地文件」，其前提正是本功能消除的限制，带 grant 的标签页需要豁免。
- 代码或文档变更：`runtime-file-commands-resolve-allowed-terminal-artifact-path.ts`、`tab-create-entry-absolute-file.ts`、`useEditorPanelFileContentLoader.ts`。
- 验证证据：两处修正前后各有一次真机运行，截图在 `.docs/remote-host-path-open-ui-validation/2026-09-16/evidence/`。
- 未解决问题：无。
- 下一步：无。这条记录用于说明为什么这个功能必须有真机验证——两处都通不过单测的自造替身。

## 2026-10-21 上游 orcad 迁移（done）

- 本轮目标：按用户确认迁移 fork 能力，并通过官方同步入口合入上游 `2eae220b2ef`。
- 完成内容：由文件所属 orcad 颁发绝对路径 grant，校验 canonical path 与客户端身份；不跨机器读取同名文件。
- 代码或文档变更：注册表的接缝、依赖与测试随上游结构迁移；未删除或禁用已注册功能。详见集成分支的 `2026-10-21-orcad上游同步.md` 方案。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-21/evidence/`；四目标类型检查、最终 Web 类型复验、三项本地化、功能注册及全部注册功能回归通过；隐藏 Electron + 真实 SSH 隔离 orcad 验收通过。完整记录见 sync-upstream-gates.log、attachment-grant-matrix.log 与 remaining-feature-checks.log。
- 未解决问题：本轮实现无未解决问题；提交后需从干净 integration 复核架构门禁并观察远端构建。不在本次安装用户应用或升级已有远程服务。
- 下一步：推送通过门禁的 integration，跟踪远端检查；保留当前应用及会话。

### 2026-11-21 上游同步到 fa60d0a566（testing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`，冲突都在第一次），保持远程主机上 worktree 之外的绝对路径能由主机发放授权后打开。
- 完成内容：本功能 11 个冲突（UU 7、UD 4）。上游 #39625 删除 `orca-runtime-files.ts`，并把 `runtime-file-command-surface.ts` 改造成构造期的文件命令状态；原来两处 `grantHostPath` 接缝合并为 `src/main/runtime/construction/runtime-file-command-state.ts` 一行 `readonly grantHostPath = bindHostPathGrant(this.runtimeFileCommandHost, this.terminalArtifacts)`，实现留在自有 `remote-host-path-grant/grant-host-path.ts`。`files.ts` 的方法注册搬到 `rpc-method-registry.ts`；`file-grants.ts`、`runtime-file-mutation-client.ts`、`open-file.ts`、`tab-create-entry-*` 等以上游为底重放。`useEditorPanelFileContentLoader.ts`（上游搬到 `editor/loading/`）里带 `runtimeHostPathGrant` 的恢复标签整个跳过上游新增的 `placeAbsoluteTab`。上游删除的 `tab-create-entry-action.test.ts` 中守护远端路径的用例移到自有 `tab-entry-remote-path/tab-create-entry-action-remote-paths.test.ts`。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 13→12 条（9 条换路径，两条 `grantHostPath` 合并为 `runtime-file-command-state.ts` 的 `bindHostPathGrant`）；`tests` 换成自有测试；`dependsOn` 4 条换路径，`runtime-rpc-client.ts`、`runtime-types.ts` 换成 `runtime/files/runtime-file-client-types.ts`、`runtime/rpc/calls/runtime-rpc-call.ts`。合并后没有本功能的单独修复提交。新棘轮基线未登记本功能条目。
- 验证证据：登记 checks 11 文件 34 项通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；冲突解法见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/report-E-files-preview-remote.md`、`phase2-E.tsv`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。SSH 真机抽查通过：omnibox 输入远端 worktree 内与 worktree 外的绝对路径都出现「Open file」并渲染远端内容（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md` 第 8 项，截图 `evidence/ssh-2`～`ssh-7`）。重启后恢复已授权标签没有在真机上看过。
- 未解决问题：跳过 `placeAbsoluteTab` 后，带主机授权的标签恢复时不再挪到持有该路径的工作区（合并前 fork 会挪），这一行为差异没有真机确认。
- 下一步：下次真机回归时补「SSH 打开 worktree 外文件后重启恢复」一例，确认标签落在原工作区且内容可读。
