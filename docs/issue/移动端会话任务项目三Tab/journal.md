---
title: '移动端会话任务项目三 Tab'
slug: '移动端会话任务项目三Tab'
status: testing
created: 2026-11-20
updated: 2026-11-20
external_ids: ['Fartown/orca#150']
---

# 移动端会话任务项目三 Tab 开发 Journal

## 1. 关键文档链接

| 类型 | 文档                                                                               | 状态         | 说明                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 需求 | [requirements/移动端会话任务项目三Tab.md](requirements/移动端会话任务项目三Tab.md) | ready        | REQ-001~009：三 Tab、会话分段与分页、以任务为主的会话卡片、右上角入口、任务 Tab、任务下会话、项目 Tab、多主机、版本混用            |
| 交互 | -                                                                                  | not-required | 原型用移动端真实组件渲染并逐屏确认，约束已全部写进需求文档；原型与截图在本机 `.docs/mobile-tabbed-home-prototype/2026-11-20/`      |
| 调研 | [research/移动端三Tab现状与技术链路.md](research/移动端三Tab现状与技术链路.md)     | ready        | 原生首页与网页主机页、多主机读取规则、开着的会话、会话与任务的对应、历史会话、右上角入口                                           |
| 方案 | [solutions/移动端三Tab技术方案.md](solutions/移动端三Tab技术方案.md)               | draft        | Tab 为首页内本地状态；会话 Tab 原生聚合 worktree.ps、本地任务关联、aiVault 历史；任务 Tab 嵌网页壳加 embedded 参数；接缝清单与分片 |

## 2. 决策点记录

### D-002 任务 Tab 在多台已配对电脑间的选择

- 日期：2026-11-20
- 背景：本地任务网页一次只服务一台已配对电脑；页面内的「切换主机」只能在这台电脑的库之间切换
- 备选项：
  1. 网页页头的切换动作通过桥接请求原生换主机：要改桥接协议
  2. 原生在任务 Tab 上方加主机条：新增界面元素
  3. 首次进入沿用首页的选择逻辑与 `PickerModal`，记住选择；任务 Tab 已激活时再点「任务」重新选择
- 最终决定：采用 3（待用户在真机验收时确认手感）
- 原因：不改桥接协议、不新增界面元素，全部复用现有选择器
- 影响范围：REQ-005；方案 §5

### D-001 作为独立 fork 功能登记，在本地任务文件上只开接缝

- 日期：2026-11-20
- 背景：三 Tab 容器与会话 Tab 是新能力；任务卡片列出会话、页头「返回」可选需要改本地任务（`local-tasks` 功能）的文件
- 备选项：
  1. 并入 `local-tasks` 功能
  2. 新功能 `mobile-work-tabs`，新代码放 `mobile/src/mobile-work-tabs/`，本地任务文件上只开接缝并在两边的范围规则里互相登记
- 最终决定：采用 2
- 原因：Tab 容器、会话聚合与项目 Tab 不属于本地任务；接缝让本地任务文件上的改动可度量
- 影响范围：`config/fork-features.jsonc`、`config/architecture-policies.jsonc`

### D-000 原型阶段确认的界面约束

- 日期：2026-11-20
- 背景：原型经多轮逐屏确认（用户多次纠正：自造样式、另做一套、编号当主信息、右侧留白、状态点独占一列、任务 Tab 看不到会话、会话行只显示截断进度、白色新建按钮）
- 备选项：-
- 最终决定：以需求文档 REQ-001~009 为准；原始 21 条记录在原型 README
- 原因：避免实现阶段再次偏离已确认的界面
- 影响范围：全部 REQ

## 3. 开发记录

### 2026-11-20：真机验收与三项失败修复（testing）

- 本轮目标：在原生 App 里验收组件渲染覆盖不到的部分（Tab 栏、键盘、安卓返回键、网页壳嵌入、本地工作区与 SSH 工作区），修掉发现的缺陷。
- 完成内容：Codex 用 Dora 云真机（Android 16）+ 隔离电脑端实例 + 本机 root sshd 夹具完成验收，29 个细分点 22 PASS、3 FAIL、4 BLOCKED。三项失败与修复：① 「需要你」任务卡只列等待中的会话，漏掉运行中的那条 → 卡片底部同样列出该任务全部会话（`WorktreeAgentList`）；② 智能体状态变化后会话 Tab 不刷新，要重启 App → 正式发布的电脑端关着侧栏数据推送，状态变化没有通知；按主机页的现有做法，会话 Tab 可见、App 在前台、主机在线时每 3 秒读一次开着的会话（历史会话不随轮询重读），被别的页面盖住或 App 退到后台即停；③ SSH 工作区的会话没进会话 Tab → SSH 工作区由 SSH 主机上的托管运行时执行，电脑把它作为转发主机给手机，原方案 Q-2 把转发主机排除在外；改为复用 `relayHostsFeed` / `ServerRowSnapshots` 读取电脑报告在线的转发主机，失联的保留上次会话并置灰，点开带 `executionHost`。
- 代码或文档变更：`work-session-host-reader.ts`（轮询、转发主机）、`work-session-model.ts`（`server` 字段、`workSessionInContact`）、`use-work-sessions.ts`（回到前台重读）、`MobileWorkTabsScreen.tsx`（页面失焦即不可见）、`WorkSessionsTab.tsx`（转发主机标签、失联判定、`executionHost`）、`local-task-attention-row.tsx`（新接缝）；功能登记 `dependsOn` 与接缝、`mobile-work-tabs` 范围规则；方案 Q-2 与机器归属表。
- 验证证据：移动端 `typecheck`、`lint` 通过；`src/mobile-work-tabs src/local-tasks src/home src/mobile-web-shell` 180 个测试文件 1594 条通过（新增转发主机失联只留「全部」的用例）；`check:fork-features`、`check:fork-docs`、`check:architecture-policies --base Fartown/main` 通过。真机验收报告与截图在本机 `.docs/mobile-work-tabs-ui-validation/2026-11-20/device/`。
- 未解决问题：三项修复尚未在真机复验；BLOCKED 4 项（真实会话标题数据、任务/项目长列表滚动保持、SSH 断开后的置灰与零请求）待复验时补测；转发主机上的历史会话不读。验收中 SSH 夹具的测试桩未生效，误启动过一次真实 Codex（已终止，未批准任何 hook，真实 `~/.codex/config.toml` 无该测试仓库的信任或 hook 记录）。
- 下一步：真机复验三项修复与 BLOCKED 项；之后推分支开 PR。

### 2026-11-20：三 Tab 首版实现（implementing）

- 本轮目标：按方案实现 Tab 容器、会话 Tab、任务 Tab 嵌入、项目 Tab 与任务卡片会话列表。
- 完成内容：根页面改为 `MobileWorkTabsScreen`，三 Tab 共用 `useMobileHomeData`，首次进入挂载后隐藏保活；会话 Tab 每台在线主机一个 `WorkSessionHostReader`（连上读一次、变更通知节流 3 秒、仅可见时），合并开着的会话、本地任务关联（等待项进「等我处理」）与 aiVault 历史（按记录文件去重、按工作目录归属工作区），分段、按日期分组、一屏 10 条分页；卡片用本地任务卡片零件，任务图标 + 任务名为标题，不显示编号；失联主机的会话只在「全部」置灰；任务 Tab 以 `embedded=tab` 嵌入本地任务网页，页头 `onExit` 可选，网页壳加 `inactive` 不接管返回键；项目 Tab 为原首页去掉底部新建按钮；本地任务卡片列出该任务全部会话（`WorktreeAgentList`，只显示标题）。历史会话点开进该工作区的会话历史页走现有恢复（Q-1/后续）。
- 代码或文档变更：`mobile/src/mobile-work-tabs/**`；接缝 `mobile/app/index.tsx`、`MobileHomeScreen.tsx`、`MobileWebShellScreen.tsx`，本地任务 `MobileLocalTasksScreen.tsx`、`local-tasks-library-header.tsx`、`local-tasks-library-screen.tsx`、`local-task-card.tsx`、`local-task-card-facts.ts`、`use-local-tasks-library-model.ts`，新增 `local-task-card-session-rows.ts`、`use-local-task-pane-rows.ts`；中英文案；功能登记与两边范围规则。
- 验证证据：移动端 `pnpm typecheck`、测试类型检查 ratchet、`pnpm lint`、`pnpm format:check` 通过；`src/mobile-work-tabs src/local-tasks src/home src/mobile-web-shell src/navigation src/new-workspace` 共 192 个测试文件 1689 条通过；`verify:mobile-localization`、`check:fork-features`、`check:fork-docs`、`check:architecture-policies --base Fartown/main` 通过；真实组件渲染逐屏截图见本机 `.docs/mobile-work-tabs-ui-validation/2026-11-20/`（发现并修复失联主机会话被计入分段的问题）。
- 未解决问题：原生 App 内（Tab 栏、键盘、安卓返回键、网页壳嵌入、项目 Tab）与 SSH 工作区的真机验证未做；历史会话点开是进会话历史页再恢复，而非直接恢复。
- 下一步：云真机 + 隔离电脑端实例 + SSH 夹具做真机验收；之后推分支开 PR。

### 2026-11-20：原型确认、需求登记（designing）

- 本轮目标：把移动端三 Tab 的原型确认结果整理成需求，登记 issue 与 fork 功能，开分支。
- 完成内容：原型用移动端真实组件渲染（会话、任务、项目三 Tab，十余种状态逐屏截图）并按用户反馈修改到确认；需求文档写成 REQ-001~009；创建 issue #150；从最新 `fork/integration` 切出 `feat/mobile-work-tabs`。
- 代码或文档变更：本 journal、需求文档、功能登记与范围策略、`.gitignore` 放行本目录。
- 验证证据：原型逐屏截图与构建脚本在本机 `.docs/mobile-tabbed-home-prototype/2026-11-20/`（evidence/ 下 14 张，构建无页面报错）。
- 未解决问题：会话数据来源（开着的会话、历史会话、会话与任务的对应）与任务 Tab 嵌入网页页面的方式在调研中。
- 下一步：代码调研与技术方案，再分片实现。
