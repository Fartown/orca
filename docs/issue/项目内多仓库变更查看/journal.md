---
title: 项目内多仓库变更查看
document_type: journal
slug: 项目内多仓库变更查看
status: clarifying
created: 2026-10-16
updated: 2026-12-12
external_ids: []
---

# 项目内多仓库变更查看

## 1. 关键文档链接

| 类型     | 文档                                                         | 状态             | 说明                                                                           |
| -------- | ------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------ |
| 需求     | [项目内多仓库变更查看](requirements/项目内多仓库变更查看.md) | draft            | REQ-1001～REQ-1007，主仓库、子仓库、diff、MR/PR 与主机边界                     |
| 调研     | [现有功能覆盖与差距](research/现有功能覆盖与差距.md)         | completed        | 2026-12-12 复核：本地多仓库项目已覆盖核心流程，SSH 与 Git 根目录发现等差距待定 |
| 交互     | -                                                            | pending-decision | 需求已描述仓库列表和点击切换；具体布局待方案阶段确定                           |
| 方案     | -                                                            | pending-decision | 先核实扫描、Git 上下文与 review 状态的复用方式                                 |
| 测试用例 | -                                                            | pending-decision | 方案确定后编写本地、SSH、folder workspace 和混合版本用例                       |
| 测试执行 | -                                                            | not-required     | 本轮只创建需求，尚无功能实现可供验收                                           |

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

## 3. 开发记录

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
