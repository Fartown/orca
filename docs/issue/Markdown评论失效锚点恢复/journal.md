---
title: Markdown评论失效锚点恢复
document_type: journal
status: testing
external_ids:
  - 'Fartown/orca#79'
  - 'Fartown/orca#171'
  - 'Fartown/orca#249'
  - 'Fartown/orca#326'
created: 2026-11-06
updated: 2026-12-29
---

# Markdown评论失效锚点恢复

## 1. 关键文档链接

| 类型     | 文档                                            | 状态         | 说明                                 |
| -------- | ----------------------------------------------- | ------------ | ------------------------------------ |
| 需求     | [需求](requirements/requirement.md)             | ready        | REQ-7901 至 REQ-7903                 |
| 交互     | -                                               | not-required | 复用评论卡片与面板，交互见方案       |
| 调研     | -                                               | not-required | 已有真实数据和安装包复现             |
| 方案     | [定位与更改位置](solutions/定位与更改位置.md)   | ready        | 选文证据、卡片状态和工作区保存       |
| 测试执行 | [本地与SSH](tests/runs/2026-11-06-本地与SSH.md) | completed    | 同版本真实界面、主机读回、原事件回放 |
| 测试用例 | [锚点与评论访问](tests/cases/锚点与评论访问.md) | ready        | 本地和 SSH                           |

## 2. 决策点记录

### D-002 原文改了几个字时评论留在原处，门槛 80%

- 日期：2026-12-29
- 背景：文档整份重新生成时，路径里换一个版本号，评论就归到已过期；用户问「明明还在啊」。此前只认一字不差的原文，是因为 Fartown/orca#249 里评论被挪到远处的相似文字
- 最终决定：门槛 80%，只在写评论时的标题下找，只有一段达标才留；表格里的行仍要一字不差；一字没变时不标记
- 原因：用户看过两档的数字后说「用0.8吧」。标题范围、只认一段、排除没变的邻段，挡住 #249 那种挪到远处的情况
- 影响范围：阅读视图、编辑视图、分享页、发给智能体的文字和命令行；选文被重新分段时改为标「原文改过」

#### 备选项

- 门槛 90%：改过的认出约三成，误认约 0.4%
- 门槛 80%：改过的认出近六成，误认约 4%

#### 关联文档与需求点

- 无

### D-001 失效定位不能隐藏评论

- 日期：2026-11-06。
- 背景：旧行号未命中时在布局阶段丢弃了持久化评论。
- 备选项：清空计数/自动删除；复用引文匹配并保留失效卡片。
- 最终决定：采用后者。
- 原因：用户仍需要访问和处理原评论，不能丢失内容。
- 影响范围：REQ-7901、REQ-7902、REQ-7903；不改变存储协议或执行主机身份。
- 机器归属：本地文件与评论归本地主机，SSH 场景归原执行主机；客户端仅对已加载文本计算位置，继续使用原主机 RPC。无新增配置、服务、端口、环境变量或定时器；验证中的 SSH localhost 端口属于测试主机，认证转发仅属于隔离测试。

## 3. 开发记录

### 2026-12-29 原文改了几个字时评论留在原处（testing，Fartown/orca#326）

- 本轮目标：文档小改以后，评论不再归到已过期
- 完成内容：新增一种结果「原文改过」，仍在待处理，下划线、气泡、行号跟到新的文字。渲染视图、分享页和按源文件找行号的命令行共用一个查找。阅读视图没认出外面包了一层的表格，一并修好
- 代码或文档变更：src/shared/markdown-review-anchor-recovery/edited-passage.ts、text-similarity.ts，markdown-position.ts，markdown-source-lines.ts
- 验证证据：用本仓库文档的真实修改重放：969 段被改过的文字里留住 556 段，此前全部过期，最慢 3.2 ms，抽看的 14 对没有认错；分享页两种浏览器引擎 34 项、桌面应用两种视图 26 项、SSH 工作区 13 项和仓库的端到端用例通过。见 .docs/comment-edited-passage-ui-validation/2026-12-29/
- 未解决问题：整段重写或标题改名时仍归已过期，这是有意的
- 下一步：合入后随集成包发布

### 2026-12-25 预览和富文本两边都找得到笔记，写到一半文档变了字不丢

- 本轮目标：没有文字的整块能加笔记；列表、引用、高亮块、分栏里每一段的笔记两边都对得上；智能体改文档时不打断正在写的笔记
- 完成内容：整块画板、网页、图片按引文认，用了几处的记着是第几处。富文本按预览同样的分段取证据，旧笔记找不到时再按整块找一次。预览里输入框跟着那一段走，字和光标都在；那一段被改掉时提交会说明，重选文字接着用打过的字。富文本提交时用选区现在的位置
- 代码或文档变更：分支 feat/markdown-html-box；方案 定位与更改位置
- 验证证据：单测对照改动前会失败；本机和 SSH 实测加、挪、删、重启，笔记都在原来那一块
- 未解决问题：写在文档里的源码改了以后，它那条笔记会说没找到原文
- 下一步：随 Markdown 嵌入块一起评审

### 2026-12-25 登记重新定位操作（testing）

- 本轮目标是修复完整单测发现的状态操作清单不一致。
- 完成内容为登记已有的 `moveMarkdownNote`，保持运行时操作与静态规则一致。
- 代码或文档变更包括 `app-store-action-keys.mjs`、对应的功能接缝及路径登记和本记录。
- 验证证据为原有 `src/renderer/src/store/actions.test.ts` 修前报缺少这一项，修后 3 项通过。对照见 `.docs/comment-fixes-ui-validation/2026-12-24/build/land/action-{before,after}.log`。
- 未解决问题与之前的实机覆盖限制相同。没有修改 UI、存储行为或测试预期。
- 下一步由 PR 运行完整单测及汇总检查。

### 2026-12-25 原段身份与同段选文重试（testing）

- 本轮目标：修复两侧短摘录相同导致的错挂，以及独立预览选区收起后无法查收原有记录的问题。
- 完成内容：页面和源码核验共用段落序列与首尾偏移摘要，完整段落冲突先排除。同段重复词与跨段重复词分别核对。预览新建重试以草稿中的原区间与原段核验，继续使用第一次的操作号和定位证据。
- 代码或文档变更：更新定位器、预览新建、工作区位置字段及版本比较，登记共享摘要函数，补充需求、方案和用例。
- 验证证据：定向测试 31 项、登记测试 43 项通过。预览表单 9 组重试和页面与源码 30 组定位对照通过，覆盖原文恢复、完整移动、长选区、重分段与同段重复。见 `.docs/comment-fixes-ui-validation/2026-12-24/evidence/private-span-*` 和 `private-repeated-retry-fixed.json`。
- 未解决问题：没有分段证据的历史记录不能还原保存时的分段方式。本次不迁移旧记录。
- 下一步：结合本机和 SSH 的应用验证与独立复审核对交付结果。

### 2026-12-24 跨格选文、重试和编辑草稿（testing）

- 本轮目标：复核跨单元格摘录、文末变化后的新建重试，以及主机换位、删除时编辑输入消失的问题。
- 完成内容：按结构边界分隔可见文字，重试沿用初始操作号与定位证据。Markdown 编辑器按工作区和文件保留原版本与输入，卡片跨段移动后继续显示草稿，删除后只允许复制或放弃。
- 代码或文档变更：可见文字映射、两个编辑器宿主、卡片编辑状态、独立预览提交、冲突提示、需求、方案、用例和功能登记。
- 验证证据：跨格公式和纯文本的私人、分享摘要一致，导入均精确命中。丢回执后仅改文末，两次请求由两个 ID 改为相同 ID。两种编辑器的删除、换位和正文冲突六次均保留输入。定向测试 4 文件 28 项通过。详见 `.docs/comment-fixes-ui-validation/2026-12-24/evidence/private-{cell,retry,edits,recheck}-*`。
- 未解决问题：编辑草稿保留在当前编辑器生命周期内，未引入关窗后的草稿持久化。
- 下一步：核对本机、SSH 联合运行证据和独立复审结果。

### 2026-12-24 重复选文与主机保存确认（testing）

- 本轮目标：核实重复段和行内公式的摘录差异，避免兼容写入或并发操作损坏私人笔记。
- 完成内容：保留创建时无法区分的选文状态，按完整邻段核实重复位置。独立预览忽略隐藏公式副本。Markdown 和 HTML 带位置笔记在写前检查主机能力，写后核对同一 ID，冲突保留主机版本和编辑草稿，新增重试复用 ID。联合 SSH 实测发现选区验证时的推送会替换旧草稿的基线，已在动作入口和队列执行前核对最初版本。无基线全量请求保留已有位置。旧主机拒绝单笔定位写入时，保存层只发一次升级提示，预览和富文本不再用通用失败消息盖住它。
- 代码或文档变更：更新定位器与预览选择、工作区写队列入口、主机合并和能力声明、编辑冲突提示、功能登记、架构清单、需求、方案和用例。
- 验证证据：使用真实预览插件生成公式，再与分享页摘录及摘要对照。63 字边界和 64 字邻段冲突均由错误命中改为歧义。首轮定向测试 6 文件 30 项通过。补充保存时歧义和旧记录兼容后，登记测试 4 文件 38 项通过。补充主机推送先于提交的并发验证后，登记测试 4 文件 40 项通过。详见 `.docs/comment-fixes-ui-validation/2026-12-24/evidence/private-*.{txt,log}`。
- 未解决问题：旧记录无法追溯保存时是否存在无法区分的候选。本轮联合应用验收单独留证。
- 下一步：核对联合构建中本机和 SSH 的主机文件、重开、冲突草稿和旧主机拒绝写入。

### 2026-12-24 核对原文并更改私人笔记位置（done）

- 本轮目标：继续处理 #171 和 #249 的重复文本误挂、原段改写及删除后的定位，支持私人笔记重新选文。
- 完成内容：富文本和独立预览共用定位，区分原文、改写、删除、隐藏、歧义与缺失。增加预览、取消、确认和最初选文查看，保留导入副本，工作区保存和发送快照校验版本。
- 代码或文档变更：新增工作区定位字段与解析器，适配两处预览、主机写入和文案，更新注册、架构预算、需求、方案和用例。
- 验证证据：定位、持久化及并发 25 项，移动端相关测试 5 项，类型检查、本地化、架构和功能登记通过。隐藏 Electron 在本机和 SSH 的 Git 工作区、直接文件夹及文件夹仓库中验证富文本与独立预览更改位置、最初选文查看和导入副本保留。证据目录见 `.docs/markdown-review-positions-ui-validation/2026-12-24/`。
- 未解决问题：只渲染部分内容的大文档无法依靠当前 DOM 核实全文，保留笔记并暂不接受该预览中的更改位置。
- 下一步：随关联分支复查公开评论与私有副本的兼容性，发布前核对主机和客户端版本。

### 2026-12-10 无上下文评论不再被挪到远处的相似文字（testing，Fartown/orca#249）

- 本轮目标：用户反馈分享页评论位置不对；排除样式问题（Fartown/orca#246）后，回放一篇 19 条评论的真实文档，查清剩余卡片停错位置的原因。
- 完成内容：回放发现 2 条没有保存上下文的旧评论，原文被小改后模糊定位跳到 170 多行外另一节的相似文字旁（引用「生成页，右侧 History」的评论落到标题「5. 生成页右侧 History」）。原因是模糊定位给行距的权重最多 0.03，远处相似度略高的候选总是胜出。修复：评论没有上下文、候选不在同一节且离原行超过 80 行时，相似度低于 0.93 的候选不采用，退回原行附近停靠并继续标「原文已变更」。桌面端审阅笔记与分享页共用该引擎，两处同时生效；不改存储与协议，本机与 SSH 主机上的评论走同一段客户端计算。
- 代码或文档变更：`src/renderer/src/components/markdown-review-anchor-recovery/markdown-review-anchor-fuzzy.ts`、`markdown-review-anchor-matcher.test.ts`、本记录与 `docs/issue/README.md`。
- 验证证据：定位引擎与分享页锚点单元测试 3 文件 26 项通过；反向验证：去掉新规则后新增用例失败。同一篇真实文档回放：2 条回到原章节（3.3、4.7），其余 17 条落点不变。回放脚本见 `.docs/share-comment-anchor-ui-validation/2026-12-10/scripts/stale-anchor-replay.mts`。
- 未解决问题：该文档里 8 条 11-09 的旧评论引用的文字已整段删除，只存了旧行号，文档重排后旧行号指向无关章节，现有数据无法还原其位置；修复后的真实页面截图未做；80 行与 0.93 两个阈值只在这一篇文档上校过。
- 下一步：创建 PR 关联 Fartown/orca#249。

### 2026-12-01 多级评论定位与失效评论就近停靠（testing，Fartown/orca#171）

- 本轮目标：解决失效评论统一堆在文档最顶部（`top: 0`）、重复词移位盲取第一处以及桌面端高亮/点击跳转与卡片定位分裂的问题（Fartown/orca#171）。
- 完成内容：新增无 DOM/Tiptap 依赖的通用多级评论定位引擎（精确匹配与上下文/标题/就近行号消歧、局部原块优先防 >200 高频词截断、双侧前缀+后缀钳夹、2-gram/LCS 模糊重定位、单侧强上下文兜底、章节/原行号/最近邻块停靠，并区分纯图片/图表内容块与真正空文档）；桌面端富文本预览通过文档级索引与每评论结果缓存统一驱动卡片定位、正文高亮与点击卡片滚动（点击失效卡片也可滚到参考块且不误闪无关文字），空白归一化改为全量 Unicode `/\s/`。不改变存储格式与 RPC 协议。
- 代码或文档变更：`src/renderer/src/components/markdown-review-anchor-recovery/` 新增 `markdown-review-anchor-document.ts`、`markdown-review-anchor-similarity.ts`、`markdown-review-anchor-exact.ts`、`markdown-review-anchor-pinch.ts`、`markdown-review-anchor-fuzzy.ts`、`markdown-review-anchor-matcher.ts`、`rich-markdown-anchor-document.ts` 及 `markdown-review-anchor-matcher.test.ts`，更新 `review-anchor-position.ts` 与 `review-anchor-position.test.ts`；新增 2 条上游接缝 `rich-markdown-review-annotations.ts` 与 `useRichMarkdownReviewRailController.ts` 并登记到 `config/fork-features.jsonc`、`config/architecture-policies.jsonc`；更新本记录与 `docs/issue/README.md`。
- 验证证据：`markdown-review-anchor-recovery` 单元测试 2 文件 20 项通过；`pnpm check:changed --base=fork/integration` 全部门禁与四目标类型检查通过；`pnpm check:architecture-policies`、`pnpm check:fork-features`、`pnpm check:fork-docs` 通过。
- 未解决问题：未新增桌面端存储字段 `anchorContext`（遵循既有协议不变约束）；Electron 完整 e2e 未在本轮执行。
- 下一步：推送分支并创建 PR 关联 Fartown/orca#171，等待 CI 通过与合入。

### 2026-11-21 上游同步到 fa60d0a566（done）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`，冲突都在第一次），保持锚点失效的评论不被隐藏（D-001）。
- 完成内容：本功能 4 个冲突（UU，含桌面 en/zh 词条表）。上游把富文本评论代码搬到 `editor/rich-markdown/review/`；`rich-markdown-review-note-positioning.ts` 保留 fork 的 `resolveMarkdownReviewAnchorPosition`，没有带入上游新增的 `findLast` 定位；`RichMarkdownReviewNoteLayer.tsx` 以上游为底重放失效标记。两边规则有冲突：上游把落在分隔行或超出文末的评论挂到上一块，fork 标为「原文已变化」且有自有测试锁定，本轮按 fork 规则保留。checks 原来顺带跑的 `rich-markdown-review-rail-blocks`、`rich-markdown-review-note-layout`、`rich-markdown-comment-blocks` 三个上游测试被上游删除（#38037），fork 未改过它们。合并后 e2e 修复提交 `69754a5a3f`：上游的评论写入接口新增归属参数，e2e 写入评论时传本机工作区归属（`authority.endpoint.kind: self`）。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 3 条换路径（mustContain 不变）；checks 只留自有目录；`dependsOn` 5 条换路径。`tests/e2e/markdown-review-anchor-recovery.spec.ts`。新棘轮基线未登记本功能条目。
- 验证证据：登记 checks 1 文件 8 项通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；冲突解法见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/report-E-files-preview-remote.md`、`phase2-E.tsv`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。真机抽查（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md`）未覆盖本功能，本机与 SSH 都没有做；`69754a5a3f` 改过的 e2e 在资料里没有运行记录。
- 未解决问题：上游与 fork 对「分隔行/文末评论」的处理不同，本轮保 fork，是否改随上游待定；e2e 修改后未见运行结果。
- 下一步：跑一次 `tests/e2e/markdown-review-anchor-recovery.spec.ts` 确认通过；需要时再定是否采用上游的挂上一块规则。

### 2026-11-06 实现与验证（done）

- 本轮目标：修复 Issue #79 并完成本地和 SSH 验证。
- 完成内容：在行号失效时复用引文匹配；引文移除或无法测量时保留卡片，显示原文已变更，复用卡片尺寸观察避免状态文案换行后重叠；原编辑、删除和主机写入路径保持。
- 代码或文档变更：功能拥有的锚点模块、三个上游接缝、中英文文案、注册和架构预算；需求、用例及 Test Run。
- 验证证据：21 项单测、四目标类型检查；本地和 paired UI 两项通过，认证 SSH 转发 UI 一项通过；原事件数据回放为计数 1、卡片 1，窗口隐藏且无焦点。详见测试执行文档。
- 未解决问题：用户正在运行的正式包尚未包含本轮变更；发布包需要随 integration 出包。
- 下一步：提交前最终门禁、PR CI 与合入。

### 2026-11-06 登记（implementing）

- 本轮目标：完成修复、真实验证与 PR 合入。
- 完成内容：确认 Issue #79 尚未修复；从最新 fork/integration 建立独立工作区并登记范围。
- 代码或文档变更：功能登记、接缝预算、需求、用例。
- 验证证据：2026-11-03 同版本 preview.68 复现：计数 1、展开后卡片 0；旧行号落在 248 与 250 之间。
- 未解决问题：实现及本地、SSH 验收尚待执行。
- 下一步：实现、门禁、真实验证、提交与合入。
