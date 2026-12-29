---
title: 自托管产物后端
slug: 自托管产物后端
status: testing
created: 2026-09-05
updated: 2026-12-29
external_ids:
  - 'Fartown/orca#84'
  - 'Fartown/orca#87'
  - 'Fartown/orca#93'
  - 'Fartown/orca#167'
  - 'Fartown/orca#172'
  - 'Fartown/orca#246'
  - 'Fartown/orca#297'
  - 'Fartown/orca#307'
  - 'Fartown/orca#322'
  - 'Fartown/orca#324'
  - 'Fartown/orca#326'
---

# 自托管产物后端 Journal

## 2026-12-29 HTML 分享页配色与 Markdown 两侧回弹

- 本轮目标：消除分享页正文与评论栏的明暗冲突，让目录和评论栏随正文一起回弹。
- 完成内容：浏览器把阅读偏好传入 iframe，按网页声明及 `html`、`body` 合成底色调整当前页外框，保留原文样式与阅读偏好。桌面 Markdown 两栏和开关与正文共用网格，通过吸顶定位保持正常滚动位置。文件和分享服务仍由本机或 SSH 主机持有，主题与布局仅在读者浏览器处理。
- 代码或文档变更：`ShareHtmlViewer.tsx`、`share-html-theme.ts`、`reader/share-theme.ts`、`reader/share-reader.css`、复用颜色工具的依赖登记和分享功能验收用例。
- 验证证据：`.docs/share-html-theme-ui-validation/2026-12-29/`。本机与回环 SSH 的分享服务分别验证 12 种 HTML 在两种偏好下的表现。桌面三栏模拟下拉 70 CSS 像素后同步复位，另验正常滚动、目录独立滚动、收起再展开和手机布局。前端类型检查和分享功能 168 项测试通过。
- 未解决问题：Linux Chromium 能验证页面位移，无法复现 macOS 触控板的原生回弹动画。
- 下一步：在 macOS 触控板上复核原生回弹。

## 2026-12-10 修复分享页评论卡片掉到正文末尾（Fartown/orca#246）

- 本轮目标：testing；用户反馈分享页评论「又对不到位置上了」，宽屏下卡片全部排在正文最末尾。
- 完成内容：根因是上游 #61295 把 `rich-markdown-editor.css` 等样式表从 `main.css` 挪到组件里按需引入，分享页按 `main.css` 的引用清单打包应用样式、又不渲染富文本编辑器组件，`.rich-markdown-review-note-layer` 与 `.rich-markdown-review-note-card` 的绝对定位规则不再进入分享页样式表，2026-12-10 同步上游后卡片落回文档流。评论定位逻辑本身没有问题（下划线位置始终正确）。修复：`viewer.css` 显式引入 `rich-markdown-editor.css`；构建脚本新增产物样式表必备规则检查（评论栏定位、评论卡、预览、目录、KaTeX），缺任何一条构建失败。
- 代码或文档变更：`src/renderer/src/components/self-hosted-artifacts/share-viewer/viewer.css`、`config/scripts/build-artifact-share-viewer.mjs`、本记录与 `docs/issue/README.md`。
- 验证证据：`build-artifact-share-viewer.test.mjs` 2 项通过；新检查对线上坏样式表报缺 2 条、对修复后产物全过；无头 Chromium 打开本机真实分享页并把前端资源换成修复版构建，两篇带真实评论的文档（4 条、19 条）在 1440、2560、1060 三档宽度下评论栏与卡片均为绝对定位、卡片顶与被评论文字顶对齐、卡片互不重叠也不压正文，正文与卡片间距 32px，390 宽度内嵌卡片与修复前一致，修复前后正文、目录、表格的样式计算值一致，控制台无报错。证据见 `.docs/share-comment-anchor-ui-validation/2026-12-10/`。
- 未解决问题：两篇文档都没有代码块，代码块旁的卡片未验证；19 条评论那篇里约 6 张「原文已变更」卡片停靠的章节与评论内容不符，修复前后表现相同，属旧行号落点逻辑，另行跟进；同步上游后没有自动检查分享页评论的真实页面。
- 下一步：创建 PR 关联 Fartown/orca#246，合入后随集成包发布。

## 2026-12-01 修复分享页评论卡片塌缩与正文重叠，并接入多级评论定位（Fartown/orca#172）

- 本轮目标：修复上游同步（#46198）引发的分享页右侧评论卡片塌缩与正文重叠，并将分享页评论定位升级为多级锚点 + 失效就近停靠，消除失效评论全堆顶部的问题（Fartown/orca#172）。
- 完成内容：`viewer.css` 提升 `.markdown-preview > .orca-share-body.orca-share-body-with-rail` 优先级，显式定义 `--rich-md-card-width` 并接入 `--md-rail-space` 保证正文与卡片严格保持 `32px` 间距；`ShareCommentPlacements.tsx` 改用 `border-box` 监听避免宽屏缩放/目录切换时虚线下划线漂移；契约与存储新增向后兼容的可选 `anchorContext`（`prefix` / `suffix` / `heading`，懒加载 Zod schema）；`share-comment-anchors.ts` 采集上下文并复用 `markdown-review-anchor-matcher.ts`（按页面缓存 `docIndex`，并标记 DOM 块 `hasContent: true` 保护纯图片/图表页）；失效评论停靠在模糊匹配新位置或原章节/邻近块旁，支持点击滚动居中。
- 代码或文档变更：`viewer.css`、`artifact-share-comments-contract.ts`、`store/artifact-share-comments.ts`、`share-comment-anchors.ts`、`ShareCommentPlacements.tsx`、`ShareCommentRail.tsx`、`ShareCommentBlock.tsx`、`share-viewer-comments-state.tsx`、`share-comment-anchors.test.ts`、`config/fork-features.jsonc`、`docs/issue/README.md` 与本记录。
- 验证证据：`pnpm check:changed --base=fix/markdown-review-anchor-positioning` 全部门禁与四目标类型检查通过；`build-artifact-share-viewer.test.mjs` 通过；真实 Chromium（`agent-browser --cdp 9222`）验证 `2200px`/`1440px`/`1060px` 均保持 `32px` 间距、卡片宽 `220–250px`、`1600px -> 2000px` 缩放下划线偏差 `0px`、纯图片页 `+` 评论框可正常打开、改写/重复词/删句三类评论定位均符合预期。证据见 `.docs/share-viewer-anchor-ui-validation/2026-11-30/`。
- 未解决问题：依赖前置 PR #173（`fix/markdown-review-anchor-positioning`）先合入；真机与手机实测待发布包验证。
- 下一步：推送分支并创建 PR 关联 Fartown/orca#172，待 #173 合入后随 CI 合入 `fork/integration`。

## 2026-11-30 从文件命令和代理指南读取 Markdown 分享页评论（Fartown/orca#167）

- 本轮目标：让代理在主机未报告发布能力时也能按路径读取已有评论。
- 完成内容：`file comments` 和 `artifacts comments list` 复用同一读取操作。安装时的技能描述、默认指南、命令帮助和参考页均可发现入口。
- 代码或文档变更：CLI 命令、派发、技能源与生成清单、REQ-312、AT-19。
- 验证证据：构建后的 CLI 连到本机及两台通过 SSH 登录的主机。在没有发布说明的默认指南与参考页找到只读命令，三个运行时的新旧入口返回相同结果，其中一个返回含正文、引用与行号的评论。详见本地 `.docs/markdown-reader-comments-ui-validation/2026-11-30/`。
- 未解决问题：本次仅验收读取分享页评论。
- 下一步：随预览版分发新版 CLI 和技能指南。

## 2026-11-20 同步上游后删除折叠分享项的测试

- 上游 #40501 删除了浏览器工具栏的折叠分享项（`BrowserChromeShareControl` 与 `browser-chrome-folded-tools`），`self-hosted-artifacts/share-button/lan-share-toolbar-label.test.tsx` 测的对象已不存在，删除该测试；局域网分享入口改由 `LanArtifactShareEntryButtons.tsx` 适配上游新工具栏，相关测试已移到 `share-button/` 下的 `*.lan-share.test.tsx` 并通过。

## 2026-11-12 评论定位改为照搬 Orca 审阅笔记的规则（Fartown/orca#93）

- 本轮目标：implementing → testing；用户多次要求「照着做」，指出我在自己设计的定位方案上反复打补丁。
- 完成内容：读完 Orca 富文本编辑器与预览的评论实现（`rich-markdown-review-annotations`、`rich-markdown-range-bounds`、`markdown-review-anchor-recovery`、预览的 `wrapAnnotatedBlock`），分享页改为同一规则：记「块行范围 + 显示文字」，在末行所在块里找第一处、再全文找，找不到在卡片上标 Orca 的「原文已变更」并放到评论栏顶部；整块评论以块文字为所选文字；点卡片与点文字都滚到中间并闪一下。删除自定义的偏移量锚点、唯一前文、页尾「旧版本」列表与整块竖线；契约去掉 `anchor`。
- 代码或文档变更：`share-comment-anchors.ts` 重写；`ShareOrphanComments.tsx` 删除；契约、存储、导入、标记、侧栏、卡片随之调整；`dependsOn` 加 `rich-markdown-range-bounds.ts` 与 `review-anchor-position.ts`；REQ-311、AT-21。
- 验证证据：单元测试 22 个文件 87 项；三套类型检查与 lint 通过；隔离 Orca 实例 1 passed，分享页 6 处画线与 Orca 6 处标出逐条一致；页面走查两种版本各 59/59。
- 未解决问题：同一块里重复的文字落在第一处，这是 Orca 笔记本身的行为；用户的真机未测。
- 下一步：推送 PR #94，等用户决定合并。

## 2026-11-09 评论定位真机验证：本机 Orca 与 SSH 主机（Fartown/orca#93）

- 本轮目标：testing；用户问「你自己不能测试吗」，把上一轮列为未执行的真机验证自己做掉。
- 完成内容：隔离 Orca 实例实测发现一处真问题：分享页上选中同一段第三个「评论」，Orca 富文本编辑器却标在第一个（Orca 按所在行的第一处匹配查找笔记文字）。修复：所选文字在块内重复时，评论锚点多记前面几个字（`anchor.context`），导入时笔记的选中文字带上它，Orca 就标在同一处。随后在本机装 sshd、构建 Orca Server 模板，按用户的实际用法跑 SSH 场景：主机桌面 Orca 提供链接，客户端经 sshd 连主机、工作区由主机 Orca Server 管理，评论由主机写成笔记推送到客户端。
- 代码或文档变更：评论契约 `anchor.context`；分享页记录唯一前文；导入时拼进笔记的选中文字；单元测试；REQ-311、AT-21。
- 验证证据：本机隔离实例 1 passed：6 条笔记行号 3/7/18/24/28/32，Orca 标出的文字与分享页一致（修复前重复文字标在第一处）；SSH 1 passed：3 条笔记由主机 Orca Server 写入并推送到客户端，客户端标出的文字一致；单元测试 16 个文件 68 项。脚本与截图在 `.docs/artifact-share-anchor-ui-validation/2026-11-09/`。本机改动：临时安装 openssh-server 并在 127.0.0.1:2222 起 root sshd、临时授权一把密钥；为构建 Orca Server 临时给本地 node-pty 打上仓库补丁；跑完已停止 sshd、撤销密钥、删除 `~/.orca`、`~/.orca-remote`、`~/.orca-artifact-share` 与测试仓库，node-pty 恢复原样。
- 未解决问题：用户的 minizc、mbp5 与真实手机未测（本会话访问不到）；手机用浏览器模拟。
- 下一步：推送到 PR #94，等 CI 与用户决定合并。

## 2026-11-09 评论定位按情况清单重做（Fartown/orca#93）

- 本轮目标：implementing → testing；用户指出「评论定位你都做不好」，要求先想清楚有哪些情况、怎么处理，列出来再改。
- 完成内容：先列出 26 种情况及处理（记位置 11、找回 4、画标记 4、卡片对应 5、Orca 笔记 2），按建议定下整块评论用左侧竖线、不画卡片引线，建 issue #93。实现：评论多存一个锚点（块起始行、可见文字中的起点与长度、是否整块）；选区按块的可见文字映射到 DOM，得到精确源行（换行、表格行、代码行）；一处统一解析所有评论的位置，虚线、竖线、侧栏卡片、窄屏卡片和「旧版本」列表都用它；文件改动后按「原位置核对 → 最近行 → 同块最近起点」找回，找不到列为旧版本（原来会退成整块划线、划到无关段落）；带子列表的父列表项可评论；折叠区挂到 summary；重叠评论点击轮换；点卡片或文字时对方闪一下。顺带修了侧栏卡片引用回调每次渲染重建、导致反复重新测量的问题。
- 代码或文档变更：分享页新增 `share-comment-text-map.ts`、`share-comment-anchors.ts`（含单元测试）、`ShareCommentPlacements.tsx`，重写标记、侧栏、旧版本列表与块包装；表格行带源行；评论契约与存储增加可选 `anchor`；REQ-311、AT-21。
- 验证证据：单元测试 5 项（反向验证：改回取第一个匹配后「文字移动」用例失败）；定位脚本按清单 34 项断言，桌面版与 Orca Server 版页面均 34/34（Orca Server 版连跑 3 次结果一致）；原 59 项走查更新「整块评论为竖线」一项后通过；三套类型检查与 lint 通过。证据在 `.docs/artifact-share-anchor-ui-validation/2026-11-09/`。
- 未解决问题：真机（minizc、mbp5、手机）未执行；Orca 里笔记按精确行与摘录标出文字的隔离实例实测未执行（Orca 侧逻辑未改）。
- 下一步：开 PR 关联 #93，CI 通过后等用户决定合并。

## 2026-11-06 评论不再区分身份（Fartown/orca#87）

- 本轮目标：testing；用户要求「不需要管是谁的评论，不需要身份」「都要可以删除」。
- 完成内容：分享页去掉名字输入与浏览器里的作者凭证；任何读者都能编辑、删除任何评论，卡片头部只显示时间。按用户「下划线就行」「虚线」「别贴着」，被评论文字由黄色底色改为文字下方 2px 处单独画的浅色虚线（`::highlight` 的下划线无法设置间距）。接口的 PATCH/DELETE 不再要凭证，删除复用命令行删除评论的同一存储函数（留删除记录，Orca 照旧同步删除未改动的笔记）。存储读取时丢弃旧版本写下的凭证哈希；旧评论里的名字仍会出现在 Orca 笔记里。
- 代码或文档变更：评论契约、存储、接口、分享页评论状态与卡片；去掉 `anonymousReader`、`commentAuthorOptional` 文案；REQ-305、REQ-311、AT-17、AT-20、TC-23 与走查记录。
- 验证证据：本功能单元测试 15 个文件 63 项；`pnpm tc:web`、`tc:node`、`tc:cli` 通过；走查脚本桌面版与 Orca Server 版各 59/59，见 [分享页功能走查](tests/runs/2026-11-05-分享页功能走查.md)。
- 未解决问题：同前一轮（真机与 SSH 主机真机未执行）。
- 下一步：推送到 PR #88，等 CI 与用户决定合并。

## 2026-11-05 分享页按功能清单走查（Fartown/orca#87）

- 本轮目标：testing；用户指出分享页名字必填、图片与图表没有查看器、看不出评论的是哪段、不能删除、评论后正文大片空白，并要求「把功能列个 list 逐个看」，不再提一个修一个。
- 完成内容：对照 Orca 内置预览列出 60 项能力清单逐项断言（AT-20）。分享页复用 Orca 的图片查看器、图表查看器、代码复制按钮与审阅笔记卡；评论名字选填（匿名读者），可选中文字评论，被评论文字用笔记颜色标出，卡片放到与富文本编辑器相同的独立侧栏（复用其堆叠算法），窄屏排在块下；读者凭浏览器里的凭证编辑、删除自己的评论，改删同步到 Orca 里未改动过的笔记；回到标签时重新读取评论。走查中另修：网页链接新标签打开、页内锚点与脚注定位、`[[文档]]` 显示为文字、文案与 `<html lang>` 跟随浏览器语言、卡片按钮被挤出、大文档先显示「正在准备预览」。
- 代码或文档变更：分享页 `share-viewer/` 下新增评论栏、高亮、块定位、图片查看器、剪贴板与链接替身；构建脚本加 `app-http-link-open` 替身并引入 `rich-markdown-editor.css`；评论存储与接口支持凭证编辑删除与删除记录；导入按版本同步改删；`dependsOn` 登记新复用的 11 个上游模块；REQ-305、REQ-310、REQ-311 与 AT-16～AT-20、TC-22、TC-23 更新。
- 验证证据：见 [分享页功能走查](tests/runs/2026-11-05-分享页功能走查.md)：桌面版与 Orca Server 版页面各 60/60，单元测试 63 项与构建 2 项，三套类型检查通过；截图与脚本在 `.docs/artifact-share-walkthrough-ui-validation/2026-11-05/`。
- 未解决问题：读者改删同步到笔记缺隔离 Orca 实例实测；真机与 SSH 主机真机未执行；超过 600 KB 的文档仍整页渲染。
- 下一步：推送并开 PR 关联 Fartown/orca#87，CI 通过后等用户决定合并。

## 2026-11-05 服务交接测试的连接复用竞争

- 本轮目标：testing；修正服务交接回归中的测试客户端连接竞争，保持实际服务行为与原断言。
- 完成内容：测试 HTTP 客户端使用独立连接，避免 owner 停止并关闭连接后，接管检查复用 Node 全局 agent 中尚未收到关闭事件的旧 socket。
- 代码或文档变更：仅 `artifact-share-test-fixtures.ts` 的请求选项和本记录；独立分支、独立 PR，不与手机终端恢复产品代码混合。
- 验证证据：PR #82 工作流 41986997017 的 job 127110566334 与重跑 127114988206 均在交接后的 `fetchLocal` 报 ECONNRESET；同文件的其他 4 项通过，原先 CI 和本机该文件 5 项通过。现有产品 `probeArtifactShareIdentity` 与测试客户端共用默认全局 agent，owner.stop 明确关闭全部连接。本轮修改后的门禁见忽略目录 `.docs/self-hosted-artifacts-ui-validation/2026-11-05/`。
- 未解决问题：本轮 CI 尚待运行；不据此扩大分享功能的验收结论。
- 下一步：验证已有服务交接与 HTTP handler 回归，通过 PR 检查后合并，以便终端恢复 PR 在该基准上重新验收。

## 1. 关键文档链接

| 类型     | 文档                                                                                    | 状态       | 说明                                                                                              |
| -------- | --------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------- |
| 需求     | [HTML 评论与元素定位](requirements/HTML评论与元素定位.md)                               | draft      | 两个入口的选文、元素、区域与重新关联，分别列出本机和 SSH 验收                                     |
| 方案     | [HTML 评论与元素定位](solutions/HTML评论与元素定位.md)                                  | draft      | 目标身份、可见性、卡片布局、源码核验、CLI 与旧数据保护                                            |
| 评审     | [HTML 评论与元素定位评审](solutions/HTML评论与元素定位.review.md)                       | completed  | 三路审查、判定分歧与修订说明，结论不等同于产品验收                                                |
| 测试用例 | [HTML 评论与元素定位验收](tests/cases/HTML评论与元素定位.md)                            | draft      | 从选文反例到跨端恢复、并发与迁移的验收规格                                                        |
| 测试执行 | [HTML 评论评审后验证](tests/runs/2026-12-24-HTML评论评审后验证.md)                      | completed  | 选文、元素、图片框、换绑、真实 SSH 和 CLI                                                         |
| 测试执行 | [HTML 评论定位基线](tests/runs/2026-12-24-HTML评论定位基线.md)                          | completed  | 已完成开发分支复测，定位仍有失败项，手机真机未验                                                  |
| 需求     | [自托管产物后端](requirements/自托管产物后端.md)                                        | ready      | REQ-301～REQ-313，每条同时写明文件在本机和在另一台电脑两种验收；替代 REQ-201～REQ-205             |
| 交互     | [局域网 Artifact 分享服务重构方案 第 4 节](solutions/局域网Artifact分享服务重构方案.md) | ready      | 分享弹层、Artifacts 页、设置页、CLI 的交互与状态                                                  |
| 方案     | [局域网 Artifact 分享服务重构方案](solutions/局域网Artifact分享服务重构方案.md)         | ready      | 已实施；与原稿不同的实现细节（WP0 取消、错误码接缝、启动注入等）见第 8 节变更记录                 |
| 方案     | [自托管产物后端技术说明](solutions/自托管产物后端技术说明.md)                           | superseded | 外挂服务与固定本地地址的历史说明，已被重构方案替代                                                |
| 测试用例 | [功能测试](tests/cases/自托管产物后端功能测试.md)                                       | ready      | AT-01～AT-22 自动化用例，TC-01～TC-25 本机与远程真机用例                                          |
| 调研     | [局域网 Artifact 分享服务重构方案 第 5 节](solutions/局域网Artifact分享服务重构方案.md) | ready      | 现状、候选方案对比、复用的已有代码                                                                |
| 测试执行 | [2026-11-05 分享页评论](tests/runs/2026-11-05-分享页评论.md)                            | completed  | REQ-311 接口、分享页、导入单元测试与隔离实例实测；两台电脑与 SSH 真机未执行                       |
| 测试执行 | [2026-11-05 分享页目录与样式](tests/runs/2026-11-05-分享页目录与样式.md)                | completed  | REQ-310 构建测试与浏览器实测；真机浏览与 SSH 链接未执行                                           |
| 测试执行 | [2026-09-17 双实例 SSH 真机验证](tests/runs/2026-09-17-双实例SSH真机验证.md)            | completed  | 独立构建两个实例经 SSH 互连，TC-01～TC-21 中 17 项通过、2 项部分、2 项未执行；发现并修复 VPN 选址 |
| 测试执行 | [2026-09-17 局域网分享自动化与冒烟](tests/runs/2026-09-17-局域网分享自动化与冒烟.md)    | completed  | 自动化回归、门禁与本机浏览器冒烟                                                                  |
| 测试执行 | [2026-09-10 本地默认地址修复](tests/runs/2026-09-10-本地默认地址修复.md)                | completed  | 旧实现的验证记录，已被替代                                                                        |
| 测试执行 | [2026-09-05 产物地址验证](tests/runs/2026-09-05-产物地址验证.md)                        | completed  | 旧实现的验证记录，已被替代                                                                        |

整体状态保留 `testing`。原局域网服务重构的历史结果见 2026-09-17 的记录。当前 `feat/html-review-comments` 上的选文评论仅部分实现，HTML 评论与元素定位处于 `testing`，以单项需求状态和对应执行记录为准。

## 2. 决策点记录

### D-009 分享范围不变，命令行说清楚并提供 --folder

- 日期：2026-12-29
- 背景：一个装着很多项目的文件夹作为工作区时，分享其中一个文件会开放整个文件夹；文档又超过两万篇，页面左侧列不出同组文档。智能体不知道这些，替用户打开了一份副本，也说不清为什么没有文件列表
- 最终决定：范围不变，命令行每次说明范围，太大时警告并给出 --folder
- 原因：用户看过缩小范围的方案后说「那就不改吧，但是cli是不是明确一下这个问题呢 以及文件过多会报错 提示agent」。文档本身能打开，缺的只是左侧列表，所以警告而不是失败
- 影响范围：REQ-308；orca artifacts share、file open、Agent 指南；分享页的「文件」

#### 备选项

- 工作区不是 Git 仓库时，自动缩到文件所在的仓库或文件夹
- 范围不变，命令行每次说明范围，太大时警告，由调用方选择 --folder

#### 关联文档与需求点

- 无

### 改写和删除时明确区分准确定位、附近参照与无法确认（评审后已实施，见本轮记录）

- 即使相同文字仍然唯一，也要核对字段与原始节点。原内容已改时可预览新句，能证明原文删除时标出缺口。若只是隐藏、换视图或读取失败，不能提示已删。候选和邻居都不能作为已核验的当前源码位置。
- 公开操作、私人笔记与发送回执按各自作用域核对版本。HTML 公开换绑可展开最初选文，CLI 删除保留已手动修改的副本。现有 Markdown 规则不变。见[评审处置](solutions/HTML评论与元素定位.review.md)。

### HTML 的目标、可见性和源码位置分别判定（评审后验证中）

- 2026-12-24 用户确认预览和分享页都要支持评论，要求详细说明元素定位与 CLI 读法。沿用 [Fartown/orca#297](https://github.com/Fartown/orca/issues/297) 的选文场景和现有文件主机归属。
- 复测显示同文消失会误挂，页面高亮正确也可能对应错误行号。建议按用户选择的文字、元素或区域分别核验身份，在独立的可见性与静态源码检查后再展示对应结论。
- 已支持显式点选、图片内拖框和手动换绑。旧版本写入保护覆盖 HTML 公开评论文件和未改副本核验。完整协议差异见方案第 1 节。

### D-008 读者评论写在文件所在电脑，由那里的 Orca 变成审阅笔记

- 日期：2026-11-05
- 背景：D-007 之后用户选定评论方案 1：局域网内拿到链接的人都能评论，评论存在文件所在电脑，Orca 里显示为该文件的审阅笔记、可发给 agent。
- 备选项：由你操作的电脑读取评论再写笔记；或由文件所在电脑上管理该工作区的 Orca 写笔记。
- 最终决定：分享服务只把评论写进那台电脑的分享目录；同一台电脑上管理工作区的 Orca（桌面版或 Orca Server）监听这个目录，用现有的工作区元数据写入（带原列表合并）加成笔记，再由现有推送通知所有客户端。每个 Orca 配置目录各记一份已导入的评论，删掉或发出的笔记不会回来。
- 原因：笔记本来就由管理工作区的那台电脑保存和推送；这样你操作的电脑既不读主机、也不轮询，符合「主机读取」规则，SSH 与本机走同一条路。
- 影响范围：REQ-305（评论接口例外）、REQ-311；`orcad-fork-services.ts` 把 runtime 交给分享服务（单独提交，属于集成分支自动出包功能的注册点）。

### D-007 分享页复用 Orca 的样式表与目录面板

- 日期：2026-11-05
- 背景：用户反馈分享出去的 Markdown 页面「很丑」，要求和 Orca 内置预览一样有目录、有评论。原分享页只打包了 `markdown-preview.css` 与颜色变量，没有 Tailwind，Orca 组件里的类名全部失效：提示块退化成普通引用、代码块每行带行内代码底色、没有标题栏和目录、Geist 字体未加载。
- 备选项：为分享页手写一套样式和目录；或在构建分享页时用 Tailwind 编译 Orca 的 `main.css`，只为页面实际引用的模块生成工具类，直接复用内置预览的目录面板与提示块组件。
- 最终决定：采用后者。`main.css` 引用的每个样式表都在构建脚本里标明用途（交给 Tailwind、原样打包或不需要），新增引用时构建失败；目录面板只从应用 store 读宽度，分享页用一个只含宽度的 store 替身，构建时只允许这个文件使用替身。评论不在本次范围，记为需求未决。
- 原因：「先复用再新写」，样式和组件随上游一起更新，不会再和内置预览走样；评论需要分享服务接受写入，改变了 REQ-305 的安全边界，应由用户决定。
- 影响范围：`config/scripts/build-artifact-share-viewer.mjs`、`share-viewer/`；REQ-310；桌面版样式表从 51 KB 增到 160 KB，Orca Server 版从 1.49 MB 增到 1.69 MB（主要是内嵌的 Geist 字体与应用样式）。

### D-006 实施中收窄分享范围、取消共享内核

- 日期：2026-09-17
- 背景：实施与回归中发现三处和方案原稿不符的情况：抽共享内核（WP0）要改动白名单外的上游文件和 Goal 自有文件；按 Git 根目录猜工作区可能把家目录这类仓库整个开放，且命令行与界面的范围不一致；`errors.ts` 被 Issues 功能锁定为上游原样。
- 备选项：按原稿改动上游文件并扩大白名单；或在本功能目录内实现同样的规则。文件不在工作区里时：往上找 Git 根目录；或只开放文件所在目录。
- 最终决定：取消 WP0，路径安全与分发请求在本功能目录内按原规则实现并由本功能测试覆盖；文件不在任何工作区里时，只开放已分享的上层文件夹或文件所在目录，命令行取终端所在工作区；分享前在弹层写明会开放哪个工作区；分享错误码改经 `dispatcher-error-response.ts` 接缝返回。
- 原因：遵守「一个功能一个分支、上游文件只改注册点」和其他功能的锁定规则；链接开放整个工作区，范围宁可小，不可猜大。
- 影响范围：方案 5.3、5.5、M0、M5、M6、M9、5.7、6.4 与接口契约；REQ-305、REQ-306、REQ-308。

### D-005 分享服务作为静态文件服务，按工作区随机码直接读取原文件

- 日期：2026-09-16
- 背景：重构方案初稿把分享内容复制到分享目录。用户指出被分享的文件不应复制，而应指向原始位置的相对路径，分享服务应是静态文件服务。
- 备选项：复制内容快照；静态文件服务并开放整个工作区；只开放文件所在目录；只开放文件及其引用的资源。链接带随机码或不带随机码。
- 最终决定：静态文件服务，不复制文件；链接为「随机码 + 文件在工作区里的相对路径」；一个随机码开放整个工作区（不列目录，拒绝 .git、.env 等敏感路径和越出工作区的符号链接）；停止分享即作废随机码。
- 原因：用户确认；相对路径资源和互相引用的文档可直接打开，保存后即为最新内容；随机码防止局域网扫描（2026-09-16 minizc 已被扫描器探测）。
- 影响范围：方案 2～6 节与接口契约；Q4 随之确定为不包含未保存的修改；停止分享以工作区为单位。

### D-004 下线外挂服务，由文件所在电脑上的 Orca App 提供局域网分享

- 日期：2026-09-16
- 背景：用户在 mbp5 的 Orca 中通过 SSH 打开 minizc 上的文件分享失败。请求发往 mbp5 本机 `127.0.0.1:8787`，该端口是 llm-proxy，文档正文与 Orca 账号 token 被转发到内部上游服务并返回 404。另查明外挂服务会被畸形请求打崩，且对列表、覆盖、删除不做鉴权。
- 备选项：保留外挂服务并增加按设备的地址配置；把分享服务挂在 relay 进程中；每台电脑一个独立常驻后台进程；分享服务放在 Orca App 里、跟着 App 启停。
- 最终决定：分享服务放在 Orca App 里、跟着 App 启停。文件在哪台电脑就由那台电脑上的 Orca 提供链接；该电脑的 Orca 开着且开启了局域网分享时提供，退出即停止；与你是否连着那台电脑无关；发布不走网络 HTTP、不依赖 Orca 官方账号；外挂服务下线，旧链接不保留。
- 原因：用户确认 artifact 是局域网服务、应由 Orca 自己实现、服务跟着 App；relay 跟着连接走、空闲 15 分钟退出，不能承载；独立常驻进程与「跟着 App」不符且需额外的启动与版本接替；外挂方案需要每台电脑单独部署，且无法确认对端身份。
- 影响范围：REQ-201～REQ-205 将由 REQ-301～REQ-309 替代；D-003 的固定本地默认地址被取代；技术说明与测试用例需重写；方案见 solutions/局域网Artifact分享服务重构方案.md。

### D-003 固定本地默认地址修复配置丢失

- 日期：2026-09-10
- 背景：macOS 登录恢复的 Orca 未继承环境变量而使用官方默认地址；用户要求直接写死本地默认值，并纠正双端口和启动脚本。
- 最终决定：Artifact 业务入口默认 http://127.0.0.1:8787，保留显式参数和环境覆盖；独立后端单个 HTTP 端口提供 API 和分享页面。
- 原因：按用户明确指令完成最小修复，不增加配置或启动流程。
- 影响范围：REQ-201、REQ-205；共用解析器其他调用方保持原默认值。

#### 备选项

- 固定本地默认地址
- 增加 launchctl 或持久配置读取

#### 关联文档与需求点

- requirements/自托管产物后端.md

### D-001 独立管理本需求

- 日期：2026-09-05。
- 背景：首次归并将三项独立能力放在一个总 issue 下；用户随后确认改为三个 issue。
- 备选项：一个总 issue 下设子需求；或三项独立 issue 配轻量索引。
- 最终决定：采用三个独立 issue；本目录只管理自托管产物后端，技术、测试和目标分级随本需求归属。
- 原因：三项能力的目标、实现职责和验收边界独立，避免共享一个完成状态。
- 影响范围：REQ-201～REQ-204、本 Journal 及关联文档；原 REQ/TC 编号不变，不增加运行时耦合。

### D-002 保留已核对正文与证据边界

- 日期：2026-09-05。
- 背景：旧方案包含撤回目标、未实现提案和不同版本的测试结果。
- 备选项：按最新文件整篇替换；或保留逐条核对后的目标、现状和差距。
- 最终决定：沿用已核对正文及测试断言，历史证据保留执行版本与未覆盖项，不把文档拆分当作重新测试。
- 原因：文件日期、代码存在及历史 PASS 均不能证明当前产品完整交付。
- 影响范围：需求、技术说明、测试规格及本需求的执行证据。

## 3. 开发记录

### 2026-12-29 命令行说清分享范围，文档太多时警告（testing，Fartown/orca#324）

- 本轮目标：智能体用 Orca 分享文件时，知道链接会开放什么、左侧为什么列不全，并分享用户说的那个文件
- 完成内容：指南里讲分享的一段此前从不显示：它看的是上游云端服务的开关，而本 fork 没有那个服务；改为看局域网分享的状态。share 每次写明范围，超过两万篇时警告，新增 --folder；旧版 Orca 不认识 --folder 时什么都不分享。file open 打不开工作区外的文件时说明原因。分享页列不全时照样显示「文件」并写明原因
- 代码或文档变更：PR 见 Fartown/orca#324；src/cli/self-hosted-artifacts/、server/artifact-share-document-group.ts、share-viewer/reader/
- 验证证据：隔离的无界面 Orca 服务加两万多篇文档的工作区：命令行十一种用法、开关开与关、对正在运行的旧版 Orca 均符合预期；页面在两种浏览器引擎、宽窄两种宽度共十六组通过；真实 Codex 两次运行，一次分享了工作区外的原件，一次自己用了 --folder。见 .docs/artifact-share-cli-ui-validation/2026-12-29/
- 未解决问题：没有在两台真实电脑之间跑；验证用的是远程主机上运行的同一个服务程序
- 下一步：合入后随集成包发布

### 2026-12-27 同步上游到 7dd0352956f

- 本轮目标：上游重写了网页预览的断线和重启恢复，确认评论与分享接在上面仍正常
- 完成内容：预览页面正在切换时发评论标记会抛错，已容错。真机走查：SSH 上打开网页、评论、主机改文件、断开、重连、重启应用；本地打开、评论、改文件，评论都在
- 代码或文档变更：html-comment-surface.ts；orcad-artifacts.ts 的清单改成紧凑写法
- 验证证据：SSH 6 步、本地 3 步全过，见 .docs/upstream-sync-ui-validation/2026-12-27/README.md
- 未解决问题：无
- 下一步：随 PR #314 合入

### 2026-12-25 手机分享合并前复核（testing，Fartown/orca#307）

- 本轮目标：核对多仓任务的实际开放目录、受保护路径、评论隔离和会话手势。
- 完成内容：按真实文件识别嵌套检出和任务根别名，生成与访问时检查完整路径。文件和评论请求遇到已分享目录被链接替换时一律返回 404。手机分享方法沿用现有同事权限扩展表，会话入口沿用标题栏的横滑过滤。
- 代码或文档变更：更新文件主机的目录判定、HTTP 路径检查、手机入口、权限登记及相关方案和测试场景。
- 验证证据：真实文件复现和修后对照见 `.docs/mobile-lan-share-ui-validation/2026-12-25/evidence/merge/paths-*.json`。隔离 HTTP 服务和文件命令确认同根更换令牌保留评论、跨根公开页面隔离、原链接失效，记录在同目录的 `comments/isolation.log`。
- 未解决问题：未覆盖 iOS 真机。
- 下一步：核对修复提交的独立复审结果与集成检查。

### 2026-12-25 手机分享复审修复（testing，Fartown/orca#307）

- 本轮目标：修复桌面与手机的多仓分享范围差异、链接日志泄漏和外部文档分享失败，保持原有访问边界。
- 完成内容：统一成员目录与旧任务链接的选择，旧链接撤销后在写锁内拒绝重建。手机按现有标签和文件授权分享外部 Markdown，授权过期后由用户重试查询。错误提示包含主机端口或原因。修正 MDX 标题占位及打开失败的日志。补验任务内普通文件夹的登记路径和挂载替换。二次复审暴露了桌面在查询后替换挂载的问题，本机和 SSH 复现了同名文件被误分享。生成请求分开传递原始根和已确认目录，主机再次核对挂载。旧客户端通过复制和浏览器提示页访问，避免把含令牌的地址交给旧版打开接口。
- 代码或文档变更：文件主机路径与记录、手机分享请求和面板、桌面确认目录、链接打开与本地化、功能登记、需求、方案和用例。
- 验证证据：本机及隔离 SSH 的双仓、外部标签和授权探针，真实主机 RPC 与手机截图分开归档到 .docs/mobile-lan-share-ui-validation/2026-12-25/evidence/revision/。浏览器故障注入对照旧版与当前网页包，检查令牌不进入控制台。
- 未解决问题：设备、应用包和实际覆盖范围以验证目录 README 为准，尚未发布。
- 下一步：按移动端分享验收用例复核真机和主机结果并保留构建证据。

### 2026-12-25 手机获取 HTML 和 Markdown 局域网链接（testing，Fartown/orca#307）

- 本轮目标：手机从已打开的文档取得与桌面相同的 Artifacts 链接。
- 完成内容：预览和会话标签可查看主机和目录、生成、复制、打开、系统转发及确认停止分享。文件所在主机校验文件授权、确认目录和当前令牌，复用桌面记录。
- 代码或文档变更：更新分享需求、局域网分享方案和测试场景。实现见 feat/mobile-lan-artifact-share。
- 验证证据：Android 16 实机生成并复制链接，调起系统分享，在浏览器直接打开，另一台电脑验证停止后旧链接返回 404。本机及 SSH 上的 Git 与文件夹工作区双向复用桌面链接，附件和多仓目录按实际范围分享。证据见 .docs/mobile-lan-share-ui-validation/2026-12-25/。
- 未解决问题：未在 iOS 实机验证。
- 下一步：通过关联 Fartown/orca#307 的 PR 进入集成版本。

### 2026-12-25 分享页给整块画板、网页、流程图加评论

- 本轮目标：分享页认飞书的画板和 HTML 块以后，没有文字的整块也能评论，存完还在它旁边
- 完成内容：整块按来源认，前面加内容、挪位置都跟着走，来源相同的几块按行分清；窄屏上格子里的评论排在整张表下面。点「+」不再跳回顶部，原来草稿的位置还没算出来就先放在最顶上。正在写或指到评论时，它说的那一块有虚线框。打开着切换深浅色，页面跟着变
- 代码或文档变更：分支 feat/markdown-html-box；方案 Markdown评论定位与同步
- 验证证据：无头 Chrome，宽 1440 深浅两色、宽 390：加、改、删、刷新、重新选位置都走过；独立网页的选元素评论可用
- 未解决问题：同一处评论很多时，后面的卡片会被前面的往下挤，指到卡片看虚线框
- 下一步：随 Markdown 嵌入块一起评审

### 2026-12-25 移动网页版评论协议打包（testing，Fartown/orca#297）

- 本轮目标是修复 PR 检查发现的移动网页版构建失败。
- 完成内容为调整两个评论协议模块的 Zod 导入，避免将 63 份未使用的语言表打入页面。
- 代码或文档变更限于 `html-anchor.ts`、`markdown-anchor.ts` 的导入和本记录。定位规则、数据格式和构建限制保持不变。
- 验证证据见 `.docs/comment-fixes-ui-validation/2026-12-24/build/land/mobile-{before,after}.log`。本地 `pnpm run build:mobile-web` 修前复现，修后通过构建和可复现性校验，共 22 条路由、244 份资源。
- 未解决问题沿用前次记录的设备覆盖和满载限制。
- 下一步由 PR 工作流验证移动网页版及依赖它的终端冒烟测试。

### 2026-12-25 复核同文替换、网页弹层和重复词重试（testing，Fartown/orca#297、#246、#93）

- 本轮目标是复现并修复上一轮复审确认的五类问题，保留原来的评论入口、权限和命令。
- 完成内容包括核对分段和选区、排除初始隐藏副本、隔离网页弹层输入、按实际加载的图片资源核对图框。私人 Markdown 重试复用原选区和操作号。通过旧版真实写入及跨访问地址的复测，补齐缺少分段信息的历史记录保护、隐藏整段判断、动态文字的静态行核验和图框跨入口回看。
- 代码或文档变更见[定位与保存方案](solutions/评论定位与保存复审.md)及[私人笔记记录](../Markdown评论失效锚点恢复/journal.md)。DOM 和静态行号共用分段证据，旧记录继续可读。
- 验证证据见[复验记录](tests/runs/2026-12-24-评论复审与修复验证.md)。联合构建通过 189 项专项测试和 58 项变更检查，并实测本机、同机回环 SSH、浏览器与 CLI。
- 未解决问题沿用前次环境和容量限制。历史记录缺失的分段证据不能补推。
- 下一步按独立复审结果核对提交版本，保留未覆盖平台和满载表现的记录。

### 2026-12-24 复核评论定位与写入中断（testing，Fartown/orca#297、#246、#93）

- 本轮目标：逐项复现独立评审的误挂、错误当前行、并发覆盖、丢回执重试和导入中断。
- 完成内容：HTML 为同段重复和完全同文补采集证据，按实际绘图区域换算图片框，支持键盘选取与触摸隔离。Markdown 页面和 CLI 复核完整邻段，跨宽窄重排保留草稿及操作号，恢复卡片反馈。执行主机同步记录已清除的导入身份。500 条元素评论按文档批次复用索引和测量。复审新增的跨段、相对图片基址、网页预注册监听和跨格公式反例也已处理。跨段换位或删除后保留编辑中的草稿。扩展证据写入版本 4，旧服务会拒绝覆盖。
- 代码或文档变更：分享查看器、静态行号校验、HTML 选区与图片区域、Git 和文件夹工作区存储接缝、登记和回归用例。详见[复核方案](solutions/评论定位与保存复审.md)。私人写入保护与公式选文见[私人笔记记录](../Markdown评论失效锚点恢复/journal.md)。
- 验证证据：[修复前后与环境记录](tests/runs/2026-12-24-评论复审与修复验证.md)。联合类型检查与 184 项专项测试通过，实际网页记录 59 项。隔离构建、SSH、CLI 和截图位于 `.docs/comment-fixes-ui-validation/2026-12-24/`。
- 未解决问题：旧记录无法还原采集时完全相同的副本数。满载仍有首屏卡顿。未在手机真机及 macOS、Windows 验收。
- 下一步：持续核对不同设备的焦点、触摸和满载帧间隔，兼容读取存量文件，跟踪新旧服务切换。

### 2026-12-24 Markdown 评论定位与同步（testing，Fartown/orca#246、#93）

- 本轮目标是消除原文变动后按旧行或重复文案错误定位的问题，联通分享页与工作区定位。
- 完成内容包括识别重复、改写、删除、折叠和缺失，保留失去位置的卡片与首次引用，允许预览、取消和确认新位置。旧页面不能覆盖新版，提交重试不重复创建，读者修改不覆盖手改的私人副本。
- 代码或文档变更覆盖分享页选区与卡片、文件主机评论写入和导入、移动端字段保留、CLI 当前源码核验。见[定位与同步方案](solutions/Markdown评论定位与同步.md)。
- 验证证据见[测试记录](tests/runs/2026-12-24-Markdown评论定位验证.md)。本机和 SSH 下三类工作区都验证了富文本、独立预览、分享网页与 CLI，另测双标签冲突、丢失回包和 HTML 回归。
- 未解决问题包括无法从历史行号还原无证据的选区，超限文档只展示保存位置。窄屏使用 Chromium，未覆盖真机键盘和跨物理机弱网。
- 下一步在集成包复验既有分享链接、历史评论和移动设备。

### 2026-12-24 采纳 HTML 定位评审并验证（testing，Fartown/orca#297）

- 本轮目标为解决改删、同文和隐藏错挂，验证预览、分享、笔记及 CLI 双端行为。
- 完成内容包括完整选区核对、元素及图片区域选择、草稿复核、重新选择位置、附近回看、卡片位置同步、公开版本检查与发布去重、导入手改保护、文件主机静态行号复核。
- 代码或文档变更位于 `self-hosted-artifacts` 的共享定位、分享页、桌面桥接、主机及 CLI 模块，复用工作区笔记写队列，移动端保留证据。登记新接缝和依赖，同步需求、方案、验收用例和执行记录。
- 验证证据见[评审后验证](tests/runs/2026-12-24-HTML评论评审后验证.md)。六种工作区及主机组合验证公开与私人操作，重放、改删和版本冲突均有独立记录。
- 未解决问题包括手机真机与跨平台验收、同地址同尺寸图片变化、通用容器和长列表端到端分页。保留现有读者权限，未部署或升级用户程序。
- 下一步为补齐上述专项验收和评估大列表协议。

### 2026-12-24 HTML 评论定位评审与方案修订（designing，Fartown/orca#297）

- 本轮目标为复核选区变更、删除与元素重排策略，找出仍可能误挂、误删或阻断回看的场景。
- 完成内容包括三路独立审查与逐项取舍，复现同文变义和同时存在的响应式替身，补全附近跳转、定位失败提示、用户确认换绑、未决写入、旧端保护、分页和工作区核验。
- 代码或文档变更为修订需求、方案、测试用例和基线，新增[评审报告](solutions/HTML评论与元素定位.review.md)，更新本记录与生成索引。未修改产品代码或原有暂存内容。
- 验证证据见[基线复测](tests/runs/2026-12-24-HTML评论定位基线.md)。`.docs/html-comments-ui-validation/2026-12-24/evidence/review/contract-check.json` 记录三段契约严格编译和 233 项校验。`.docs/html-comments-ui-validation/2026-12-24/evidence/review/pele-revised-1798100661947-result.json` 记录 5 张图在 Orca 渲染器的结果。
- 未解决问题包括真实产品仍会误挂、公开换绑与手改笔记保护需核对产品语义、迁移和新协议尚未实现、手机真机与大规模 SSH 压测尚未执行。前轮综合检查的翻译基线未改。
- 下一步为先实现选文改写、删除和隐藏的判定与回看，再依据兼容验收结果开放新格式写入。预览维护者验证位置真值，主机维护者验证冲突、回退与导入，移动端和 CLI 维护者验证读写与回执。

### 2026-12-24 HTML 评论与元素定位需求和方案（designing，Fartown/orca#297）

- 本轮目标为按 fork 流程写明两端评论、元素定位体验及 CLI 可读性，纠正选文已完整实现的判断。
- 完成内容包括梳理实际误挂、隐藏节点错行、选区截断和卡片偏移，提出三种目标的保存与找回、手动重绑、版本保护与跨端验收策略。
- 代码或文档变更包括需求、方案、测试用例、基线执行记录、原文交叉引用、功能文件登记和生成索引。本轮没有修改产品代码。
- 验证证据见[定位基线](tests/runs/2026-12-24-HTML评论定位基线.md)和 `.docs/html-comments-ui-validation/2026-12-24/evidence/pele-result.json`。方案中 5 张图已用 Orca 渲染模块与无头 Chromium 验证。契约草案经严格类型检查，40 个正反例通过，见 `.docs/html-comments-ui-validation/2026-12-24/evidence/app-schema-review.json`。`pnpm check:fork-docs`、`pnpm check:fork-features` 和 `pnpm check:architecture-policies` 通过。以上核对范围为文档、示例和功能登记。
- 未解决问题包括选文定位反例、手机真机长按、旧写入方隔离和换绑权限。前轮代码综合检查仍有 `render-path-translate-ratchet` 未通过，本轮未改该基线。
- 下一步为评审目标判定与旧端保护方案，按新用例分阶段实现和验收。沿用已有 issue，后续 PR 关联 `Fixes #297`。

### 2026-12-24 HTML 预览与分享页选文评论（testing，Fartown/orca#297）

- 本轮目标为在 Orca 预览和读者浏览器中直接对 HTML 文字发表评论。
- 完成内容包括选文和整段评论、跨标签摘录、重复文字定位、双向跳转、编辑删除、工作区持久化与分享评论导入。修复导入时使用未挂载的运行时方法和过期工作区列表的问题，补齐文件夹工作区。保留脚本、相对资源和原文件。
- 代码或文档变更涉及自托管分享服务、查看器、HTML 预览桥接、审阅笔记锚点与 CLI 输出。更新需求、方案、测试用例和功能登记。
- 验证证据见 `.docs/html-comments-ui-validation/2026-12-24/`。功能测试 32 个文件 124 项通过。本机与 SSH 分别验证 Git、无 Git 目录和独立文件夹工作区。Chromium 验证分享链接、根目录入口、窄屏、暗色及 Markdown 评论，103 个请求都成功。
- 未解决问题仍有手机真机的系统长按选区菜单未验。无法对应源码的动态文字可按摘录和上下文定位，不能提供源码行号。
- 下一步为通过关联 PR 进入集成版本。

### 2026-12-24 分享页不再画 plantuml 围栏

- 本轮目标：分享页去掉 PlantUML 引擎
- 完成内容：用户 2026-12-24 决定去掉 PlantUML。分享页不再带引擎文件，SSH 主机的部署清单同步去掉它；plantuml、puml 围栏和类型是 plantuml 的画板标签显示源码。分享页目录的脚本和样式合计从 6.96 MB 降到 3.62 MB
- 代码或文档变更：分享页构建、分享页组件表、SSH 主机部署清单；画板块这边的决定见 docs/issue/Markdown嵌入块/journal.md
- 验证证据：真实 .md 分享链接上，两种围栏、标签正文、标签按路径读文件四处都显示源码，没有报错，也没有请求引擎文件；分享页构建单测通过
- 未解决问题：无
- 下一步：无

### 2026-12-24 分享页画 svg 与 plantuml 围栏，资源地址带内容版本

- 本轮目标：分享页读者也能看到 svg、plantuml 围栏画成的图；升级后老读者不再拿到缓存里的旧页面脚本
- 完成内容：代码块接入 Markdown 嵌入块的画板块；PlantUML 引擎打成单独文件，文档里第一次出现这种围栏时才取，SSH 主机的部署清单同步加上它。SSH 主机上的页面文件名不随版本变化却按一年不可变缓存，清单里加内容版本，页面引用时带上。深色标记改在首次渲染前设好，图不再先画浅色版再画深色版
- 代码或文档变更：分支 feat/markdown-embed-blocks
- 验证证据：构建测试、部署清单与分享服务测试通过；按分享服务的页面结构和安全策略头在无头浏览器里打开构建产物核对过
- 未解决问题：真实分享服务（本机与 SSH 主机）上的逐屏验证未做
- 下一步：随 Markdown 嵌入块的分享页验证一起做

### 2026-11-21：上游同步到 fa60d0a566（testing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`，冲突都在第一次），保持局域网分享入口、主进程分享服务、orcad 侧分享与账号页替换不丢。删除折叠分享项测试一事已记在文首「2026-11-20 同步上游后删除折叠分享项的测试」，这里不重复。
- 完成内容：本功能 31 个冲突（UU 23、UD 8）。`main-process-runtime-service.ts`（上游搬到 `startup/runtime-startup/`）不调用上游新增的 `configureDesktopCloudServices`，保留 fork 的 `startArtifactShareForMainProcess`，另起一行 `setSkillCloudService`；`EditorPanelHeader.tsx`、`NativeChatInlineVisual.tsx`、设置页渲染与导航、账号页、`UnexpectedSignoutCard.tsx`、`dispatcher-error-response.ts` 等随上游换目录后重放。上游 #40501 去掉浏览器折叠工具栏，`browser-chrome-toolbar.tsx` 的 `shareLabel` 接缝无继任，分享入口由自有 `LanArtifactShareEntryButtons.tsx` 适配上游新工具栏。上游 `listEnvironments` 改成异步，`artifact-share.ts` 的 `hostLabelFor` 改 async、列表处 await，测试 mock 同步改，行为不变。`src/cli/index.test.ts` 被上游删到只剩 1 个用例，加回 fork 的 `artifact runtime routing` 用例。上游以低价值删除的 `EditorPanelHeader.test.tsx`（#38113）、`NativeChatInlineVisual.open-as-file.test.tsx`（#38276）、`useSettingsNavigationMetadata.test.ts`（#37483）、`HtmlDocPreview.toolbar.test.tsx`（#42999）里守护本功能的用例移到 `self-hosted-artifacts/share-button/` 与 `settings/` 下的自有测试，`OrcaAccountSettingsPane.test.tsx` 里 fork 新增的断言移到 `settings/orca-account-settings-pane.test.tsx`；`main-process-ready-duplicate-pty-repair.test.ts`（#39874）、`runtime-composition-parity.test.ts`（#39318）、`host-operation-ownership.test.ts`（#39404）上游删除且无继任。`host-operation-ownership.ts` 原 mustContain `HOST_OPERATION_OWNERSHIP` 上游本来就有、守不住东西，改成本功能自己的 `artifactShare: 'host',`。合并后修复提交 `72225984aa`：被自托管产物界面替换后不再引用的 11 个上游账号与登出文案键，从 en、zh 与 `en-runtime-required.json` 删除。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 43→35 条（17 条换路径，`host-operation-ownership.ts` 换到 `src/shared/execution-host/` 并换 mustContain，退役 8 条随上游删除的测试与 `shareLabel`）；`tests` 去掉 6 个上游测试、加 5 个自有测试；checks 合并为一条、去掉三个已删测试那条；`dependsOn` 81→78 条（50 条换路径，`rpc/errors.ts` 换成 `rpc/responses/rpc-response.ts`，`store/slices/editor.ts` 换成 `editor/types/open-file.ts` 等）。新棘轮基线登记 38 条（计数 136）：main-blocking-helper 17 条 64 处（含上游接缝 `main-process-runtime-service.ts` +1）、main-sync-fs 5 条 11 处、react-compiler-bailout 3 条 5 处（`use-lan-artifact-hosts.ts`、`LanArtifactLocalServiceSettings.tsx`、`ShareCommentRail.tsx`）、recurring-timer 1 处（`artifact-share-app-server.ts`）、render-path-translate 12 条 55 处。React Compiler 相关文件不编译，行为同合并前（提交 `6244eac0a4`）。
- 验证证据：登记 checks 30 文件 101 项通过，`build:artifact-share-viewer` 通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；冲突解法见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/report-E-files-preview-remote.md`、`report-G-shared.md`、`phase2-E.tsv`、`decisions.tsv`；棘轮清单 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/ratchet-refactor-backlog.tsv`，当前 HEAD 复核 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/journal-records/ratchets-at-2abf3d8ad1.log`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。本机真机抽查只看了入口：设置里「Share on local network from this computer」可搜到并进入，编辑器工具栏有「Share on local network」按钮（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md` 第 6 项，截图 `evidence/lan-1-settings-search`、`lan-1b-settings-artifacts-pane`、`lan-2-editor-share-button`）；没有实际开启分享，文档预览工具栏的分享按钮未点测，SSH 未覆盖。
- 未解决问题：同步后没有真正发起一次本机或 SSH 主机上的局域网分享与评论回写；主进程不走上游 `configureDesktopCloudServices`，上游那条初始化现在无人调用；棘轮基线登记的 38 条待重构（主进程同步读写与渲染期翻译为主），跟踪：Fartown/orca#153。
- 下一步：下次真机回归按「自托管产物后端功能测试」在本机与 SSH 各做一次真实分享；按 Fartown/orca#153 把主进程同步读写移出主线程并缩减基线。

### 2026-11-05：命令行读取与删除评论（testing）

- 本轮目标：按用户要求给 CLI 加读取评论、删除评论（REQ-312）。
- 完成内容：
  - 新增 `orca artifacts comments list <file>` 与 `orca artifacts comments delete <file> <id>... | --all`（别名 `rm`）。
  - 新增 RPC `artifactShare.comments`、`artifactShare.deleteComments`，和其他分享方法一样转给文件所在电脑。
  - 删除评论时，那台电脑上由它变成的审阅笔记一并删除（带原列表合并），免得处理完的评论还留在 Orca 里。
  - Agent 指南写明评论来自任何拿到链接的人，只当反馈；只删用户要求或已处理的评论。
- 代码或文档变更：CLI 命令定义、处理与输出格式、处理器清单接缝；RPC 方法与参数目录（生成）；文件所在电脑上的读取删除与笔记删除；指南与打包副本；功能登记；REQ-312、AT-19、TC-24。
- 验证证据：见 [2026-11-05 分享页评论](tests/runs/2026-11-05-分享页评论.md) 的 AT-19 两行。
- 未解决问题：TC-24 两台电脑未执行；编译后的 `orca` 命令没有连着运行中的实例实跑。
- 下一步：装进 Orca App 后执行 TC-22～TC-24。

### 2026-11-05：分享页读者评论成为 Orca 审阅笔记（testing）

- 本轮目标：按用户选定的方案 1 实现分享页评论，评论进入 Orca 的审阅笔记并可发给 agent，本机与 SSH 走同一条路。
- 完成内容：
  - 分享服务新增 `/_share/comments/<随机码>/<路径>`：读取与发表评论，限同源 JSON、16 KB、每地址每分钟 20 条、每文件 500 条；Markdown 页 CSP 放开到只连自己。
  - 评论按工作区文件夹与相对路径存在 `~/.orca-artifact-share/comments/`，停止再重新分享不丢。
  - 分享页在段落、标题、列表项、代码块、表格旁加评论栏，复用 Orca 预览的笔记样式；名字记在浏览器；对不上位置的评论列在页尾。
  - 管理工作区的 Orca 监听评论目录，把新评论加成审阅笔记（D-008）；桌面版经 `main-process-runtime-service.ts` 接缝、Orca Server 经 `orcad-fork-services.ts` 拿到 runtime。
- 代码或文档变更：
  - 新增 `server/artifact-share-comments-endpoint.ts`、`store/artifact-share-comments.ts`、`artifact-share-comment-import.ts`（及测试）、`shared/self-hosted-artifacts/artifact-share-comments-contract.ts`、分享页 `ShareCommentBlock.tsx`、`ShareOrphanComments.tsx`、`share-viewer-comments-client.ts`、`share-viewer-comments-state.tsx`。
  - 修改请求解析、请求处理、Markdown 页 CSP、分享页组件与样式、中英文文案、功能登记 dependsOn 与 tests。
  - 需求 REQ-305、REQ-311，测试用例 AT-17、AT-18、TC-23，测试执行记录，D-008。
- 验证证据：见 [2026-11-05 分享页评论](tests/runs/2026-11-05-分享页评论.md)；截图与脚本在 `.docs/artifact-share-comments-ui-validation/2026-11-05/`。
- 未解决问题：
  - 两台电脑与手机的真机用例 TC-23 未执行；SSH 主机场景只有类型检查与单元测试。
  - 项目分组里的文件夹工作区不导入评论；渲染进程用旧列表整体写回笔记时可能覆盖它刷新前导入的笔记（上游既有行为）。
  - 读者不能编辑或删除自己的评论。
- 下一步：装进 Orca App 后在 minizc、mbp5 执行 TC-22、TC-23。

### 2026-11-05：分享页改用 Orca 内置预览的样式与目录（testing）

- 本轮目标：让局域网分享的 Markdown 页面和 Orca 内置预览一样好看，并加上目录；评论先厘清边界交给用户决定。
- 完成内容：
  - 分享页构建时用 Tailwind 编译 Orca 的 `main.css`，只为页面引用到的组件生成工具类，并带上 Geist 字体（D-007）。
  - 新增标题栏：文件名、所在目录、由哪台电脑分享、目录开关与查看原文。
  - 复用内置预览的目录面板：H1～H5 折叠、拖宽、关闭；宽屏有标题时默认打开，窄屏浮在正文上、点标题后收起；跳转时写入 `#标题`，带 `#标题` 打开直接定位。
  - 提示块改用内置预览的组件；修正代码块每行带行内代码底色；不再把 react-markdown 的 `node` 属性写进 DOM。
- 代码或文档变更：
  - `config/scripts/build-artifact-share-viewer.mjs` 与新测试 `build-artifact-share-viewer.test.mjs`。
  - `share-viewer/` 下新增 `ShareViewerPage.tsx`、`ShareViewerHeader.tsx`、`share-viewer-markdown-components.tsx`、`viewer-store-shim.ts`，改写 `viewer-entry.tsx`、`viewer.css`。
  - 英文与简体中文文案；`config/fork-features.jsonc` 的 dependsOn、tests、checks、ownedPaths；`config/architecture-policies.jsonc` 的本功能路径。
  - 需求 REQ-310 与评论未决、测试用例 AT-16 与 TC-22、测试执行记录、D-007。
- 验证证据：见 [2026-11-05 分享页目录与样式](tests/runs/2026-11-05-分享页目录与样式.md)；截图与脚本在 `.docs/artifact-share-viewer-ui-validation/2026-11-05/`。
- 未解决问题：
  - 读者评论未实现，需要用户决定是否让分享服务接受写入、评论存在哪台电脑、是否进入 Orca 审阅笔记。
  - TC-22 真机浏览未执行；SSH 主机上的分享开关仍打不开（见 2026-10-25 记录），只验证了 Orca Server 版分享页文件。
  - 本会话网络拒绝下载 `oxlint-plugin-anti-slop`，`audit:anti-slop` 未执行。
- 下一步：用户决定评论方案；装进 Orca App 后执行 TC-22。

### 2026-10-25：补齐遗漏的云端分享入口（testing）

- 本轮目标：修复编辑器里分享 HTML 时显示「无法检查现有链接」的问题，并排查其他遗漏的场景。
- 完成内容：
  - 编辑器顶栏的分享入口改为局域网分享。此前上游 #27608（10-21 合入）给 HTML 等非 Markdown 文件留了云端按钮。
  - 聊天内联可视化的分享改为局域网分享，由运行这次聊天的电脑提供。
  - 弹层和 Artifacts 页的停止分享改用同一个确认 hook，并遵守「常规 → 删除工件前确认」。
  - 新增架构门禁，禁止 renderer 引用云端分享按钮。
  - 排查中发现 orcad 执行的 SSH 主机打不开分享开关，REQ-301 改为部分实现。
- 代码或文档变更：
  - `EditorPanelHeader.tsx` 与 `NativeChatInlineVisual.tsx` 两处接缝，及其测试。
  - `LanArtifactShareEntryButtons.tsx`、`LanArtifactShareButton.tsx`、`LanArtifactsPage.tsx`。
  - 新增 `use-confirm-stop-sharing.ts`、`lan-artifacts-page-stop-confirm.test.tsx`。
  - `config/architecture-policies.jsonc`、`config/fork-features.jsonc`。
  - 需求 REQ-301/306/309，测试用例 AT-09、AT-15。
- 验证证据：
  - `pnpm tc`、三项本地化、`check:fork-features`、`check:fork-docs`、变更代码质量检查均通过。功能登记的 checks 通过（258 + 11 项）。
  - 架构门禁只剩两个与本次无关、不提交的 mobile 生成文件。新门禁用临时文件实测能拦截。
  - 真机证据在 `.docs/self-hosted-artifacts-cloud-entries-ui-validation/2026-10-25/`。本地 6 步全部通过：编辑器 HTML、聊天可视化的链接返回 200，停止确认与跳过确认符合设置。SSH 工作区的分享由 SSH 主机判定，没有云端错误。
- 未解决问题：
  - orcad 执行的 SSH 主机无法开启局域网分享，因此 SSH 工作区里的文件拿不到链接。上游禁止经 RPC 授予这个能力，修复方式需要用户定方案。
  - 聊天可视化分享的工作区名显示为 scratch 目录的哈希，停止按钮文字超出弹层宽度。
  - 常规设置里的说明文字仍是上游的「断开公开链接」。
- 下一步：用户确认后提交并开 PR；另行确定 SSH 主机分享开关的方案。

### 2026-10-22：分享服务停止时注销设置监听（testing）

- 本轮目标：修复阻塞日志链路补齐合入的已查实问题。
- 完成内容：查实第二个监听来自产物分享；停止服务时注销一次，兼容没有注销函数的设置源。同步 orcad 合同为两次注册、两次清理，重复停止不再清理。
- 代码或文档变更：artifact-share-main-process.ts、orcad-artifact-share.test.ts、orcad-push-startup.test.ts 及接缝登记。
- 验证证据：产物分享与 orcad 合计 17 文件 77 项回归通过；四目标类型检查通过（17,553 / 3,117 / 34 / 15,578 文件）；注册、文档、架构检查通过。
- 未解决问题：远端 CI 与合入尚未完成；没有部署或重启生产应用和远程服务。
- 下一步：运行完整功能回归与类型检查，推送独立 PR，核对各平台 CI。

### 2026-10-09 同步上游 main 13c9f1fcc8

- 本轮目标：同步上游并保留已登记功能行为。
- 完成内容：保留产物构建步骤、CLI 指南与 RPC 注册，并按上游权限分类声明工作区和主机管理权限。
- 代码或文档变更：对应功能接缝、功能登记与本记录。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-09/`；首组冲突回归 65 项通过；合并提交后继续执行完整门禁与功能检查。
- 未解决问题：完整同步检查仍在进行，结果以该目录 README 和日志为准；本次记录不改变此前未完成验收的状态。
- 下一步：完成同步门禁后推送集成分支。

### 2026-10-06 上游同步：撤下 CLI 指南测试的接缝

- 本轮目标：合并上游 `5cf3585b78` 时解决「上游删除、fork 修改」的冲突，保住功能本身
- 完成内容：上游 #25791 删除了 `config/scripts/orca-cli-skill-guidance.test.mjs`。本功能对其中分享开关文案的断言随文件一起移除；同一文案仍由 `src/cli/bundled-skill-guides.ts` 的接缝（必须包含「Share on local network from this computer」）守住。功能清单撤下该接缝、测试与 checks 中的引用
- 代码或文档变更：`config/fork-features.jsonc`；被删除的上游测试文件跟随上游
- 验证证据：同步后 `pnpm sync:upstream` 的门禁与本功能 checks 结果见 `.docs/fork-sync/2026-10-06/`
- 未解决问题：无
- 下一步：无

### 2026-10-06 同步上游 d17351401d：局域网分享接入上游工具栏折叠（testing）

- 本轮目标：上游浏览器工具栏改为受控分享位并会把分享折叠进溢出菜单，让局域网分享在两种形态下都可用且文案正确。
- 完成内容：`LanArtifactShareButton` 支持受控打开与锚点（折叠时锚定到 ⋯ 按钮、忙碌时忽略关闭、关闭后焦点回到 ⋯）；工具栏新增可选 `shareLabel`，折叠项显示 “Share on local network” 而非上游的 “Share as artifact”；浏览器页与文档预览工具栏改用函数式分享位。
- 代码或文档变更：`src/renderer/src/components/self-hosted-artifacts/share-button/LanArtifactShareButton.tsx`、`LanArtifactShareEntryButtons.tsx`、`lan-artifact-share-copy.ts`；接缝 `browser-chrome-toolbar.tsx`（新）、`browser-page-toolbar.tsx`、`doc-preview-toolbar.tsx`；新增测试 `LanArtifactShareButton.test.tsx`、`lan-share-toolbar-label.test.tsx`。
- 验证证据：同步后 `pnpm sync:upstream` 的功能登记门禁、架构门禁（14 个策略集）与 25 条功能检查全部通过（`.docs/upstream-sync/2026-10-05/sync-run3.txt`），`pnpm tc` 通过，暂存的 10259 个代码文件 oxlint 零错误；新测试做过反向验证（关掉锚点分支、去掉忙碌保护、去掉文案回退各自变红）；真机宽工具栏按钮打开弹层、窄到 1060px 折叠后从 ⋯ 打开并锚定、折叠项文案正确，2/2，见 `.docs/upstream-sync-ui-validation/2026-10-05/README.md`（git 忽略）。
- 未解决问题：无。
- 下一步：随 `fork/integration` 推送。

### 2026-09-17 账号文案与双实例 SSH 真机验证

- 本轮目标：按用户确认去掉账号相关界面里「Artifact 需要登录」的说法；不动用户正在使用的 Orca，用独立构建起两个实例经 SSH 互连执行真机用例。
- 完成内容：账号设置页的未登录提示与权益列表、退出登录确认框、意外登出提示卡、设置搜索里的账号描述不再提 Artifact；写出双实例验证夹具、Playwright 脚本与一键运行脚本；第一轮发现链接自动选了 VPN 隧道地址（minizc 的全隧道 VPN 让所有探测地址都走 utun4），修复为按网卡类型排序并补单元测试；第二轮修正测试步骤顺序；第三轮全部通过，mbp5 经局域网访问链接返回 200。
- 代码或文档变更：`OrcaAccountSettingsPane.tsx`、`OrcaProfileSignOutConfirmDialog.tsx`（及其测试）、`UnexpectedSignoutCard.tsx`、`orca-account-settings-search.ts` 登记为接缝；`server/artifact-share-lan-ip.ts` 新增隧道网卡识别与排序，新增 `artifact-share-lan-ip.test.ts`；需求状态、测试用例、方案变更记录与本 Journal。
- 验证证据：见 [2026-09-17 双实例 SSH 真机验证](tests/runs/2026-09-17-双实例SSH真机验证.md)；本地证据目录 `.docs/artifact-lan-share-ui-validation/2026-09-17/`。
- 未解决问题：升级与重启电脑后的恢复（TC-17）、配对的远程 Orca（TC-21）、设置页手动改 IP 与端口未验证；测试版远程组件部署触发 Orca 自带回收，删除了 minizc 上三个无进程使用的旧 relay 目录，mbp5 下次连接会重新上传一次；改动未提交；外挂服务仍在运行。
- 下一步：经用户确认后提交并开 PR；安装新包后下线外挂服务（REQ-309）。

### 2026-09-17 局域网分享实施与自动化验证

- 本轮目标：按重构方案在 Orca 内实现局域网 Artifact 分享，覆盖文件在本机和文件在另一台电脑两种情况，并通过自动化测试与仓库门禁。
- 完成内容：分享记录、App 内静态文件服务（端口管理、服务锁、局域网 IP、Markdown 分享页）、文件所在电脑上的分享操作与复核、按电脑分发、远程组件方法、`artifactShare.*` RPC、分享弹层、Artifacts 页、设置页与设置搜索、分享页脚本打包、`orca artifacts` 命令与 Agent 指南、中英文文案；停用云端分享；功能登记与改动白名单；需求、测试用例、方案变更记录重写。回归中修复：远程组件引用链带进 Electron 导致 SSH 主机上启动崩溃；runtime 依赖图新增 Electron 模块（改为主进程启动时注入）；分享按钮在没有确认弹窗上下文的页面报错；设置页 IP 下拉框无法显示已固定的 IP；启动失败时可能遗留未跟踪的监听。
- 代码或文档变更：新增 `src/main/self-hosted-artifacts/`、`src/shared/self-hosted-artifacts/`、`src/cli/self-hosted-artifacts/`、`src/renderer/src/components/self-hosted-artifacts/`、`src/main/runtime/rpc/methods/artifact-share.ts`、`config/scripts/build-artifact-share-viewer.mjs`；接缝见 `config/fork-features.jsonc` 的 `self-hosted-artifacts.seams`；`src/main/artifacts/` 三个文件恢复上游原样，删除 `local-artifact-backend.test.ts`；需求、测试用例、方案、技术说明（标记替代）与本 Journal。
- 验证证据：见 [2026-09-17 局域网分享自动化与冒烟](tests/runs/2026-09-17-局域网分享自动化与冒烟.md)；本地证据目录 `.docs/artifact-lan-share-ui-validation/2026-09-17/`。
- 未解决问题：两台电脑上的真机用例 TC-01～TC-21 未执行，需要在 minizc、mbp5 上安装包含本功能的 Orca；minizc 上的外挂服务仍在运行；改动未提交，未开 PR；首版界面比方案 4.2～4.4 节简化（见方案第 8 节）；本机 `ssh-posix-command-wrapper.test.ts` 因 zsh 启动打印 `Using Node` 失败，未改动的主仓库同样失败，与本功能无关。
- 下一步：经用户确认后提交并开 PR；安装新包执行真机用例；通过后经确认下线外挂服务（REQ-309）。

### 2026-09-16 SSH 场景分享失败排查与重构方案

- 本轮目标：查清 mbp5 经 SSH 分享 minizc 上的文件失败的原因，并按用户确认的方向写出重构方案。
- 完成内容：定位根因为发布请求发往 Orca 窗口所在机器的 `127.0.0.1:8787`；查明外挂服务的崩溃与鉴权缺陷；完成现有 Artifact 功能、SSH 主机常驻进程、HTTP 与渲染基础设施三方面代码调研；写出重构方案草稿，并按用户反馈重写为「文件在哪台电脑就由哪台电脑提供」一条规则、确认分享服务跟着 Orca App；在功能约束中新增「每个功能都必须同时覆盖本地访问和 SSH 访问」。
- 代码或文档变更：新增 solutions/局域网Artifact分享服务重构方案.md；更新本 Journal；docs/reference/fork-maintenance.md 日常规则第 7 条与 AGENTS.md 的 SSH Use Case；未改动任何源码。
- 验证证据：mbp5 的 `~/Library/Logs/llm-proxy/proxy.log` 在 20:19:13～20:19:24、21:37:53～21:37:56 共记录 7 次 `POST /v1/artifacts`，均为 `upstream_status: 404`；minizc 外挂服务日志与 launchd 日志显示 20:20:53、20:21:10 两次崩溃；18787 端口在两台机器上均未被占用；排查记录见 `.docs/artifact-share-failure-ui-validation/2026-09-16/README.md`。
- 未解决问题：方案 2.6 节 Q1～Q4 已全部确认（跟着 App、默认端口 18787、链接使用 IP、不含未保存修改，见 D-004、D-005）；外挂服务仍在运行，已安装的 App 仍指向 `127.0.0.1:8787`。
- 下一步：经用户同意开始实施后，先重写需求与测试用例，再按方案 5.7 节的 WP0～WP7 开分支实施。

### 2026-09-10 本地默认值与单端口 HTTP 修复

- 本轮目标：正常打开 Orca 即使用本机 HTTP Artifact 后端，LAN 通过同一端口访问。
- 完成内容：两个产品文件完成固定本地默认值修复；客户端和后端回归通过；单端口服务已部署；macOS 包已构建。
- 代码或文档变更：共用解析器增加可选默认值，Artifact 入口固定为 `http://127.0.0.1:8787`；独立后端复用单端口路由，停用专用启动脚本和环境注入任务；同步需求、测试规格和功能登记。
- 验证证据：77 项客户端回归、11 项后端回归、类型和架构检查通过；两个 LAN IP 的 API 与原有页面均返回 200，三个数据文件哈希不变；包内运行时在无 API/CA 变量时使用本地 HTTP 并返回 200。见 [本轮 Test Run](tests/runs/2026-09-10-本地默认地址修复.md)。
- 未解决问题：当前运行 App 尚未替换；未使用第二台设备或实际 UI 验收。
- 下一步：经用户确认安装新包后验收当前 App；不退出或替换用户正在运行的 App。

### 2026-09-05 拆分独立 issue

- 本轮目标：按用户确认，将自托管产物后端从总 issue 独立出来。
- 完成内容：迁移一份主需求、一份主技术说明、一份测试规格及本需求的已有证据；更新旧入口，不扩写新功能。
- 代码或文档变更：仅本 issue、相关导航、跨需求维护记录和窄范围 Git ignore 例外；原功能源码与暂存区不调整。
- 验证证据：本需求结构与链接校验、完整 REQ/TC 及正文保留校验记录在 `docs/maintenance/本地需求文档整理/2026-09-05-三需求拆分校验.md`；本次不重新执行功能测试。
- 未解决问题：真实后端部署、网络可达性、执行主机的账号与环境配置仍未验收；TC-405/TC-408 扩展规格与 TC-409 不能视为已经全部执行。
- 下一步：后续仅在本 issue 内推进对应开发和验收，每次真实执行新增 Test Run。

## 2026-10-21 上游 orcad 迁移（done）

- 本轮目标：按用户确认迁移 fork 能力，并通过官方同步入口合入上游 `2eae220b2ef`。
- 完成内容：orcad 启动主机端分享服务并携带 viewer；分享定位沿用文件预览创建时的授权主机，避免切换工作区后选错机器。
- 代码或文档变更：注册表的接缝、依赖与测试随上游结构迁移；未删除或禁用已注册功能。详见集成分支的 `2026-10-21-orcad上游同步.md` 方案。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-21/evidence/`；四目标类型检查、最终 Web 类型复验、三项本地化、功能注册及全部注册功能回归通过；隐藏 Electron + 真实 SSH 隔离 orcad 验收通过。完整记录见 sync-upstream-gates.log、attachment-grant-matrix.log 与 remaining-feature-checks.log。
- 未解决问题：本轮实现无未解决问题；提交后需从干净 integration 复核架构门禁并观察远端构建。不在本次安装用户应用或升级已有远程服务。
- 下一步：推送通过门禁的 integration，跟踪远端检查；保留当前应用及会话。

## 2026-10-22 完整门禁补齐（testing）

- 本轮目标：修复同树完整检查暴露的问题，不降低门禁。
- 完成内容：产物页复用有界主机列表与搜索，最多绘制 50 个主机分区但完整清单仍可搜索；不新增主机读取、轮询或重连。
- 代码或文档变更：功能源码、对应回归与登记；各能力保持独立提交。
- 验证证据：定向测试及完整同树复验记录归集至 .docs/ci-baseline-repair/2026-10-22/；最终结果待集成复验。
- 未解决问题：最终同树 CI 尚未完成；未部署或重启用户应用和远程服务。
- 下一步：完整本地门禁、隐藏应用与 SSH 验证后，等待最终 CI 并合入。

## 2026-10-22 完整单测补齐（testing）

- 本轮目标：修复五个完整单测分片收齐后的真实失败，不删测试、不增加基线条目。
- 完成内容：产物 RPC 明确归执行主机；启动夹具补齐 appPath；Electron 和 orcad 均不用云产物服务，因此删除的只是过时差异清单项，保留整个对照测试。
- 代码或文档变更：功能实现、接缝、合同和回归登记。
- 验证证据：原始五分片日志及本地复验归档在 .docs/ci-baseline-repair/2026-10-22/evidence/；最终同树验证待完成。
- 未解决问题：最终 CI 尚未通过；未部署或重启生产应用、远程服务或终端。
- 下一步：同树完整检查、隐藏应用与 SSH 验证、最终 CI 后合入。
