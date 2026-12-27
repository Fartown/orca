---
title: 项目内多仓库变更查看
document_type: journal
slug: 项目内多仓库变更查看
status: implementing
created: 2026-10-16
updated: 2026-12-27
external_ids: ['Fartown/orca#262']
---

# 项目内多仓库变更查看

## 1. 关键文档链接

| 类型     | 文档                                                         | 状态             | 说明                                                                             |
| -------- | ------------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------- |
| 需求     | [项目内多仓库变更查看](requirements/项目内多仓库变更查看.md) | ready            | REQ-1001～REQ-1007；2026-12-13 收窄为在现有「多仓库项目」上补 5 项，SSH 不在本期 |
| 调研     | [现有功能覆盖与差距](research/现有功能覆盖与差距.md)         | completed        | 2026-12-12 复核：本地多仓库项目已覆盖核心流程，SSH 与 Git 根目录发现等差距待定   |
| 交互     | [本机五项补齐方案](solutions/本机五项补齐方案.md)            | ready            | 筛选条、嵌套仓库卡片、分支比较区块、不完整提示和选择记忆的布局与行为             |
| 方案     | [本机五项补齐方案](solutions/本机五项补齐方案.md)            | ready            | 复用了哪些现有实现、5 项各自的实现方式、接缝与登记                               |
| 测试用例 | -                                                            | pending-decision | 单元测试随实现提交；真实应用验收用例由验证任务编写                               |
| 测试执行 | -                                                            | not-required     | 本轮跑单元测试和仓库检查；真实应用界面验证另开任务                               |

## 2. 决策点记录

### D-001 以一个项目内的仓库列表作为入口

- 日期：2026-10-16。
- 来源：用户描述和右侧 Git 面板截图。
- 已确认目标：主仓库下有三个子仓库时，右侧能列出主仓库和三个子仓库，点击其中一个查看该仓库的 diff 和 MR 情况。
- 范围：同时覆盖本地和 SSH 项目，也覆盖根目录不是 Git 仓库的 folder workspace。

### D-002 本轮先建立需求记录

- 日期：2026-10-16。
- 来源：用户要求“先创建 task-leader issue 需求”。
- 决定：创建需求草稿、Journal、功能登记与文档范围策略；不修改产品代码，不把需求或功能标记为已完成。
- 工作环境：当前未提供 task-leader 技能包，按仓库已有 task-leader 文档契约落盘；没有创建外部平台工单。
- 后续约束：技术方案确定后，再登记真实的 owned paths、seams、dependsOn、代码测试与功能检查命令。

### D-003 现有功能已覆盖本地多仓库项目的核心流程

- 日期：2026-12-12。
- 来源：用户提示“现在有个类似的功能貌似”，要求先核实再决定是否重做。
- 核实结果：上游 main 与 fork/integration 已有 Multi-Repo Projects & Task Folders（#58069、#58175），本地和配对 runtime 主机的右侧 Source Control 已能列出全部成员仓库、切换查看未提交变更与行内 diff、逐仓库提交推送、汇总 PR 状态。
- 决定：本需求不重做现有功能；差距逐条登记在调研文档，范围由用户决定后再进入方案与实现。
- 差距：SSH 主机完全没有；Git 根目录下的子仓库不会自动发现；成员仓库没有分支比较；面板内发现没有不完整提示；仓库选择不记忆。

### D-004 分支重建在最新 fork/integration 上

- 日期：2026-12-12。
- 来源：10 月的草稿停在两个月前的基线，且是浅克隆、没有 origin/main。
- 决定：草稿先完整备份到工作区外的临时目录，再把 `feat/nested-repo-source-control` 重建到 `origin/fork/integration` 640ea02553e；功能登记与架构策略按当前格式重新登记。
- 备份位置：`~/.tmp/nested-repo-source-control-draft-backup-20261212/`。

### D-005 本期补齐本机差的 5 项，不做 SSH

- 日期：2026-12-13。
- 来源：用户在调研给出的三个范围选项中选「补齐多仓库项目本机差的 5 项，不做 SSH，开 PR」。
- 决定：在现有「多仓库项目」上补 Git 根目录下的子仓库自动发现、成员仓库的分支比较、已初始化的 submodule 显示、发现不完整提示、记住上次选中的仓库；覆盖本地项目和配对 runtime 主机。
- 不做 SSH 的原因：用户走配对主机，不走 SSH。SSH 工作区的面板不显示本功能入口。
- 不改项目成员模型：不在打开项目时静默把子仓库加为成员；发现的嵌套仓库在面板里只读。

### D-006 按独立评审意见修复（PR #267 第 1 次打回）

- 日期：2026-12-13。
- 来源：PR #267 的独立评审，逐条给出必须改 1～5、应该改 7～9 和低优先级 10～17。
- 决定：成立的条目全部改掉；修法优先照上游现成做法（成员卡片的 `key`、旧版本主机的提示、远端主机恢复联系后重读、worktree 鉴权、fork 自己的队友方法表）。
- 取舍：嵌套仓库的 PR 状态只在本地项目上显示。配对主机上的嵌套仓库没有在主机登记，按仓库登记查询的现有 PR 接口查不到；评审要求不能读客户端同名路径，所以不显示。
- 取舍：主仓库自己的状态不在本功能里读。面板已经读过主仓库，重复跑 `git status` 的结果会被丢弃。

### 2026-12-13 按评审意见修复（implementing）

- 本轮目标：按 D-006 修 PR #267 的评审意见，追加提交并保持 CI 全绿，不合并。
- 逐条结论：
  - 1 成立，已改：读取状态按「主机 + 工作区」隔离，组件按工作区 id 设 `key`，记忆的选择带自己的键，另一个工作区的值不会出现在当前工作区。
  - 2 成立，已改：嵌套仓库卡片按仓库根目录设 `key`。
  - 3 成立，已改：读取失败保留同一工作区的旧列表并标明原因，带刷新按钮；旧版本主机用 `TaskFolderStatusError` 提示更新；WSL 主机已停止用现有提示；配对主机只在可达时读，恢复联系后重读；允许根之外的路径按 `resolveRegisteredWorktreePath` 放行 git 登记的 worktree。成员卡片里的分支比较在旧版本主机上不显示。
  - 4 成立，已改：配对主机上的嵌套仓库不显示 PR 状态，本机项目照常显示。
  - 5 成立，已改：扫描和 `git status` 只对发现的嵌套仓库执行，主仓库自己不再读。
  - 7 成立，已改：仓库状态重读后，已展开的分支比较重读。
  - 8 成立，已改：「全部」列表里的成员卡片默认收起，展开才读分支比较；PR 描述里「只在选中仓库时读取」的说法已改。
  - 9 成立，已改：扫描循环移到 fork 模块，上游发现文件只加两个 `export`；`teammate-method-classes.json` 恢复原样，4 个方法改由 `fork-teammate-method-classes.ts` 登记；方法名从 `git.` 改为 `nestedRepos.`。
  - 10 已改：深度只在上限之下 2 层内确实有仓库时提示，时间预算只在队列里还有仓库时提示。
  - 11 已改：去掉包裹的 `div`，原有面板内容保持为滚动容器的第一个子节点。
  - 12 部分改：筛选条和列表显示相对路径；「全部」仍只统计嵌套仓库，因为这个区块不读主仓库状态。
  - 13 部分改：记忆键加上主机；localStorage 旧键不回收，保留。
  - 14 部分改：diff 行样式和状态颜色放进 fork 模块 `repo-diff-format.ts`，成员卡片和嵌套仓库卡片都从这里导入（由成员卡片导出会形成循环依赖，CI 的聚焦代码质量插件会拦下）；`repo-working-tree-diff.ts` 与上游 `getCompanionFileDiff` 的差异是按文件路径取 diff 并截断，保留。
  - 15 已改：文件路径不再拒绝以 `-` 开头的名字（Git 调用在 `--` 之后）；未使用的 `oldPath` 参数删除。
  - 16 已改：方案文档的测试文件名、复用清单和接缝清单已更正；文档里的称呼改为中性说法。
  - 17 不改：普通文件夹区块只在本机，是上游现状。
- 代码或文档变更：见本轮提交。
- 验证证据：见本轮提交后的检查输出与 PR #267 的 CI。

### D-007 合入前并入最新基线，并修第二轮独立评审意见

- 日期：2026-12-23。
- 来源：用户要求评审后合入；第二轮独立评审；基线 `fork/integration` 已前进到 7c35167f93。
- 决定：把最新基线合进分支（只追加提交，不改写、不强推），按上游新代码重新接入接缝；评审确认的缺陷修掉、CI 全绿后再合入。
- 上游变化带来的调整：
  - 统一面板 `TaskFolderUnifiedSourceControl.tsx` 上游已重写，选中的仓库由评审会话存储按「主机 + 工作区 + 任务文件夹」记住，本功能不再改这个文件。
  - 成员卡片 `TaskFolderRepoCard.tsx` 上游把行内 diff 拆到 `TaskFolderInlineDiff`，并新增 `statusToken` 与 `diffRefresh`；本功能只加分支比较区块，刷新标记取这两者。
  - PR 徽标新增 `route` 参数；`resolveTaskFolderMemberBaseRef` 不再导出，成员配置的基准改用导出的 `taskFolderAnchorBases` 限定后自行校验。
  - 普通文件夹区块保留上游按文件夹路径隔离的读取状态，只把数据来源换成本功能的 RPC。
- 第二轮评审逐条：
  - 1 成立，已改：时间预算到期时对队列目录往下探 2 层，与深度上限一致。
  - 2 成立，已改：`integration-builds` 的范围白名单不再列本功能路径和两个受保护的上游文件。
  - 3 成立，已改：数量上限只在还能找到仓库时提示。
  - 4 成立，已改：`incomplete` 保留最先达到的上限。
  - 5 成立，已改：证据探测改用与扫描相同的 `probeGitMarker`。
  - 6 成立，已改：嵌套仓库卡片的工作区 diff 随状态重读失效。
  - 7 成立，已改：分支比较里已展开的文件在重读后保持展开并重新读取 diff。
  - 8 成立，已改：读取 hook 不再丢弃最新一次成功结果。
  - 9 不改：选中嵌套仓库时只显示该仓库卡片是方案写明的行为；区块按工作区设 key 是第一轮评审要求的。
  - 10 部分改：面板分区未显示时不读，与上游一致；其余仍是每次挂载读一次。
  - 11 不改：与上游普通文件夹扫描同类，是功能固有行为。
  - 未证实项里改了两条：比较区块的读取键补上主机；成员基准配置只按工作区所属项目查。

## 3. 开发记录

### 2026-12-27 同步上游到 7dd0352956f

- 本轮目标：上游把任务目录的对比基准改成会联网确认的新函数，确认面板刷新不受影响
- 完成内容：对比基准改用上游只看本地引用的候选列表，刷新面板时不联网
- 代码或文档变更：src/main/nested-repo-source-control/repo-branch-compare.ts，依赖登记加一条
- 验证证据：登记的功能检查通过
- 未解决问题：无
- 下一步：随 PR #314 合入

### 2026-12-27 同步上游：成员的分支比较用回配置的基准

- 本轮目标：走查上游的成员面板，确认合并没有带来退化
- 完成内容：实测发现退化：成员配置的基准是 develop，上游面板却和 main 比，多算出 develop 上已有的改动。现在把成员记录里创建分支时的基准交给上游面板，比较结果和配置一致；选成员、看差异、暂存提交都落在成员仓库里
- 代码或文档变更：src/renderer/src/components/nested-repo-source-control/member-comparison-base.ts，一处上游接缝
- 验证证据：本机 7 步、SSH 主机 3 步隐藏窗口走查全过；嵌套仓库列表、分支比较、扫描太深的提示在 SSH 主机上也走过，断开后不自己重连。见 .docs/upstream-sync-ui-validation/2026-12-26/README.md
- 未解决问题：上游记录基准之前建的工作区没有这项数据，按仓库默认分支比，可在面板里另选
- 下一步：无

### 2026-12-27 同步上游：界面走查与中文文案

- 本轮目标：补上一条记录里没做的界面走查
- 完成内容：Git 工作区里的仓库列表、只看一个仓库、差异、分支比较、切走再回来仍选中、扫描太深的提示、深色主题都走查过，没有回归。这个区块原来有 13 条文案在中文界面显示英文，已补中文
- 代码或文档变更：src/renderer/src/i18n/locales/zh.json
- 验证证据：隐藏窗口走查 8 步全过，截图和脚本见 .docs/upstream-sync-ui-validation/2026-12-26/README.md
- 未解决问题：任务文件夹成员用的上游面板没有走查；SSH 主机上的嵌套仓库这次没有重走
- 下一步：用户决定要不要补回成员配置的 base 分支

### 2026-12-27 同步上游：任务文件夹成员改用上游面板

- 本轮目标：并入 2026-12-26 的上游，保住嵌套仓库列表和分支比较
- 完成内容：上游把任务文件夹的成员卡片换成「选仓库 → 完整源码管理面板」，自带分支比较；采用上游界面，撤掉本功能在成员卡片上的接缝。嵌套仓库区块不变；上游删掉的筛选条、PR 徽标和旧版本主机提示改由本功能自带。
- 代码或文档变更：需求第 7 节和方案第 1～3、5、7 节已改成现状
- 验证证据：本功能登记的检查全部通过；界面没有单独走查
- 未解决问题：上游的分支比较不读成员配置的 base 分支，要不要补回由用户决定
- 下一步：用户决定后，或在上游面板里补上配置的基准，或从需求里删掉这一条

### 2026-10-16 创建需求草稿（clarifying）

- 本轮目标：把项目内多个 Git 仓库的查看诉求建成可追踪的需求，先于功能实现。
- 完成内容：记录主仓库加三个子仓库的场景，拆分七条需求，分别写明本地和 SSH 行为及验收条件；记录普通文件夹、GitLab MR、异步结果隔离和扫描不完整等边界。
- 代码或文档变更：新增本目录、功能登记、仅限需求文档的架构策略及 .gitignore 中的文档收录规则；需求索引由生成命令更新。已在当前工作区从 fork/integration 建立 feat/nested-repo-source-control 分支。
- 验证证据：已核对现有扫描器和右侧面板的绑定方式，代码位置见需求文档；check:fork-docs、check:fork-features、本需求的架构范围检查和 git diff --check 通过。完整架构门禁因当前浅克隆缺少 origin/main 基线返回两项 base-missing，未记为通过。证据位于 `.docs/nested-repo-source-control-ui-validation/2026-10-16/`；尚未运行产品测试或真实 App 验收。
- 未解决问题：需求为草稿；扫描边界、列表布局和仓库上下文接入方式待方案阶段确定。没有访问用户的项目或其子仓库，用户现场情况来自本次描述。完整架构门禁需在具备 origin/main 基线的检出中补跑。
- 下一步：审阅需求并形成复用现有能力的技术与交互方案，再进入实施和测试阶段。

### 2026-12-12 复核现有功能并重建基线（clarifying）

- 本轮目标：先查清现在有没有类似功能，再决定要不要做、做什么。
- 完成内容：通读多仓库项目、任务文件夹、统一 Source Control 的主进程与渲染层实现；按 REQ-1001～REQ-1007 逐条对照本地、配对 runtime、SSH 三种主机；把覆盖与差距写进调研文档。
- 代码或文档变更：新增 `research/现有功能覆盖与差距.md`；需求文档的公司项目举例换成中性说法，并指向调研文档；功能登记、架构策略与 .gitignore 收录规则按当前格式重新登记；需求索引由生成命令更新。没有修改产品代码。
- 基线：草稿备份到 `~/.tmp/nested-repo-source-control-draft-backup-20261212/` 后，分支重建到 `origin/fork/integration` 640ea02553e；补齐了 `origin/main` 5b9d231e7e0。
- 验证证据：check:fork-docs、check:fork-features、本需求的架构范围检查和 git diff --check 通过；证据位于 `.docs/nested-repo-source-control-ui-validation/2026-12-12/`。没有运行产品测试或真实 App 验收。
- 未解决问题：SSH 是否仍属本期范围、Git 根目录下的发现是否要做，取决于用户对差距范围的决定；方案、测试用例和实现都还没有开始。

### 2026-12-13 实现本机五项补齐（implementing）

- 本轮目标：按 D-005 在现有「多仓库项目」上补齐 5 项，提交单元测试并通过仓库检查，不做真实应用界面验证。
- 完成内容：写方案文档并落到需求目录；实现 fork 自己的主进程模块（工作区嵌套仓库状态、仓库根目录授权、基准解析与分支比较、工作区与分支文件 diff、4 个 RPC 方法）、共享类型与参数、渲染层客户端、hook 和组件；上游文件只改 10 个登记接缝。
- 代码或文档变更：新增 `src/main/nested-repo-source-control/`、`src/shared/nested-repo-source-control/`、`src/shared/rpc-contract/nested-repo-source-control-params.ts`、`src/renderer/src/nested-repo-source-control/`、`src/renderer/src/components/nested-repo-source-control/`；接缝在 `rpc-method-registry.ts`、`lazy-fork-rpc-method-groups.ts`、`teammate-method-classes.json`、`nested-git-root-discovery.ts`、`task-folder-workspace-status.ts`、`rpc-params-catalog.generated.ts`、`panel-ready.tsx`、`TaskFolderRepoCard.tsx`、`TaskFolderUnifiedSourceControl.tsx`、`FolderWorkspaceNestedReposSection.tsx`；功能登记与架构策略补齐代码路径、接缝、测试和依赖；需求文档收窄范围，方案文档与实现对齐。
- 验证证据：新增 19 个单元测试全部通过，改动涉及的现有测试通过；`pnpm tc:node`、`pnpm tc:web`、`pnpm check:fork-docs`、`pnpm check:fork-features`、`pnpm check:architecture-policies` 通过。`pnpm check:changed` 59 项中 57 项通过，2 项失败且都在本次改动之外：`changed-code quality` 以 `origin/main` 为基准时报 174 条，全部在别的 fork 功能文件里，按 `fork/integration` 基准只查本次改动的 27 个文件时 0 条通过；`unit tests` 里失败的是现有测试 `terminal-agent-prompt-resubmit.test.ts`（`expected 312 to be less than 300`，单独重跑同样失败，与本功能无关）。本机跑该检查需要给 `SWC_NATIVE_BINDING_CACHE` 指一个安全目录，另从上游拉了测试固定的历史标签 `v1.4.199` 并安装了 mobile 依赖。证据位于 `.docs/nested-repo-source-control-ui-validation/2026-12-13/`。
- 未解决问题：没有做真实应用界面验证（本轮明确不做，留给验证任务）；普通文件夹工作区的嵌套仓库列表改用新 RPC 后，扫描深度由 2 变为 3、数量上限由 32 变为 50；发现的嵌套仓库只读，没有提交和推送入口；现有测试 `terminal-agent-prompt-resubmit.test.ts` 在本机失败，原因不在本功能。
- 下一步：issue 已开（Fartown/orca#262）；PR 目标 `fork/integration` 并关联 issue；真实应用验证按方案文档第 7 节的界面清单和测试项目造法另开任务。

### 2026-12-13 按评审意见修复（implementing）

- 本轮目标：按 D-006 修 PR #267 的评审意见，追加提交并保持 CI 全绿，不合并。
- 完成内容：见 D-006 的逐条结论；扫描循环移到 fork 模块，方法名改为 `nestedRepos.*`，读取状态按主机和工作区隔离，旧版本主机与失联主机各有提示，配对主机上的嵌套仓库不显示 PR 状态，主仓库状态不再重复读取。
- 代码或文档变更：见本轮提交。
- 验证证据：本功能 5 个测试文件 36 个用例全部通过；改动涉及的现有测试（队友方法普查、RPC 注册、lazy 分组等 286 个文件）通过；`pnpm tc:node`、`pnpm tc:web`、`pnpm check:fork-docs`、`pnpm check:fork-features`、`pnpm check:architecture-policies`（工作区和 `origin/fork/integration` 基准）通过；按 `fork/integration` 基准的改动代码质量 0 条。`pnpm check:changed` 59 项中 56 项通过，3 项失败都在本次改动之外：`format` 报的两个文件已格式化（复跑通过）；`changed-code quality` 以 `origin/main` 为基准时报 176 条，全部在别的 fork 功能文件里；`unit tests` 失败的 4 个文件（5 个用例）在不含本轮改动的 44861a27bf 上同样失败。证据位于 `.docs/nested-repo-source-control-ui-validation/2026-12-13/`。

### 2026-12-23 合入前并入最新基线并修第二轮评审意见（implementing）

- 本轮目标：按 D-007 把最新基线合进分支、修掉第二轮评审确认的缺陷，通过检查和 CI 后合入。
- 完成内容：解决 7 个文件的合并冲突并重新接入接缝；按 D-007 修评审意见；方案文档和功能登记同步到上游新接口。
- 代码或文档变更：合并提交里一并完成冲突解决、重新接入和本轮修复。
- 验证证据：本功能 5 个测试文件 38 个用例通过；`pnpm tc:node`、`pnpm tc:web`、`pnpm check:fork-docs`、`pnpm check:fork-features`、聚焦代码质量插件通过；按 `fork/integration` 基准的架构策略与改动代码质量检查、PR #267 的 CI 结果见 PR 描述。
