---
title: 工作区恢复占位收敛
document_type: journal
status: testing
created: 2026-10-30
updated: 2026-12-27
external_ids:
  - 'Fartown/orca#239'
  - 'Fartown/orca#312'
---

# 工作区恢复占位收敛

## 1. 关键文档链接

| 类型     | 文档                                      | 状态         | 说明                               |
| -------- | ----------------------------------------- | ------------ | ---------------------------------- |
| 需求     | [恢复与收敛](requirements/requirement.md) | ready        | 本地、SSH、数据保留                |
| 交互     | -                                         | not-required | 保留现有布局和工作区入口           |
| 调研     | -                                         | not-required | 已有只读诊断和现有源码回放证据     |
| 方案     | -                                         | not-required | 复用现有恢复占位构建和主机目录接线 |
| 测试用例 | [恢复与目录](tests/cases/恢复与目录.md)   | ready        | 覆盖 REQ-2001 至 REQ-2003          |

| 测试执行 | [本地与SSH](tests/runs/2026-10-30-本地与SSH.md) | completed | 隐藏实例、实际目录、重启与SSH认证转发 |

## 2. 决策点记录

### D-002 主机删除项目后，未保存文字恢复并立即提示

- 日期：2026-12-27
- 背景：上游让执行主机持有布局后，主机删除项目会关闭客户端里的标签和文件，侧栏占位不再保留。旧需求要求保留带名称的恢复容器。
- 最终决定：恢复并立即提示。用户 2026-12-27 选择「恢复并立即提示（推荐）」
- 原因：主机已经没有这个项目，继续显示会让人以为还能用；文字不丢、当下有提示即可
- 影响范围：REQ-2003、TC-2003、TC-2004、端到端第二条用例。产品代码由上游 stablyai/orca#84778 提供，本功能不另写

#### 备选项

- 恢复并立即提示：采用上游的恢复方式，删除当下弹出可重新打开的提示
- 保留侧栏占位：在客户端继续显示已删除的项目

#### 关联文档与需求点

- 无

### D-001 只对实际内容创建恢复占位

- 日期：2026-10-30。
- 背景：历史选择字段生成无内容占位。
- 备选项：仅隐藏 Unknown；按恢复内容及成功主机目录收敛。
- 最终决定：采用后者，保留编辑内容和既有 host 归属。
- 原因：修复重复产生链路，避免删除用户内容。
- 影响范围：REQ-2001、REQ-2002、REQ-2003；恢复文件、主机目录接线和功能拥有模块。
- 机器归属：客户端只读写自身会话和恢复容器；执行主机继续拥有项目目录、工作区文件及进程。无新端口、环境变量、配置、服务或协议；沿用连接层可达结论和既有 RPC。

## 3. 开发记录

### 2026-12-27 主机删除项目时提示未保存文字

- 本轮目标：主机删除项目后，未保存文字立即有提示、可重新打开，重启不重复恢复
- 完成内容：随上游同步带入提示与恢复。真机确认四种情况：点重新打开后文字落进另一个项目的新文件，重启后只有一份；不点则重启后自动恢复；主机上一个项目都不剩时文字留在客户端，有了项目后再重启一次即恢复；在客户端自己的对话框里确认删除，不提示也不恢复
- 代码或文档变更：需求、方案、用例改写；tests/e2e/workspace-session-recovery.spec.ts 第二条按新行为重写，本功能没有产品代码改动
- 验证证据：端到端 2 条在本地和 SSH 转发下都通过；四种情况本地走查，其中三种在 SSH 转发下也走查（主机上没有任何项目的情况只跑了本地）。截图和日志在 .docs/upstream-sync-ui-validation/2026-12-27/evidence/
- 未解决问题：无
- 下一步：随 PR 合入

### 2026-12-27 同步上游后：与上游离线项目清单规则并存

- 本轮目标：上游开始保存配对主机的项目清单，确认两套规则不冲突
- 完成内容：主机清单里没有的项目不显示（上游）；没有实际内容的历史选择不生成工作区（本分叉）
- 代码或文档变更：上游用例里打开的工作区补上一个标签并登记接缝
- 验证证据：终端会话恢复与占位相关测试通过
- 未解决问题：配对主机删除项目时客户端未保存草稿的去留待用户决定
- 下一步：随 2026-12-26 上游同步合入

### 2026-12-27 同步上游到 c032b848d75

- 本轮目标：确认恢复占位行为没有新的变化
- 完成内容：配对主机删除项目后，客户端侧栏整个项目消失、未保存草稿一起清掉。和 12-18 同步后一样，不是这次引入
- 代码或文档变更：无
- 验证证据：tests/e2e/workspace-session-recovery.spec.ts 在英文界面下仍停在同一处断言，记录见 .docs/upstream-sync-ui-validation/2026-12-26/README.md
- 未解决问题：接受主机删除即权威删除，还是在主机侧保留未保存草稿，仍待用户决定
- 下一步：用户决定后改用例和需求，或在主机侧补保留

### 2026-12-18 上游同步到 2a1cb763a8（testing）

- 本轮目标：`fork/integration` 从 `175ea8ca75f` 合入上游到 `2a1cb763a8`，确认恢复占位仍只按实际内容创建、按在线主机目录收敛。
- 完成内容：接缝 `runtime-repo-catalog-actions.ts`、`all-host-repo-catalog-actions.ts` 合并前后一致，登记的 2 个单测文件 7 项通过。上游 `b7c176b0faf`（#63447）让布局一律由主进程持有后，配对主机删除项目会把该工作区的标签、打开的文件和未保存草稿从主机会话移除并通知客户端清空；本功能随后看到没有可恢复内容，项目行不再保留。设计文档「会话、草稿、恢复容器在客户端」的前提对新版配对主机不再成立。
- 代码或文档变更：本功能没有代码改动。
- 验证证据：`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-12-18/README.md`「第二条」：删除前标签 1、打开文件 1、草稿保留；`projectHostSetup.delete` 返回后三者为 0，清空发生在主机的 removed 布局帧上；合并前提交同一探针全部保留。
- 未解决问题：e2e `tests/e2e/workspace-session-recovery.spec.ts` 用例「retains a named remote editor through catalog removal and client restart」合并后失败。待决定：接受主机删除即权威删除（改用例与需求适用范围），或在主机侧保留带未保存草稿的会话。
- 下一步：按决定改用例与需求，或另开 issue 做主机侧保留。

### 2026-12-10 已迁移的 WSL 项目按实时目录清理（testing）

- 本轮目标：修复 #239。发行版更换后，恢复占位不得让失效项目看起来仍在主机目录里。
- 完成内容：客户端按迁移记录与目标发行版识别缺项，不再为它合成仓库。保留工作区行供现有清理逻辑判断，空列表不删绑定，非空列表确认缺项后保留标签。主机仍拥有目录、文件和进程，未新增连接或读取。
- 代码或文档变更：恢复目录模块、迁移查询依赖登记及 TC-2002。同一套逻辑覆盖单主机刷新和全主机刷新。
- 验证证据：原始失效绑定用例复现后通过，连同目录恢复共 13 项。记录见 `.docs/workspace-session-recovery-ui-validation/2026-12-10/`。
- 未解决问题：本机为 macOS，发行版替换经真实 store 和 WSL 主机夹具验证，未执行 Windows 发行版卸载。
- 下一步：随合入检查复核其他平台。

### 2026-11-21 上游同步到 fa60d0a566（testing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`），保持恢复占位只按实际内容创建、按在线主机目录收敛。
- 完成内容：本功能没有合并冲突。上游把 `workspace-terminal-hydration.ts` 搬到 `store/terminals/hydration/`，接缝内容原样在；`workspace-record-selectors.ts` 被上游拆走，接缝文件 `all-host-repo-catalog-actions.ts`、`runtime-repo-catalog-actions.ts` 里 `selectWorktreesByRepo` 的导入改到 `../workspaces/catalog/workspace-record-fields`（文件位置与 mustContain 不变）。checks 原来顺带跑的 5 个上游测试（`workspace-terminal-placeholders`、`workspace-session-host-persistence`、`workspace-session-ssh-partition-ownership`、`repos-all-hosts`、`repos-catalog-reconciliation`）被上游删除（#41057、#38845、#39451），fork 从未改过它们，checks 只留功能自有目录。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 1 条换路径；checks 去掉上述 5 个已删测试路径；`dependsOn` 4 条换路径，`workspace-record-selectors.ts` 换成 `src/renderer/src/store/workspaces/catalog/workspace-record-fields.ts`。合并后没有本功能的单独修复提交。新棘轮基线未登记本功能条目。
- 验证证据：登记 checks 2 文件 7 项通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；登记改动依据见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/phase2-F.tsv`、`decisions.tsv`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。真机抽查（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md`）未覆盖本功能，本机与 SSH 都没有做。
- 未解决问题：checks 少了 5 个上游测试后，本功能只剩自有目录 7 项单测守护；同步后的构建没有做本机或 SSH 恢复占位的真机复验。
- 下一步：下次真机回归时按「恢复与目录」用例补本机与 SSH 各一轮。

### 2026-10-30 实现与验收（testing）

- 本轮目标：阻止历史记录复活占位，完成主机范围收敛和数据保留验证。
- 完成内容：内容筛选和成功目录接线；复用既有占位构建和 workspace selector；保留原 repo 对象及其名称、元数据与主机归属；补齐本地、SSH 和重启验证；SSH 验证脚本使用跨平台 process-host 封装，重跑通过。
- 代码或文档变更：功能拥有模块、三个上游接缝、注册和架构策略、需求、设计、用例及 Test Run。
- 验证证据：141 项回归、四目标类型检查、三项本地化、架构/功能/文档/代码质量与相关 ratchet；本地隐藏 Electron 两项、真实 SSH TCP 转发一项通过；原截图数据回放 Unknown 3→0。完整证据见 Test Run。
- 未解决问题：原主机不再登记项目时，文件访问仍按既有提示降级；用户当前运行的正式包尚未更新。
- 下一步：提交 PR，推进 CI 全绿并按 fork 流程合入；正式包交付后继续验证用户运行态。

### 2026-10-30 登记（implementing）

- 本轮目标：按 fork 流程修复重复 Unknown。
- 完成内容：从最新 Fartown/fork/integration 创建独立 worktree，完成根因与保留边界核对。
- 代码或文档变更：功能、接缝与架构登记，需求和用例。
- 验证证据：既有 .docs/unknown-sidebar-ui-validation/2026-10-30/ 中的运行中快照与三组 Unknown 离线回放。
- 未解决问题：实现和本地、SSH 真机验收待完成。
- 下一步：实现、门禁、PR 与 CI。
