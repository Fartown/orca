---
title: 会话命名与身份保护
slug: 会话命名与身份保护
status: implementing
created: 2026-09-08
updated: 2026-12-27
external_ids:
  [
    'Fartown/orca#158',
    'Fartown/orca#163',
    'Fartown/orca#190',
    'Fartown/orca#233',
    'Fartown/orca#264',
    'Fartown/orca#280'
  ]
---

# 会话命名与身份保护 Journal

## 1. 关键文档链接

| 类型           | 文档                                                                          | 状态       | 说明                                                                |
| -------------- | ----------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| 需求           | [会话命名与身份保护](requirements/会话命名与身份保护.md)                      | ready      | 独立的公共命名要求，承接 REQ-025/026/028                            |
| 方案           | [Provider优先的会话命名统一方案](solutions/Provider优先的会话命名统一方案.md) | reviewing  | 既有主方案，迁移不等于新增方案或全量完成                            |
| 身份首期       | [Claude在位会话活跃窗口保护方案](solutions/Claude在位会话活跃窗口保护方案.md) | reviewing  | 已选实现手段和限制，不是新产品需求                                  |
| 历史方案       | [会话命名统一方案](solutions/会话命名统一方案.md)                             | superseded | 保留撤回方案的历史，不恢复人工名新系统                              |
| 调研           | [会话命名现状调研](research/会话命名现状调研.md)                              | ready      | 保留原调研版本与证据边界                                            |
| 范围审查       | [会话命名改动范围审查](research/会话命名改动范围审查.md)                      | ready      | 固定 SHA 的必要性、重复与交叉依赖审查，不是产品重测                 |
| 逐文件评审     | [会话命名接缝逐文件评审](research/会话命名接缝逐文件评审.md)                  | ready      | 回应 Claude：69 项表、A 范围选项与 B/D 变体失败归类，不是精简版放行 |
| 归属证据       | [会话身份归属证据调研](research/会话身份归属证据调研.md)                      | ready      | 原脱敏证据不移动或改写                                              |
| 命名测试       | [Provider优先命名验收](tests/cases/Provider优先命名验收.md)                   | ready      | TC-231～254，规格不是执行结果                                       |
| Claude测试     | [Claude活跃窗口保护测试](tests/cases/Claude活跃窗口保护测试.md)               | ready      | TC-255～260                                                         |
| Codex测试      | [Codex嵌套调用保护测试](tests/cases/Codex嵌套调用保护测试.md)                 | ready      | 嵌套调用及内部标题任务准入                                          |
| 顶部测试       | [顶部名称投影测试](tests/cases/顶部名称投影测试.md)                           | ready      | 原有投影测试迁入                                                    |
| TRAE测试       | [TRAE会话命名测试](tests/cases/TRAE会话命名测试.md)                           | ready      | TC-268～270，TRAE 原生改名、嵌套调用与旧主机兼容                    |
| 首期执行       | [Claude窗口保护](tests/runs/2026-09-08-Claude活跃窗口保护.md)                 | completed  | 原规则级及后台 App 结果                                             |
| Claude真实执行 | [真实Claude](tests/runs/2026-09-09-真实Claude活跃窗口保护.md)                 | completed  | 保留原测试版本与未覆盖项                                            |
| Codex失败证据  | [真实Codex身份与名称](tests/runs/2026-09-09-真实Codex身份与名称验证.md)       | completed  | 修复前失败仍保留                                                    |
| Codex修复执行  | [Codex嵌套调用修复](tests/runs/2026-09-09-Codex嵌套调用修复.md)               | completed  | 原真实修复回归                                                      |
| 顶部执行       | [顶部名称投影修复](tests/runs/2026-09-09-顶部名称投影修复.md)                 | completed  | 原源码与 UI 证据                                                    |
| 打包执行       | [打包身份保护验证](tests/runs/2026-09-09-打包身份保护验证.md)                 | draft      | 原记录未完成，不补写 PASS                                           |
| 全量推进       | [全量命名验收推进](tests/runs/2026-09-09-全量命名验收推进.md)                 | draft      | 核心已验证，其他入口与边界逐项留账                                  |
| 等价整理       | [等价去重回归](tests/runs/2026-09-11-等价去重回归.md)                         | completed  | 两处去重的前后对照和注册回归，不削减功能、不代表全量验收            |
| 合码关联回归   | [合码关联回归](tests/runs/2026-09-11-合码关联回归.md)                         | completed  | 本地关联回归与门禁通过，远端 CI 推进中                              |
| 回归摘要执行   | [Codex回归摘要命名](tests/runs/2026-09-14-Codex回归摘要命名.md)               | completed  | 接收层结构判据回归与真实 Hook 取证，未做真机 App 验证               |

## 2. 决策点记录

### D-011 保留 D-009：不写 rollout 的新 Codex 会话不接管 pane

- 日期：2026-11-03。
- 背景：上游 #33275（`05165e759d`）与 #33746（`4c9a6a4055`）让不写 rollout 的 ephemeral Codex 新会话能接管 pane：先扣住它以 `startup` 开头的 SessionStart，等第一条提示词出来，命中标题或 recap 的固定前缀就丢弃，否则当作新会话接管。fork 的 D-009 在上游分类之前就按结构拒收这类会话，于是上游 3 条用例失败（`server-codex-side-thread.test.ts` 2 条、`wsl-guest/agent-hook-server-codex-side-thread.test.ts` 1 条）。诊断见 `.docs/upstream-sync-ui-validation/2026-11-02/evidence/session-names-ci-conflicts.md`。
- 备选项：在上游负责分类的两个时刻放行，并保留 fork 自己的 recap 识别；或保留 D-009 原样，把 3 条上游用例改成 fork 的预期。
- 最终决定：用户决定保留 D-009，不改准入代码；3 条上游用例改成「不带 rollout 的会话不顶替带 rollout 的在位行」，并在用例上方加注释 `// Fork (session-names): D-009 keeps a rollout-less Codex session from replacing a backed row.`。
- 原因：防止 Codex 的内部线程（标题生成、recap，以及以后可能新增、措辞不在任何名单里的内部任务）顶替主会话。上游按提示词前缀识别；fork 在 2026-09-14 采集的 recap 措辞（`… returning to this Codex task`）就与上游前缀（`… returning to this task.`）对不上。
- 已知限制：同一 pane 里已有带 rollout 的 Codex 会话时，用户自己新开的、不写 rollout 的 ephemeral Codex 会话不会接管 pane，侧栏、标签和 Dashboard 会停在旧任务上；本地和 SSH/WSL relay 都一样。这是 REQ-028 第 3 条的已知例外，已在需求文档注明。
- 与上游的差异：上游会让这类新会话接管（#33275 的「新会话可以替换行」，#33746 的「扣住 start、按提示词判定」）；fork 一律拒收，上游的扣住和分类逻辑在 fork 上碰不到这类事件。上游以后若改动 `codex-ephemeral-threads.ts`，同步时要先核对这 3 条用例。
- 影响范围：REQ-028、TC-266/267 的边界说明不变；`shouldRejectUnbackedCodexSessionEvent` 不改。

### D-010 手动名优先

- 日期：2026-11-03。
- 背景：原 REQ-025 排序为 Provider 原生名第一、已有 Orca 会话人工名第二，Agent 标签的手动改名只算第 5 档「容器标签」，排在实时标题之后。用户在 Agent 标签上改名，只要有可用的实时标题或 Provider 名就看不到手动名，桌面标签和手机会话列表都一样；上游测试 `orca-runtime-hook-agent-status-projection.test.ts`（#31358）因此失败。
- 备选项：保留原规则、只改上游测试的期望；或改为手动名优先，与上游「tab customTitle 优先」一致。
- 最终决定：用户决定手动名优先。新排序为：手动名（单 pane Agent 标签的改名在前，会话级人工名在后；后者包括主机保存的聊天名、镜像来的主机手动名和旧人工名）→ Provider 原生名 → 有效提示词派生名 → 可信实时标题 → 有归属的已有标签（只剩 quick-command）→ 身份兜底。
- 原因：手动改名是用户最明确的意图，不应被自动名字盖住；与上游一致，减少每次同步时对上游测试的改动。
- 保持不变：普通 shell 标签的命名不变；quick-command 不算手动名；分屏时父标签的改名不赋给各 pane 的会话，以免兄弟 pane 串名（REQ-025 分屏条款）。
- 影响范围：REQ-025、方案 §0/§1/§2.1/§2.2/§4；公共排序 `session-display-title.ts`、`tab-title-resolution.ts`、`agent-row-conversation-name.ts`；Activity 的已确认原生名捷径；fork 契约测试按新规则更新。`tests/cases/Provider优先命名验收.md` 中涉及 Provider 与人工名先后的预期待更新。

### D-009 内部轮次按结构判据拒绝，不再逐条枚举提示词

- 日期：2026-09-14。
- 背景：Codex 的 Conversation recap 内部轮次改写了用户 pane 的会话名；用户追问是不是要一直枚举文案、还有哪些场景会漏。
- 备选项：继续把每种内部提示词加进名单；或把已有的"缺 transcript 不得顶替"判据从 SessionStart 扩展到该会话的全部事件。
- 最终决定：接收层采用结构判据；提示词匹配只保留一处，用于让已经落盘的 recap 派生名失去候选资格，下一条真实提示词即可覆盖。
- 原因：内部轮次不写 rollout 是可观测的结构事实，对尚未出现的内部任务同样成立；文案枚举每次只能挡住已经发生过的那一种。
- 影响范围：REQ-025、REQ-028 与 [TC-267](tests/cases/Codex嵌套调用保护测试.md)。不记忆被拒会话，真实会话仍可用下一次带 transcript 的事件接管 pane；旧 relay 客户端不上报 transcriptPath 时判据不启用，wire 兼容不变。

### D-008 本轮仅做行为等价整理

- 日期：2026-09-11。
- 背景：用户明确要求不改变功能、不减少功能，只去重复、降低维护冲突，并授权“改吧”。
- 备选项：继续 A/B/E 等功能范围删减；或只处理相同实现与冗余配置。
- 最终决定：仅删除 worker 判断副本和重复打包排除项，保留精确 field、全部消费者、身份保护、缓存时序和历史能力；parser 状态搬回不满足现有行数约束，本轮不实施。
- 原因：等价维护性整理不能拿功能或边界保护换行数，也不能把前次 Dashboard 缺口修复混入本轮。
- 影响范围：REQ-025/026/028 保持不变；登记上游 helper 依赖，补全已批准的旧文档迁移路径；[本轮回归](tests/runs/2026-09-11-等价去重回归.md)。不提交、合入或操作 App。

### D-007 独立公共命名需求归属

- 日期：2026-09-10。
- 背景：公共命名要求和模块曾错误登记为 Issues 所有，用户明确要求单独拆出。
- 备选项：继续扩写 Issues；或迁移为独立需求，由 Issues 引用公共结果。
- 最终决定：独立为“会话命名与身份保护”，沿用 REQ-025/026/028、历史 D/TC 编号和原始证据。
- 原因：Issues 只是消费者，不决定其他入口的名字或主会话身份。
- 影响范围：需求、既有方案/调研/测试、Journal、功能登记与架构范围；不修改产品代码、不扩展实现。

### D-003 命名先修身份归属，撤出公共人工名新系统

- 日期：2026-09-08。
- 背景：用户要求核对Claude review后收缩方案；旧稿把主/辅助身份归属放在独立任务，并将备用名持久化/RPC/迁移做成本期大工作包。
- 备选项：原计划先改排序与迁移；直接移除身份守卫；或身份/过滤前置、保留有效守卫并缩减人工名范围。
- 最终决定：采用第三项。最新Hook观察不自动成为主pane绑定；合法子Agent可展示但不能顶替父会话；公共人工名新存储/编辑RPC/迁移退出本次，旧数据与过滤语义兼容保留。
- 原因：请求目标错误不能靠排序修复；真正换会话仍须防串名。已有人工名作为回退来源不要求本期建设管理系统，单机空数据也不能证明可删除所有兼容数据。
- 影响范围：REQ-025/026/028、[命名方案](solutions/Provider优先的会话命名统一方案.md)、命名用户动线与验收矩阵；正式Test Case标记needs-update，本轮不执行测试或产品实现。

### D-004 首期采用Claude在位会话活跃窗口保护

- 日期：2026-09-08。
- 背景：用户提供Cloud的近期活动/静默判定方案；评审已指出时间不是存活证明、非SessionStart旁路及共享时间字段缺口，用户仍明确选择“就按这个来吧。更新一下方案”。
- 备选项：完整G0闭合后再改身份；先做SessionStart活跃窗口保护；扩成全事件角色/启动授权系统。
- 最终决定：首期采用第二项。不同ID的SessionStart到达，近期在位者有事件则拒绝，静默/无在位者沿用原逻辑；不改DB/RPC/wire，时间不足时补listener私有状态。W及冷恢复缺时策略待实施前定案，不承诺10行。
- 原因：按用户明确选择先收敛近期抢占问题，保留启发式误判边界；不将该取舍写成可靠身份判据已证实，也不擅自扩建授权系统。
- 影响范围：REQ-028首期范围、[WP0a模块方案](solutions/Claude在位会话活跃窗口保护方案.md)、[命名主稿](solutions/Provider优先的会话命名统一方案.md)的实施顺序与验收范围。D-003的全量归属/命名目标保留，但“全部G0先行”不再阻止WP0a；正式Test Case仍needs-update。

### D-005 — 实测后补齐同窗后续Hook与远端准入

- 日期：2026-09-08。
- 背景：用户授权实施、验证、发现问题继续修；初版5条生产函数回归中SessionStart与窗口边界已通过，但B下一次UserPromptSubmit仍替换A。
- 备选项：保留已知旁路只交付首事件；把同一窗口扩至携带不同ID的后续Hook；建设角色/身份中心。
- 最终决定：按继续修复的授权采用第二项，并向用户明确说明范围差异；30秒为工程默认，冷恢复无计时沿用旧逻辑，不把这些取值写成用户指定。
- 原因：不补后续事件就不能维持一次完整竞争序列中的身份；不需要新增黑名单、DB、RPC或角色猜测。
- 影响范围：REQ-028首期、shared normalizer/main remote准入与main/relay私有活动记录，TC-255～260；严格G0和全量命名目标不变。

### D-006 — 按真实调用者上下文拦截Codex嵌套Hook

- 日期：2026-09-09。
- 背景：真实Codex后台B抢占已复现；用户明确要求“那你倒是修复啊”。
- 备选项：推广Claude30秒窗口；或利用Codex工具进程继承的调用者线程环境，在managed Hook生产端阻止嵌套事件进入父pane。
- 最终决定：采用第二项。真实探针已确认A/原生subagent Hook的CODEX_THREAD_ID为空，独立B Hook为A。先消费stdin，再阻止嵌套Hook的HTTP与spool；Windows复用已有drain。保留正常重开与原生子Agent。
- 原因：直接使用本轮真实验证的调用上下文，不新增时间窗误拦正常快速重开，不增DB/RPC或身份中心。
- 影响范围：REQ-028、Codex managed脚本的local/posix模板与feature-owned小模块及测试；同时清理local/daemon/relay新PTY继承的外层CODEX_THREAD_ID，避免由Codex启动Orca时误拦正常新pane。未知旧版本无标识、外部手工污染环境等仍需披露。既有失败记录保持原样。

## 3. 开发记录

### 2026-12-27 同步上游到 7dd0352956f

- 本轮目标：聊天记录读取线程的打包体积超过上游上限，把命名规则移出启动部分
- 完成内容：名称比较和来源解析各拆成一个小文件，启动和读取线程不再加载整套命名规则。行为没有变化
- 代码或文档变更：src/shared/session-names/ 新增 session-name-slot-equal.ts、provider-name-evidence-parse.ts
- 验证证据：体积回到上限以内；命名、会话列表和标题同步的测试通过
- 未解决问题：无
- 下一步：随 PR #314 合入

### 2026-12-27 同步上游后：/clear 立即换会话

- 本轮目标：上游新增 /clear 续接规则后，主会话清空对话不再被后台调用保护误拦
- 完成内容：SessionStart 带 source=clear 时直接放行；后台 Claude 的 startup 仍被拒，正在干活的主会话不会被顶成已完成
- 代码或文档变更：会话准入规则；上游无进程标识归属用例按本功能调整并登记接缝
- 验证证据：agent-hooks、会话归属、会话命名相关测试通过；与纯上游跑同一段事件对照：上游会让后台启动顶掉主会话，本分叉不会
- 未解决问题：旧版远程 relay 不发进程标识，主会话 /clear 后仍要等 30 秒内的保护过去
- 下一步：随 2026-12-26 上游同步合入

### 2026-12-19 没有原生名的 Antigravity 历史会话改用提示词派生名（implementing）

- 本轮目标：Antigravity 会话首条消息以长链接开头时，历史扫描把链接当成标题，手机会话页标题栏看起来像乱码（Fartown/orca#280）。让它和 Claude、Codex 一样按提示词派生名显示，原生名仍优先。
- 完成内容：
  - 扫描器对 Antigravity 的首条用户消息生成派生名，沿用 `deriveGeneratedTabTitle`（去链接、取第一句、约 40 字符）。
  - 行带 `titleKind: named` 时标题按原生名处理，排在派生名之前：扫描行显示名和名称缓存种子两条路径都补了，只对 Antigravity 生效。SSH 主机无法确认名称（名称证据为 unavailable）时客户端只剩种子，原先种子不带 kind，原生名会被派生名顶掉。
  - 旧解析缓存里没有派生名的 Antigravity 行按上游 `ROWS_REPAIR_ENTRIES` 机制重解析一次，升级后不用等新消息。
- 代码或文档变更：上游接缝 3 处（`session-scanner-antigravity-parser.ts`、`session-parse-cache-schema.ts`、上游测试 `session-title-antigravity.test.ts` 的一行期望）已登记；fork 文件 `scanned-session-display-name.ts`、`scanned-session-name-seeds.ts`、`mobile-session-names.ts`；新增测试 `src/main/session-names/antigravity-scanned-generated-title.test.ts`、`src/renderer/src/session-names/antigravity-named-seed.test.ts`；用例见 `tests/cases/Provider优先命名验收.md`「Antigravity 历史会话的派生名」。
- 验证证据：命名相关单测 57 文件 284 项通过，两条新测试撤掉修复即失败；真实应用四轮验证见 `/Users/bytedance/dev/orca/.docs/antigravity-session-title-ui-validation/2026-12-19/README.md`：「链接 + 文字」的会话在本机桌面历史与标签、SSH 主机历史、手机历史列表与标题栏都显示文字部分；有原生名的会话各处保持原生名（SSH 首次连接、等待后刷新均是）；旧数据目录换新构建后自动刷新；Claude、Codex 夹具的显示名与修复前逐字一致。
- 未解决问题：首条消息只有链接的会话仍显示链接；普通长句的显示名从 96 字符变为约 40 字符的派生名；SSH 主机上从历史恢复到新标签的按钮对所有会话都是禁用状态，SSH 下的标签标题与仪表盘行没有验证到；手机端用的是无头浏览器加载手机页面包，不是真机。
- 下一步：合入后在真实的 mbp5 → dbox 环境确认原会话标题。

### 2026-12-13 TRAE 会话命名按评审补实时标题层测试

- 本轮目标：按 #271 评审补实时标题层订阅的不变量测试，更正旧记录里过时的两项
- 完成内容：新增测试：只改文字的实时标题会让名字重读一次；转圈帧不触发；提交层写入清掉实时层后，同样的标题不再重复触发。去掉实时层清理后测试失败。更正：TRAECLI_THREAD_ID 已由 TRAE 主体 PR 加进父会话标记变量（TRAE_SESSION_STAMP_ENV_KEYS），不再是未解决项；上一条记录里的真机步骤「尚未执行」已由其后的真机记录执行完
- 代码或文档变更：分支 feat/session-names-trae：src/renderer/src/session-names/session-name-tab-title-sync.test.ts
- 验证证据：pnpm test session-name-tab-title-sync.test.ts 17 条通过
- 未解决问题：旧配对主机分批只有单测，没有跨版本真机验证；频繁改名的读取开销未实测
- 下一步：合并顺序放最后：合之前先把 fork/integration 合进本分支，重新生成 docs/issue/README.md

### 2026-12-13 浏览器读名失败时恢复回空结果

- 本轮目标：处理最后一次复审指出的回归：浏览器改为附带暂不可用证据后，旧格式标题可能在重投影时丢失
- 完成内容：浏览器端仍走共享分批，失败批与非本主机请求恢复为回空结果、不附带证据；桌面的暂不可用证据不变
- 代码或文档变更：src/renderer/src/web/preload-api/agents/web-ai-vault-api.ts、fork-features 接缝 mustContain、TC-270 预期
- 验证证据：pnpm tc:web、check:changed、三个 fork 门禁通过；host-session-name-unification.test.ts 旧主机用例通过
- 未解决问题：浏览器与桌面在失败证据上保留已知差异；浏览器连旧主机未做真机验证
- 下一步：推送分支并更新 PR 说明

### 2026-12-13 浏览器读名失败时与桌面给出同样的不可用证据

- 本轮目标：修复 #271 复审新发现：旧主机拒绝 TRAE 批或读名失败时，浏览器只返回空 titles，桌面逐会话附带 providerName.kind unavailable
- 完成内容：把空结果与失败结果的构造抽到 src/shared/session-names/runtime-title-agent-batches.ts：unavailableSessionTitlesResult 和 resolveRuntimeTitlesInAgentBatches（分批后每批失败或回空都按会话记为暂不可用），桌面路由与浏览器入口都改用它；浏览器请求不属于自己配对主机的名字时也与桌面对不可达主机一样返回暂不可用证据。共享文件只依赖共享契约类型，不引用 Electron 或 main 模块
- 代码或文档变更：分支 feat/session-names-trae；runtime-title-agent-batches.ts、ai-vault-session-title-routing.ts、web-ai-vault-api.ts；两处接缝的 mustContain 改为 resolveRuntimeTitlesInAgentBatches；用例 TRAE会话命名测试.md 的旧配对主机用例改写预期
- 验证证据：未新增测试：共享逻辑由 host-session-name-unification.test.ts 已有的两个用例经桌面入口覆盖，把共享的不可用构造改成只回空结果时这两个用例失败；浏览器入口只剩调用胶水；tc:node、tc:web、check:fork-features、check:architecture-policies（基准 Fartown/main）通过
- 未解决问题：浏览器连旧主机的混版真机验收未做；复审提到的嵌套守卫生成器重复、后台分屏重叠读名不在本轮范围
- 下一步：随 #271 一起等评审

### 2026-12-13 浏览器客户端的 TRAE 名字分批（评审修复）

- 本轮目标：评审指出 web 客户端 resolveSessionTitles 把 Claude、Codex、TRAE 放在一次请求里，旧配对主机见到 trae 会拒掉整批，连累 Claude、Codex 名字（Fartown/orca#264）
- 完成内容：把桌面的分批函数 runtime-title-agent-batches 从 src/main/session-names 移到 src/shared/session-names；web-ai-vault-api.ts 的 resolveSessionTitles 改用它，TRAE 单独一批，每批失败各自回 {titles: []} 再合并；桌面路由只改导入路径，行为不变
- 代码或文档变更：runtime-title-agent-batches.ts 移到 src/shared/session-names/；改 src/main/ipc/ai-vault/ai-vault-session-title-routing.ts 导入、src/renderer/src/web/preload-api/agents/web-ai-vault-api.ts；web-ai-vault-api.ts 登记为接缝并加入 fork-integration-scope 与 session-names-worktree-scope 允许清单；TC-270 补浏览器客户端
- 验证证据：pnpm tc:web、pnpm tc:node 通过；session-names 三个目录 55 个测试文件 283 项通过（含 host-session-name-unification 旧主机分批用例）；check:fork-features、check:fork-docs、check:architecture-policies --base Fartown/main、check:changed --base=553c80aff0（44 项）全部通过，日志 .docs/work-review/trae-agent-parity/20261213-141439/check-changed-session-names.log
- 未解决问题：web 端改动是对已测分批函数的接线，按仓库规则不加单测；浏览器连旧主机未真机验证
- 下一步：由测试代理在浏览器客户端连旧主机时复测 TC-270

### 2026-12-13 TRAE 会话命名的真机验证与改名同步复测

- 本轮目标：在本机、SSH 与手机上验证 TRAE 会话命名与身份保护（Fartown/orca#264），并复测改名同步修复
- 完成内容：首轮桌面步骤通过：原生改名、自动标题、手动名优先、嵌套守卫、会话接管、TRAE 与 Codex 交替接管、SSH 读远端 session_index.jsonl；复测确认本机 /rename 后标签约 2 秒同步，第二、三次同样快，历史列表在不重跑对话时也更新；手机上本机与 SSH 的 TRAE 名字与桌面一致
- 代码或文档变更：分支 feat/session-names-trae
- 验证证据：首轮 .docs/trae-agent-parity-ui-validation/2026-12-13/names-mobile/results.md；复测 .docs/trae-agent-parity-ui-validation/2026-12-13/recheck/goals-names/results.md（本机 TRAE 2112、1557、1757 ms；SSH 对照 TRAE 1582、1561 ms，Codex 1566、1566 ms，读界面 DOM 文本加截图）；手机 .docs/trae-agent-parity-ui-validation/2026-12-13/recheck/mobile/results.md（Honor PPG-AN00，WebView 151）
- 未解决问题：旧主机兼容（步骤 17）没有旧版主机，未测；重启后标签名是否来自 TRAE 自己的终端标题没能单独证明；本机没跑 Codex 改名对照，因为本机 Codex 无法隔离，改在 SSH 做
- 下一步：PR 以 feat/trae-agent-parity 为基准等作者评审，#261 合入后改指 fork/integration

### 2026-12-13 本机改名后标签立即同步

- 本轮目标：真机里本机 TRAE `/rename` 后标签约 30 秒不变，Codex 和 SSH 却很快；查清根因并修复（Fartown/orca#264）
- 完成内容：
  - 根因：TRAE 改名后立即发出新的终端标题，但这次标题只改了文字，语义签名没变，所以只写进 live 标题层，不进 `runtimePaneTitlesByTabId`。名称同步只监听后者，于是只能等 20 秒轮询。
  - Codex 显得快，是因为测试名里含 "Codex"，标题分类因此变了；SSH 快，是因为标签文字由主机快照直接写入。
  - 修复：名称同步改为同时订阅 live 层，只改文字的标题也会立即触发重读。
  - 另修一处只认 Codex 的判断：解析缓存复用时只给 Codex 重读 `session_index.jsonl`，TRAE 在转录不变时，历史列表会一直显示旧名。
- 代码或文档变更：
  - 改动 `ai-vault-tab-title-sync.ts`、`ai-vault-tab-title-freshness.ts`、`AiVaultTabTitleSyncGate.tsx`、`session-scanner-parse-cache.ts`。
  - 新增 `session-names/live-pane-retitles.ts`。
  - 登记接缝和 dependsOn。
- 验证证据：
  - 根因文档 `.docs/trae-agent-parity-ui-validation/2026-12-13/names-mobile/rename-latency-root-cause.md`，含 pty 实测的 OSC 标题和签名对照。
  - 同步链路临时单测：修复前 3 秒内不重读，修复后 55 ms 完成重读。
  - `provider-name-file-chain.test.ts` 的 TRAE 用例增加「只改索引」一步，修复前失败、修复后通过。
- 未解决问题：真实页面尚未复测。复测要读界面上的标签文字，不要读 `tabsByWorktree[].title`；改名用不含代理名的名字。
- 下一步：重建合并验证包，由测试代理在本地和 SSH 下对照 Codex 与 TRAE 复测。

### 2026-12-13 TRAE 会话命名与 Codex 同等

- 本轮目标：让 TRAE 会话在本地、SSH 与手机各入口的命名和身份保护与 Codex 完全一致（Fartown/orca#264）
- 完成内容：TRAE 原生改名从其 home 下的 session_index.jsonl 读取，和 Codex 走同一读取、证据校验与名字存储；Hook 准入按同一 Agent 判断，Codex 与 TRAE 互不顶替；嵌套守卫同时认 TRAECLI_THREAD_ID，Orca 新开 PTY 一并清掉它；配对主机上 TRAE 名字单独一批，旧主机拒绝时不连累 Claude、Codex
- 代码或文档变更：分支 feat/session-names-trae；需求第 2 节增加 TRAE 范围，新增 TRAE会话命名测试（TC-268～270）
- 验证证据：相关单测全绿（含 TRAE 读取链路、旧主机分批、嵌套守卫 posix 与 Windows 脚本）；真机步骤见 .docs/trae-agent-parity-ui-validation/2026-12-13/validation-session-names.md，尚未执行
- 未解决问题：TRAE 0.221 的 /rename 是否仍写 session_index.jsonl 需真机确认（本机数据显示 0.211 写此文件，0.221 二进制仍引用它）；PARENT_AGENT_SESSION_STAMP_ENV_KEYS 未含 TRAECLI_THREAD_ID，属上游文件，留给 TRAE 主体 PR
- 下一步：按验证步骤在本地、SSH 与手机上实测 TC-268～270

### 2026-11-21 上游同步到 fa60d0a566（implementing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`，冲突都在第一次），保持同一会话在标签、侧栏、Activity、通知与历史里名称一致，后台调用不顶替主身份（含 D-009 的 Codex 准入、D-010 的提示词生成名）。
- 完成内容：本功能 77 个冲突（UU 50、UD 27），另有 11 个无主的会话标题文件判定归本功能。UU 全部以上游为底重放；上游把 hook、ai-vault、activity、标签标题与 agent-status 拆进大量子目录（`agent-hooks/server/`、`agent-hook-listener/normalization/`、`wsl-guest/agent-hooks/{server,status}/`、`ai-vault/{listing,parsing,scan-service,scanners,session-titles}/`、`activity/{threads,events}/`、`lib/agent-session/history/title-sync/`、`store/terminals/tabs/presentation/`、`shared/agent-status/{presentation,lifecycle}/` 等），约 60 条接缝 mustContain 不变只换位置。为不让上游文件超 300 行：`projectSessionNameSlot` 移到自有 `session-names/session-name-tab-title-projection.ts`，接缝改为 `createSessionNameTabTitleProjection`；wsl `agent-hook-server.ts` 恢复上游原样，缓存记录与被拒探测下沉到 `agent-hook-event-admission.ts`、`agent-hook-request.ts`；`normalize-hook-payload.ts` 里 Claude 替换守卫与 Codex 标题任务拒绝从 OpenCode 信封解析之后挪到 jcode 路由处，对 claude/codex 来源窗格键相同，唯一可观察差异是被拒的 claude/codex hook 不再刷新 `lastLaunchTokenByPaneKey`、被判继承的 Codex 标题提示也会记入标题会话集合。上游 #41220、#41243 让启动覆盖层有意恢复 `CODEX_THREAD_ID`，fork 规则是任何新窗格都不带 Codex 调用者（否则嵌套 hook 守卫会吞掉该窗格全部 Codex hook），因此 `removeCodexToolCallerIdentity` 移到 `stripInheritedAgentSessionEnv` 之后，并在 `finalizeDaemonPtyEnvironment` 补一行。`useTabGroupItemProjections.ts` 里上游新增的同名 `aiVaultTitle` 与 fork 重复（运行时上游那行会盖掉 fork 值），删上游那 2 行，保留 fork 的 terminalTab 优先。上游 #42104 改为整行按键发布 agent 状态，fork 在 `agent-status-projection.ts` 的 `sessionName` 补丁失去对象，撤接缝，`activity-session-history.test.ts` 改为断言 `AcceptedAgentStatuses.changes()`；同一改动删了已结束 agent 的保留表，`activity-session-name.test.tsx` 的保留行用例改为状态表里的 done 行，断言不变。`claude-session-process-presence.test.ts` 的前置条件改为断言 owner 进程，因为原 `state:'idle'` 已非法、上游改由首个 hook 盖进程身份。上游删除的测试里守护本功能的用例移到自有测试：`codex-unbacked-session-replacement.test.ts`、`session-parse-cache-name-fields.test.ts`、`activity-test-fixtures.ts`、`activity-prompt-priority.test.ts`、`session-name-state-clock.test.ts`、`session-name-generated-title-admission.test.ts`、`sortable-tab-session-title.test.tsx`、`history-search-canonical-title.test.ts`、`session-name-slot-workspace-session.test.ts` 等；`server-relayed-claude-permission-replay`（#43394）、`session-title-file-reader`（#41177）、`session-scanner-scope-walk`（#41520）、`runtime-orchestration-sender-names`（#44970）、`activity-answered-ask-timeline`（#38292）、`activity-auto-mark-read-loop.react185`（#43435）上游删除或新址不含 fork 断言，未补测；`mirrored-terminal-custom-title.test.ts`（#37581）的行为由自有 `mirror-host-manual-name.test.ts` 守护。`session-name-slot-schema.ts` 加 `kind` 并导出 `sessionNameSlotEvidenceFields`，登记到上游 `workspace-layout-params.ts`。无主的 `state-equality-files.ts`、`state-equality-tabs.ts` 里 fork 改动来自 `b4839c7f08f`，按本功能重放。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 94→85 条：65 条换路径，3 条换 mustContain（`server-status-update.ts`、`server-status-application.ts`、`server-ingest-normalization.ts`），5 条随文件拆分换位置与文本，新增 `workspace-layout-params.ts`、`sortable-tab-props.ts`、`ai-vault-tab-title-requests.ts` 三条，退役 12 条；`tests` 去掉 11 个上游测试、加 13 个自有或新路径测试；8 条 checks 换路径；`ownedPaths` 与 checks 里 e2e tsconfig 换到 `tests/e2e/desktop/electron-fixtures/`；`dependsOn` 24→40 条（按导入审计补 `agent-status/contracts/`、`agent-hook-listener/transport/`、`ai-vault/parsing/` 等拆分后的模块）。合并后没有本功能的单独修复提交。新棘轮基线登记 5 条（计数 5）：recurring-timer `session-name-store.ts` 1；whole-hot-map-selector `use-activity-session-names.ts` 订阅整张 `agentStatusByPaneKey`、`runtimePaneTitlesByTabId`、`terminalLayoutsByTabId`、`unifiedTabsByWorktree` 各 1（提交 `6244eac0a4`，不涉及 React Compiler）。
- 验证证据：登记 checks 11 条全部通过，合计 79 文件 372 项（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；冲突解法与上述取舍见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/report-B-session-names.md`、`report-G-shared.md`、`phase2-B.tsv`、`decisions.tsv`；棘轮清单 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/ratchet-refactor-backlog.tsv`，当前 HEAD 复核 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/journal-records/ratchets-at-2abf3d8ad1.log`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。本机真机抽查通过：初始名 Golden Stub Agent，标签右键「Change Title」改名后标签与侧栏会话行同步（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md` 第 3 项，截图 `evidence/sn-1-initial-name`、`sn-3-renamed`）。Activity、通知、历史与 SSH 未在同步后真机复验。
- 未解决问题：待用户拍板三项——上游 #38518、#38677 只让 `kind: 'named'` 盖过快捷命令标签，桌面与 agent 行保 fork 顺序，移动端仍按上游判断；上游并行的一套会话命名（`titleKind`/`kind`、`sessionTitleFromHost`、`terminal-session-names`）与 fork（`providerName`/`nameEvidence`）并存只做兼容，host 发 `kind: 'named'` 不带 providerName 时 fork 投影可能降级；`stripInheritedAgentSessionEnv` 与 fork `removeCodexToolCallerIdentity` 现在重复，fork 规则更严格。另有：`normalize-hook-payload.ts` 准入前移的可观察差异未真机验证；`providerTurnId` 两行来自已下线的 Issues 看板、无人读取，未删；棘轮基线登记的 5 条待重构，跟踪：Fartown/orca#153。
- 下一步：请用户就上面三项拍板；下次真机回归在本机与 SSH 各覆盖改名、Activity 与通知；按 Fartown/orca#153 把整表订阅改成派生选择并缩减基线。

### 2026-11-03 手动名优先，并保留 D-009 的 Codex 准入（implementing）

- 本轮目标：按 D-010 把手动名提到排序第一；按 D-011 保留 D-009，把 3 条上游 ephemeral 接管用例改成 fork 的预期。即上一条记录里待定的 B、A 两组。
- 完成内容：
  - 公共排序把 `user` 提到第一；Agent 标签的 `customTitle`/`customLabel` 作为手动名，先于会话级人工名；`labelTitle` 只剩 quick-command。
  - `getAgentRowConversationName` 在单 pane 时把标签改名作为手动名，Dashboard、Activity、通知、编排发件人名都走这里。
  - Activity 的「已确认原生名」捷径在标签自带手动名（含原生聊天的保存名）时让路。
  - fork 契约测试按新规则更新，新增「Agent 标签手动名高于 Provider 名和实时标题」和 Activity 挂载用例；上游 #31358 的手动改名用例不改即通过。
  - 3 条上游 ephemeral 接管用例改为断言旧行不变，并加 D-009 注释。
- 代码或文档变更：
  - `src/shared/session-display-title.ts`、`src/shared/tab-title-resolution.ts`、`src/shared/agent-row-conversation-name.ts`、`src/renderer/src/session-names/use-activity-session-names.ts`
  - fork 测试：`session-name-priority`、`session-name-slot`、`session-display-title`、`tab-title-resolution`、`agent-row-conversation-name`、`activity-session-name`、`mirror-host-manual-name`、`history-session-name`、`provider-name-store-chain`、`session-name-cache-projection`、`session-name-notification`、`session-name-history-actions`、`provider-name-file-chain`、`ai-vault-tab-title-sync`、`tab-title-tooltip`
  - 上游测试：`src/main/agent-hooks/server-codex-side-thread.test.ts`、`src/wsl-guest/agent-hook-server-codex-side-thread.test.ts`
  - 需求 REQ-025/REQ-028、方案 §0/§1/§2.1/§2.2/§4/§8、本 journal
- 验证证据：本功能登记的 checks 涉及路径、原 7 条失败用例所在 5 个文件、`src/shared`、`src/renderer/src/components/dashboard` 用 `node config/scripts/run-vitest.mjs`（bun）跑过；`pnpm tc:web`、`pnpm tc:node` 通过。
- 未解决问题：
  - `tests/cases/Provider优先命名验收.md` 中 Provider 与人工名先后的预期还是旧规则，需标记 needs-update 并改写；
  - 没有真机截图验证桌面标签与手机会话列表；
  - ephemeral Codex 新会话不接管 pane 是 D-011 接受的已知限制。
- 下一步：登记新接缝；真机逐屏确认手动改名在桌面标签、Dashboard、Activity、通知和手机列表一致。

### 2026-11-03 同步后与上游新测试的冲突：先处理不涉及取舍的两组（implementing）

- 本轮目标：处理同步上游到 8cd6a7e5ee 后，上游新测试和本功能冲突的 7 个用例。诊断报告在 `.docs/upstream-sync-ui-validation/2026-11-02/evidence/session-names-ci-conflicts.md`。
- 完成内容：
  - C 组：Activity 没把原生聊天标签当成会话的容器，显示成泛泛的 `Codex`，而 Dashboard 显示 `Codex Chat`。这是合并时没跟上上游 #31602，违反 REQ-025「各入口用同一规则」。已改 fork 自有的 `use-activity-session-names.ts`：原生聊天标签一律算作会话容器。
  - D 组：换会话后，fork 有意不让新会话沿用旧会话的状态时钟；`activity-session-history.test.ts` 也断言了同一规则，以免 Activity 把两次会话的事件合在一起。所以上游 #14654 用例里的两处 `stateStartedAt` 期望改为 7000，侧栏排序的断言保持不动，并登记为接缝。
- 代码或文档变更：上述 fork 文件、上游测试 `agent-status-row-order-origin.test.ts`，以及接缝登记和架构策略。
- 验证证据：C 组相关的 60 个文件 404 条用例通过；D 组用例和 `activity-session-history.test.ts` 共 14 条通过；`check:fork-features` 和 `check:architecture-policies` 通过。
- 未解决问题：
  - A 组（Codex 新开的 ephemeral 会话能否接管 pane，涉及 D-009）待用户决定；
  - B 组（Agent 标签手动改名后，排在实时标题之后，涉及 REQ-025）待用户确认是否保留。
- 下一步：用户决定 A、B 两组后再改，然后一起推送。

### 2026-11-02 同步上游 c9845c5f9c：接入主机保存的聊天名

- 本轮目标：合并上游后保住会话名的一致性与身份保护。
- 完成内容：
  - 上游 #31602 把原生聊天的名字改为保存在执行主机上。Activity 现在把它当作「人工名」一级参与排序，与标签页、Dashboard 一致（REQ-025）。
  - 上游 #31780 在处理 hook 前就会探测原主是否存活。fork 在上游已探测时跳过自己那次，拿不准时仍会探测；本机和 relay 两侧都已覆盖。
  - 接缝跟随上游搬家：local-pty、agent-status 子目录。三个超行文件里的 fork 代码移进功能自有模块，行为不变。
- 代码或文档变更：
  - `use-activity-session-names.ts`
  - `claude-session-activity.ts`
  - `session-name-live-entry.ts`
  - `session-ownership-listener-caches.ts`
  - 相关测试与本记录
- 验证证据：本功能登记的 11 条 checks 全部通过，记录在 `.docs/upstream-sync-ui-validation/2026-11-02/evidence/feature-checks/`。
- 未解决问题：
  - 上游新增的 `agent-generated-tab-titles.ts` 遇到手动名就跳过，与 fork 在渲染进程的做法相反，需要真机确认。
  - 上游的 `codex-ephemeral-threads.ts` 与 `codex-title-task-admission` 有重叠，暂时保留 fork 实现。
- 下一步：真机验证 Activity、标签页和通知三处的名字是否一致。

### 2026-10-09 同步上游 main 13c9f1fcc8

- 本轮目标：同步上游并保留已登记功能行为。
- 完成内容：合并上游结构化聊天标题来源与 fork 终端会话名称投影，保留各自会话的手动名称优先级。
- 代码或文档变更：对应功能接缝、功能登记与本记录。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-09/`；首组冲突回归 65 项通过；合并提交后继续执行完整门禁与功能检查。
- 未解决问题：完整同步检查仍在进行，结果以该目录 README 和日志为准；本次记录不改变此前未完成验收的状态。
- 下一步：完成同步门禁后推送集成分支。

### 2026-10-06 同步上游 5cf3585b78：上游中断对账用例与活跃窗口对齐（testing）

- 本轮目标：让 PR CI 的单测分片恢复通过；上游 #24878 新增的 `src/relay/agent-hook-interrupt-reconciliation.test.ts` 里「new-session 取代旧行」一例在 fork 上稳定失败（纯上游通过）。
- 完成内容：该例在原会话刚活跃时，从未携带进程身份的发送方补发 `session-b` 的 SessionStart。按本功能的 30 秒活跃窗口，这正是被拒收的后台调用，旧行仍归 `session-a`，中断命令自然仍有效。生产行为不改；用例在补发前把时钟推过 `CLAUDE_SESSION_ACTIVITY_WINDOW_MS`，与 fork 自己的 `claude-session-relay.test.ts`「安静后才接纳」一致，上游要验证的「被取代后旧命令失效」保持不变。
- 代码或文档变更：`src/relay/agent-hook-interrupt-reconciliation.test.ts` 登记为本功能接缝，并加入 `fork-integration-scope` 与本功能策略的允许清单。
- 验证证据：改前本地连跑 3 次均失败、纯上游 `origin/main` 通过；改后该文件与 `src/main/claude-session-ownership`、`src/shared/claude-session-ownership` 共 6 个文件 48 例连跑 2 次通过；`check:fork-features`、`check:architecture-policies --base Fartown/main` 通过。
- 未解决问题：无。
- 下一步：随 `fork/integration` 推送，合入在途 PR 后重跑 CI。

### 2026-10-06 同步上游 d17351401d：会话保护与上游进程在线模型并存（testing）

- 本轮目标：把上游 1166 个提交合入 `fork/integration`，保住会话命名与 Claude/Codex 会话保护，并让 Claude 30 秒活跃窗口与上游新加的进程在线（presence）模型共存。
- 完成内容：解开 hook 监听、relay、PTY 环境、Activity、AI Vault、通知等冲突；上游删除扫描 worker，会话名证据迁到生产路径 service 进程的扫描缓存；Claude 窗口新增两条放行规则（同一进程切换会话、原主进程已退出），被拒的外来进程 hook 会请执行主机探测原主是否存活（本机与 relay 两侧）；修复上游 SSH 适配层漏转 `agentPresence`（远端 Claude 退出后客户端状态不清），客户端对带 presence 的 relay 采纳 relay 的判定，旧 relay 仍按客户端窗口兜底；三个被合并挤出行数上限的上游文件把 fork 部分移入 fork 模块。
- 代码或文档变更：`src/shared/claude-session-ownership/claude-session-activity.ts`、`src/shared/session-names/session-ownership-listener-caches.ts`（新）、`src/main/session-names/relay-session-payload-admission.ts`（新）、`src/main/session-names/scanned-session-name-evidence.ts`（新）、`src/shared/session-names/relay-session-admission.ts`；接缝 `src/shared/agent-hook-listener/listener-state.ts`、`src/main/agent-hooks/server/server-ingest-normalization.ts`、`server-status-update.ts`、`server-ingest-remote.ts`、`src/relay/agent-hook-server.ts`、`agent-hook-request.ts`、`src/main/ssh/ssh-relay-session.ts`、`src/main/ai-vault/session-scanner-service-entry.ts`、`session-scanner-accumulator.ts`、`src/renderer/src/components/right-sidebar/AiVaultSessionVirtualList.tsx`；登记表随上游挪动的接缝更新（`agent-state-history.ts`、`agent-status-live-entry-state-history.ts`、`session-parse-cache-snapshot-serialization.ts`），撤下上游已删除的 `pane-agent-identity-inventory.test.ts` 接缝；新增测试 `claude-session-process-presence.test.ts`、`claude-session-relay-presence.test.ts`、`scanned-session-name-evidence.test.ts`、`history-list-canonical-title.test.tsx`。
- 验证证据：同步后 `pnpm sync:upstream` 的功能登记门禁、架构门禁（14 个策略集）与 25 条功能检查全部通过（`.docs/upstream-sync/2026-10-05/sync-run3.txt`），`pnpm tc` 通过，暂存的 10259 个代码文件 oxlint 零错误；上游 3 个进程在线测试与 fork 保护测试全部通过，新规则测试均做过反向验证（拆掉规则或接线即变红）；真机（隐藏隔离实例、真实 Claude CLI）本机 L2 后台调用被拒、窗口内 `/clear` 即时接管、退出重开接管各 2/2，SSH（本机 2222 root sshd、隔离 HOME）后台调用被拒 3/3、窗口内 `/clear` 6/6、退出后执行主机侧状态清除 3 轮，见 `.docs/upstream-sync-ui-validation/2026-10-05/README.md`（git 忽略）。
- 未解决问题：`d6d042cd88` 的兜底（所有者行无进程时用上一个被接受 hook 的进程）在真机路径上未被触发，只有单测覆盖；被拒 hook 触发的存活探测只在途去重，后台调用 hook 密集时会多次探测（与上游对已接受嵌套 agent 的探测频率相同）；e2e 隔离实例里经 New tab 启动的 Claude 拿到真实 HOME（测试基础设施问题，验证脚本已绕过，根因未定位）。
- 下一步：随 `fork/integration` 推送；后续同步关注上游 presence 模型与 SSH 适配层变化。

### 2026-09-14 — Codex 回归摘要不再改写主会话名（testing）

- 本轮目标：查清用户截图里 Codex tab 标题与会话内容无关的原因，并在接收层堵住来源；不改动其它命名优先级。
- 完成内容：定位为 Codex 刷新 Conversation recap 卡片时在用户 pane 上跑的一次性内部轮次，其 Stop 带 catch-up 提示词与 `{"recap": …}` 输出、会话 ID 一次性且无 rollout。把已有的"缺 transcript 不得顶替带 transcript 的在位会话"判据从 SessionStart 扩展到该会话的全部事件，按 D-009 走结构判据而非继续枚举文案；不记忆被拒会话，真实会话仍能用下一次带 transcript 的事件接管 pane。提示词匹配只保留一处，用于让已落盘的 recap 派生名失去候选资格。
- 代码或文档变更：新增 `src/shared/session-names/codex-recap-task-text.ts` 及其测试；修改 `src/shared/session-names/codex-title-task-admission.ts`（函数更名为 `shouldRejectUnbackedCodexSessionEvent` 并放宽判据）与 `src/shared/session-names/session-name-candidate-quality.ts`；两处已登记接缝 `src/shared/agent-hook-listener.ts`、`src/main/agent-hooks/server/server-ingest-remote.ts` 同步调用点；`src/main/codex-session-ownership/codex-title-task-admission.test.ts` 新增 recap 两例。文档新增 TC-267、本轮 Test Run 与 `.docs/codex-recap-session-name-ui-validation/2026-09-14/` 证据目录。
- 验证证据：见[本轮 Test Run](tests/runs/2026-09-14-Codex回归摘要命名.md)。取证来自用户 profile 的真实 Hook 记录，规则级回归先 RED 后 GREEN。
- 未解决问题：Issues 侧已入库的历史 recap 轮次与 vault 缓存里的旧 recap 会话未回溯清理；已写坏的 `generatedTitle` 要等下一条真实提示词才被覆盖；未做真机 App 与真实 SSH relay 验证；其它 Provider 的同类内部任务不由本轮保证。
- 下一步：等用户决定是否合入与重新构建；真机验证需用户授权后在其 Orca 上进行，本轮不提交合并、不替换用户运行包。

### 2026-09-12 — 对齐上游通知字段的回归断言

- 本轮目标：按用户授权在 PR #9 修复既有单测失败，不修改命名功能。
- 完成内容：复现通知投递两项失败；保留精确完整对象断言，补上上游已发布的 `emittedAt` 与 `agentState` 字段。
- 代码或文档变更：只改通知测试及本记录，生产通知内容、名称优先级和投递逻辑不变。
- 验证证据：修复前两项均失败，修复后三个文件 23 项通过，覆盖原生支持与不支持、手机投递和名称格式。
- 未解决问题：远端 CI 待新提交完成；没有把本次断言维护视为全量命名重新验收。
- 下一步：随 [PR #9](https://github.com/Fartown/orca/pull/9) 完成 CI 并合入集成分支。

### 2026-09-11 — 修复合码关联失败

- 本轮目标：完成已授权的提交与 PR 合入，不带 CI 红灯交付。
- 完成内容：恢复 GitHub 授权并推送 `8d6a4e5c3`；复现旧 CI 的五条关联失败。结构化 host turn 不再被 Provider 元数据更新重置；公共订阅删除依赖新数组的冗余 Effect；补齐精确响应、容器标签、初始化扫描和身份调用点断言。
- 代码或文档变更：两处既有产品模块、关联测试与四个测试接缝登记；扩充注册 checks 为九组，新增本轮 Test Run。不修改需求、wire、存储或用户 App。
- 验证证据：初始五文件 47 PASS/5 FAIL；修复后 26 文件 152/152、九组注册回归通过。React Doctor 无 error，完整 tc、普通/type-aware lint、架构/功能/文档、本地化与 max-lines 门禁通过；[失败归类与执行记录](tests/runs/2026-09-11-合码关联回归.md)。首轮测试输入类型错误已修正并复跑通过。
- 未解决问题：当前修复的远端 CI 尚未完成；前次 Dashboard 缺口保持原状，完整需求仍为 implementing。
- 下一步：补齐本地门禁、提交修复、推送并等待远端 checks，全部通过后合入 PR；保留本地集成工作树未提交内容。

### 2026-09-11 — 行为等价去重

- 本轮目标：保留全部命名与身份保护功能，删除确定相同的代码和配置。
- 完成内容：parser 复用上游 worker helper，删除重复实现；保留 metadata title 精确来源。去掉一条重复打包排除，配置恢复为集成基线；两个产品源码及打包配置净减 13 行。
- 代码或文档变更：新增 17 个行为断言并登记依赖/测试；补此前文档迁移遗漏的 18 个具体 scope 路径。保留用户原 dirty 状态，不更改迁移内容或扩大 Issues 产品权限；parser 状态不搬回。
- 验证证据：改前/改后同集合 8 文件 58/58，名称与结果逐项一致；8 组 session-names 注册检查全部通过。完整 tc、定向普通/type-aware lint、fork/架构及四项本地化和 max-lines ratchet 通过；[本轮执行记录](tests/runs/2026-09-11-等价去重回归.md)。架构首轮迁移登记失败留有原日志。
- 未解决问题：前次 Dashboard 非活动 pane 候选缺口未修；未跑真实 UI/Provider/SSH/Windows 或新安装包，不把纯整理声明为整体需求完成。
- 下一步：本轮交付未提交的等价修改；其他功能修复单独处理，不自动删功能、提交、合入或替换 App。

### 2026-09-10 — 合入最新集成并构建人工验收包

- 本轮目标：暂停收敛，按用户要求从集成分支更新当前功能分支，构建并准备替换本地 App。
- 完成内容：合并远端集成 831bde8f7（Artifact 默认本地 HTTP）；本地 merge commit 为 4f8b0d75d，完整命名代码保留。构建 arm64/x64 包，arm64 安装暂存已复制并核对哈希。
- 代码或文档变更：仅接收集成已有变更，索引冲突通过生成器解决；需求拆分文档已恢复且未提交，具名 stash 保留；未 push 或反向合入集成。
- 验证证据：pnpm build:mac exit 0，版本 1.4.197-local.1789031541198.4f8b0d75d26f；构建内类型检查、包内 daemon/插件资源验证通过；41 条定向回归、fork-docs、fork-features、architecture-policies 通过。详情见 `.docs/session-name-merge-ui-validation/2026-09-10/evidence/local-app-install-4f8b0d75d.md`。
- 安装与人工反馈：用户许可后已替换 `/Applications/Orca (local).app` 并正常启动，安装版本/哈希与候选一致，新主进程 PID 56509；旧包可恢复，用户数据保留，未主动终止持有终端的 daemon。用户随后确认顶部“没问题了”。
- 未解决问题：本轮没有补做自动化 UI/Provider 全量验收；用户对顶部的确认不扩大为其他入口全部通过。
- 下一步：保留当前安装版本，停止顶部排查和代码收敛，等待用户后续验收决定；不 push 或反向合入集成。

### 2026-09-10 — 回应 Claude 删减评审并验证 B/D 变体

- 本轮目标：按评审第 4 节，给出 69 个上游接缝逐文件表、A/B/C/D 用户损失与 B/D 反例结果；不实施删除、提交或合入。
- 完成内容：固定产品 SHA，核对两个上游 ref 的 69 项集合一致；逐文件建议为保留 42、缩小 9、有条件撤回 18。B 保留 Activity 改名失效和 host 新 SID 时钟；D 去代次与保留当前 pane/回包身份检查分开。A 通知回上游行为作为待用户选择的范围，不自动改变 REQ-025。
- 代码或文档变更：新增逐文件评审，原范围审查新增 §4.3 回链；ignored 目录保存 B/F 与 D 加载时变体、原始报告、轨迹和 69 项审计脚本。产品源码、需求、registry、policy 未在本轮修改；工作树先前的需求拆分变更保留。
- 验证证据：B baseline 原 12/12、适配 5/5、额外 probe 7/7；B 原集合 7 个有效通过、历史 suite 因退出接口无法收集，适配 5 个均失败，额外 probe 3 通过/4 失败（核心 2、边界 2）。D baseline 38/38，变体 22 通过/16 失败（核心 5、边界 10、退出合同 1）；另一个普通 A→B probe 基线通过、D 失败。集合有重叠，不累加独立覆盖数；完整命令和失败清单见新报告。
- 交付校验：69 路径与 42/9/18 动作合计核对通过；新旧 research 文档校验、fork-docs、git diff --check 通过，git diff HEAD -- src 为空。这些是交付物检查，不是产品通过证明。
- 未解决问题：B/D 原案不是可直接执行的安全删法；修正版尚未组合实施并重跑。69→51 依赖通知与 History 等范围选择和修正版验收，不是已实现减量。没有真实 App、Provider、SSH、系统通知或安装包验证。
- 下一步：交付评审，等待用户决定 A（通知是否保留会话名）；产品删除、提交和合入继续暂停。

### 2026-09-10 — 重新 review 删减建议并运行反例

- 本轮目标：响应用户“你再重新好好review一遍”，主动挑战上一轮的删除边界，不实施产品精简或恢复合入。
- 完成内容：撤回直接删公共 watch、撤分屏初始化的建议；Activity 历史与当前时钟拆开，通知冷读注明永久备用名代价，binding 增强与普通替换清理分开。metadata 新增 worker 副本是明确可复用上游的重复；未证明能大幅减少产品文件数。
- 代码或文档变更：更新原范围审查 §4.2，§4.1 保留为历史待审提案并标明撤回。新增 ignored 加载时删除模拟与原始 JSON 报告；`src/` 未变，旧需求/历史测试结果不改。
- 验证证据：基线 12/12；去 watch 2 个命名用例失败、撤 split 2 失败/2 通过、旧时钟输入下取消 renderer 处理 1 失败。独立审计四文件 38/38，含与主流程重复的 4 个分屏用例。模拟失败用于否定删法，不计为当前产品回归；没有运行真实 App/SSH/Provider/通知。
- 未解决问题：通知后台冷缓存的完整 UI 场景仅有源码推导；简化后的 binding、历史/prompt 替代没有实施验证。用户允许边界不等于正常分屏或挂载列表改名可失效；未对新精简版作完成保证。
- 下一步：本轮交付修正后的 review，暂停产品删除、提交、PR 合入、打包和用户 App 操作；后续精简只按明确的最小依赖修改并逐项回归。

### 2026-09-10 — 按主流程与上游冲突成本筛选减法

- 本轮目标：回答用户“哪些可以删掉”；主要功能必须保留，边界可接受，少与上游 main 冲突。
- 完成内容：补查通知冷读、Activity 历史/时钟、首 prompt 现成承载、绑定代次、重复轮询、分屏附带修复和 metadata 副本。明确接受损失与保留的基本身份隔离。
- 代码或文档变更：范围审查补充 §4.1；不修改产品代码、需求条目或功能登记，不执行删除。
- 验证证据：静态依赖和上游对照；原 metadata 文件与本地 origin/main 完全一致，少冲突方向为保留原文件而非删除；首 prompt setter 的保留/换 SID 清理规则已抽读。
- 未解决问题：删减后的等价性与混合版本行为尚未测试；边界取舍不等于允许跨 host/SID 串名或覆盖其他 fork 功能。
- 下一步：据此选择减法执行范围，实施后以真实主流程验收；当前没有提交、合入或安装。

### 2026-09-10 — 审查既有命名改动范围

- 本轮目标：按用户“继续”，审查改动必要性与可收缩对象，不扩实现或恢复合入。
- 完成内容：固定 754c1efff→d34fa3697，归类 98 个产品文件；此前 100 的统计含两个测试夹具。确认 Provider/公共读取的实际复用、旧 metadata 静态孤儿、双刷新控制及 Activity/通知与核心的交叉依赖。
- 代码或文档变更：新增范围审查及过程证据，需求条目不变，产品代码未改。
- 验证证据：git diff 清点与源码调用追踪，主流程抽读两个只读模块审计的关键链；research 校验通过（1 图、32 个文件索引）、task-leader 校验通过（19 文档）、fork-docs 与 diff --check 通过。git diff HEAD -- src 为空；无产品测试或 App 运行。
- 未解决问题：尚无缩减后的行为等价证明和精确可删行数；原生 cleared 无生产构造点，增量缓存疑点未实测，不补写 PASS。
- 下一步：以本次审查作为现有差异收敛依据；需求拆分和本轮审查均未提交，合并继续暂停。

### 2026-09-10 — 纠正命名需求归属

- 本轮目标：执行用户要求，将命名从 Issues 单独拆出，不再停留在解释。
- 完成内容：建立独立需求主稿，迁移 16 份已有命名文档；历史编号、执行结论和证据路径保留。
- 代码或文档变更：公共模块、接缝与检查归 session-names；Issues 保留组织/绑定/恢复及公共命名消费关系。无运行时代码变更。
- 验证证据：task-leader 结构校验通过（18 文档、3 个 REQ、36 个 TC、5 个 D、7 份 Test Run）；fork-features、fork-docs、architecture-policies 和 git diff --check 通过。22 份相关文档链接无缺失，原功能登记的 checks/tests/requiredFiles 无丢失；16 份迁移文档仅更新归属、路径，以及 3 份 Test Case 的外部引用/章节格式，原预期断言和历史执行结果保留。证据在 `.docs/session-name-merge-ui-validation/2026-09-10/`；原测试结果不冒充本轮重测。
- 未解决问题：既有 PR 尚未合入；全入口与边界验收仍以原 Test Run 为准。
- 下一步：独立需求入口已就绪；本轮归属纠正保留在当前功能工作树，尚未提交或同步到 PR，合并继续暂停。

### 2026-09-10 — 会话命名修复合入集成基线（testing）

- 本轮目标：按用户“合入啊”推进已验证核心修复到 fork/integration，不恢复已暂停的边界扩展。
- 完成内容：完整修复提交为 9493456fb；合并本地集成 754c1efff，保留上游扫描器消息流、sidecar 更新及标题搜索优化。
- 代码或文档变更：扫描器抽取后的状态继续传递 messages；等长原生改名强制重读规则移到现有 cache 调用点。集成中 f9f4855e7 的旧忙碌状态抑制实现被已确认 D-004/005 的 30 秒活动窗口替代，清除旧私有 map/模块；对应准入回归由已登记的 Claude 活动窗口与 relay 测试覆盖，不叠加两套规则。注册表保留双方接缝及检查，索引重新生成。
- 验证证据：9493456fb 提交 Hook 全部通过；合并后类型、注册回归及门禁正在重跑。此前真实 CLI 的 8 个核心检查点属于合并前冻结构建，不冒充新基线 UI 证据。
- 未解决问题：尚未 push、创建 PR 或合入；集成工作区原有未提交文档不纳入本提交。
- 下一步：完成合并后验证并通过 PR 合入，保留集成工作区改动；不安装或重启日常 App。

### 2026-09-10 — 按用户要求先测核心主流程（testing）

- 本轮目标：先跑通真实Claude/Codex启动、Provider名称读取和Top/Workspace左侧/普通Dashboard一致显示、原生改名同步。
- 完成内容：暂停设置、历史、分屏、搜索等边界扩展；真实Codex正常启动复现内部标题任务夺身份/污染prompt，保留原始Hook入口证据，补齐SessionStart与后续事件保护后重建复验。
- 代码或文档变更：TC-266；shared normalizer与main remote既有接缝复用严格标题模板判据，阻止无transcript的新Start覆盖已有主身份，并保留已识别标题任务的短小listener私有记录；无新DB/RPC/wire。保留此前修复与原始FAIL。
- 验证证据：同一新构建两次独立运行，真实Claude print命名/改名4检查点PASS，真实Codex交互启动/改名4检查点PASS；Codex内部B三条真实Hook全部拒收，338采样错误身份0，原生index与最终三面截图已独立核对。88文件844通过/9跳过、9组注册检查与tc/架构/fork/docs/lint/本地化通过；证据在 `.docs/session-name-core-ui-validation/2026-09-10/`。两轮RED及脚本/环境失败保留，不冒充一次全绿运行。
- 未解决问题：Activity原始任务关键词搜索未命中先记录deferred；其他未验边界不阻塞本轮核心执行，但不改记PASS。
- 下一步：核心命名验证已完成并交付截图/报告；不恢复已暂停的边界扩展。Claude交互onboarding不在本轮PASS内；当前未提交、合入或安装。

### 2026-09-10 — Activity 公共命名与历史身份（testing）

- 本轮目标：补 TC-245/247 的实际 Activity 消费链，覆盖只改名、同 pane 换会话和关闭生成设置，保留任务/状态预览。
- 真实失败续修：隐藏App第三轮13个检查点通过后，A4暴露同状态换SID仍复用main旧时钟，Activity把B去重后显示A。省略timing的builder测试没有覆盖真实入口。已保存原始FAIL并补HTTP、携旧timing、重复B及实际IPC→挂载Activity回归；修复main状态时钟与旧host兼容，源码回归15项通过，重建UI验证中。
- 完成内容：Activity 订阅公共精确身份名称，复用同一候选排序；agent-session 保留分离的 native/generated/container 字段，证据变化使投影失效。历史保存自身可选命名身份；明确 SID 替换即使状态相同也封存旧记录、重置状态时间、不沿用旧实时名；legacy 缺证据不猜当前 SID。原历史上限不变，不新增命名持久化系统。
- 代码或文档变更：逻辑位于 session-names owned 路径；Activity、状态构建器、共享可选历史类型及 paired equality/publication 为登记接缝。同步 TC-245/247 的入口、设置和来源断言。
- 验证证据：首批挂载实际 store/Hook 的 4 个反例全部失败；补测 A done→B done 再发现 1 项真实失败；对照 TC-245 又发现关闭生成设置仍派生的反例。逐项修复后扩展回归与隐藏 App 运行中，最终结果见本轮 Test Run 和 `.docs/session-name-activity-ui-validation/2026-09-10/`。
- 未解决问题：不能把单函数或直接完整状态输入的通过当真实入口证明；首版分屏测试使用错误 layout children/sizes，被 typecheck 发现后改为现有 first/second/ratio。UI 仍为隔离 Provider 格式文件/HTTP Hook，不等同真实 Provider CLI、真实 SSH 或用户安装包。全量消费矩阵仍未完成。
- 下一步：冻结源码独立重建、完成 Sidebar Activity/legacy 整页有界验证，保存每次失败与修后证据；门禁完成后继续剩余入口。未提交、合入、安装或重启用户 App。

### 2026-09-10 — 通知事件身份与一次性名称快照（testing）

- 本轮目标：补 TC-247 的通知消费链，测试必须穿过真实入口和持续投影失效，不能把直接注入完整状态的单测当验收。
- 完成内容：renderer 通知复用公共候选排序与执行 host 读取，新增可选 sessionTitle，main 统一 desktop/mobile title，保留正文、状态和通知 ID。冷读复用在途 I/O，事件快照单独保留一次结果；Tab/cache 的 ABA 过期保护不撤销。1500ms 超时发送捕获的 fallback 一次，未读仍先发生。
- 代码或文档变更：新增 owned notification/read-snapshot 模块与测试；通知派发/格式化/类型窄接缝。本地 IPC、paired store-patch 显式携带已接受事件的 providerSession；direct SSH 只取同 agent 已接受状态。共享 ParsedAgentStatusPayload 白名单未放宽，未新增名称数据库/编辑RPC。接缝和额外回归已登记。
- 验证证据：首批6项5FAIL，补边界后发现无ID借旧generated、BEL缺名；分屏夹具错误单独修正。真实 Gate ABA 反例从 Codex A 错误回退到正确事件名；当前 A cache/Tab 保留新结果。tc 揭示原快照无身份，本地 IPC/paired 两条生产入口均FAIL后修复；process-exit丢名另1FAIL后修复，增加过期/不同Provider反例。最新完整8组96/94/14/12/102/64/23/187通过、tc/type-aware/全部门禁通过；changed-quality的457分支变更文件三类0新增。新独立构建1场景34.2秒、6检查点/6图PASS，五次真实事件snapshot含SID/path并到main mobile replay；主流程目视原生“继续”和ABA图，独立重算21141源码/952产物，runtime与产物0差异，仅强化测试有test-only漂移。
- 未解决问题：初版测试传完整 AgentStatusEntry 绕过 producer 字段筛选，是测试遗漏；单独 mock resolver 没覆盖 Gate 失效也是遗漏。新增字段是快照不是新身份权威；未证明真实Provider准入、所有profile/host隔离或完整消费矩阵。本次隐藏App仍使用Provider格式fixture，禁用原生通知 transport，不算系统横幅/声音/真实手机验收。
- 下一步：继续 Activity 等未完成消费者。`.docs/session-name-notification-ui-validation/2026-09-10/final-report.md`已生成，render/validate均exit0；主流程回读报告、三轮清理记录和validator。三个私有App均exited，profile/home/repo已清理、ownSurvivors0；未安装/重启日常App、未提交合入。UI前两轮采集器误读dismiss帧和unread/quiet窗口时序错误均保留，不算产品FAIL或掩盖为首轮全绿。

### 2026-09-10 — 已确认原生名投影仍被输入安静调度阻塞（testing）

- 本轮目标：跟进History续修隐藏App中“History已改名、Top仍旧名”，不能仅验操作弹窗而漏掉用户要求的跨入口一致。
- 完成内容：主流程目视C2发现不一致，执行者回读22个稀疏样本确认14.688秒内slot持续旧值，真实reader已返回新名且身份未换。现cache通知通过已有快照立即投影当前host/identity，沿用绑定校验和Tab setter；文件I/O仍走原批量/TTL/idle调度。
- 代码或文档变更：`ai-vault-tab-title-sync.ts`、`AiVaultTabTitleSyncGate.tsx`既有接缝；新增owned cache投影测试，ABA回流用例接入新getter；TC-234/246增加持续操作中Top/History联合断言。
- 验证证据：local/ssh两条反例修前全FAIL；修后相关3文件36项通过，覆盖其他host、A换B、unavailable保留、cleared合同和旧响应回流。完整注册7命令69/14/12/92/64/23/187通过，tc/type-aware、架构/fork/docs/max-lines、4本地化通过；changed-code-quality的442分支变更文件三类0新增。新构建1场景41.3秒、28检查点/28图PASS；H2在History新名后立即要求Top同名（1秒上限），连续操作及最终仍一致，7条已新名状态中旧Top异常0。主流程目视C2/H2T并重算52源码hash一致；H5独立普通Refresh、两弹窗、父子隔离及取消无副作用也通过。
- 未解决问题：旧构建27项PASS外补H2T FAIL、整体FAIL，原截图/时间序列保留在attempt-04；前3轮测试脚本/数据错误与H2T产品问题分别记录。最终输入是Provider格式文件/HTTP身份fixture，非真实CLI；全入口、真实Provider准入、跨host/profile及生产包仍未完成。
- 下一步：继续通知/Activity等会话标识消费面与真实Provider/多host验收。五轮私有App/profile/repo已清理、ownSurvivors0；未提交合入、未安装或重启日常App。最终报告位于`.docs/session-name-history-actions-ui-validation/2026-09-10/final-report.md`。

### 2026-09-10 — History 操作、子日志隔离与无Tab独立刷新（testing）

- 本轮目标：覆盖TC-234/243/246遗漏的History删除/接续旁路和Provider改名，不借其他消费者的读取制造通过。
- 完成内容：操作显示接公共排序，保留原始ID/path；共用父SID的子日志不能读写父slot。真实子日志侧车name补可选native证据，旧title不变。History新scan发现改名时通过公共exact reader重新确认，保留较新direct cache与在途已确认名，不把扫描直接视为较新结果。
- 代码或文档变更：History三个消费接缝、Claude subagent scanner窄接缝及owned身份/证据函数；公共store seed增加去重重确认；扩充真实hook/cache/action与临时文件链测试，更新TC-246约束和全量验收账本，登记fork/架构scope。
- 验证证据：History action/父子缓存6项修前全失败、相关19项修后通过；真实子文件3项中1失败后修复、相关17项通过；无Tab刷新2项失败后修复、相关26项通过。完整注册7命令67/14/12/92/64/23/187通过，批次交叉不相加；tc、跨层测试专用tsc、定向type-aware、架构/fork/docs/max-lines和本地化均通过。跨层测试最初放main触发TS6307，迁到既有e2e unit目录并新增独立类型门禁，未删断言或放宽生产tsconfig。隐藏App新构建测试在2026-09-10证据目录进行中，未提前声称通过。
- 未解决问题：本轮代码门禁已全部通过，完整changed-code-quality相对`98b0c329ff39`检查441个分支变更文件、三类0新增，摘要见UI目录`evidence/main-validation.json`；仍待完整UI报告。通知/Activity、其他消费面、真实Provider ownership、跨host/profile、新旧端和生产包验收仍未完成。
- 下一步：完成History真实菜单/取消/子日志/独立刷新验收，若失败继续定位；再补通知与Activity事件时命名。未提交合入、未安装或重启日常App。

### 2026-09-09 — 分屏新PTY就绪后选择状态未同步（testing）

- 本轮目标：跟进本轮隐藏App B2I新增失败，不能用额外点回A再点empty的通过掩盖初始化错误。
- 完成内容：真实Split后10个自然样本跨度944ms，两个PTY已存在、manager/document均选empty，但store/Top仍A。源码中首次persist在新PTY未就绪时规范到旧A，后续layout binding仅补PTYmap。现于同leaf、同numeric pane lifetime仍被manager选中时，同步已有选择；不调用focus，不把迟到的非当前pane重新选中。
- 代码或文档变更：新增owned `session-name-bound-pane-selection.ts`，在`use-terminal-pane-layout-bindings.ts`登记窄接缝；补真实Hook、实际Layout store和Name Gate的初始化/迟到测试，登记fork及架构scope。
- 验证证据：4条新测试修前local/remote形式2 FAIL、2 PASS；修后含PTY spawn/leaf/binding/cache的10文件68项通过。测试首次误选未安装的jsdom导致worker启动失败，改用仓库已有happy-dom，不安装新依赖，该次不记产品反例。完整注册6命令55/12/92/64/23/187通过；tc、架构/fork/docs/max-lines、本地化及定向type-aware/React Doctor通过，完整changed-code-quality相对`98b0c329ff39`的429个分支变更文件三类0新增。新独立构建两场景64.1秒通过：25个UI检查点PASS、2项NOT RUN；Split无需额外点击，33条自然选择样本无不一致，主流程目视B2I与B3R并重算37源码hash均匹配。
- 未解决问题：旧构建24项PASS外另有B2I FAIL、2项NOT RUN，整体FAIL历史保留；旧B2I仅有state时间序列没有精确时刻截图，不能补造。新B2I已有当时截图通过。本轮仍是Provider格式文件/HTTP身份fixture和真实IPC受控交付，不是真实CLI；可信live无人工名、真实sleep场景未运行。真实Provider/全入口/host/安装包总验收仍未完成。
- 下一步：继续未统一的通知/History操作旁路及真实Provider/多host验收，再验证新生产安装包。两个隔离App与profile/repo已清理、残留0，用户App未安装替换、未重启；未提交或合入。

### 2026-09-09 — 绑定代次与公共缓存迟到回流（testing）

- 本轮目标：落实 TC-243/244 的真正换会话、ABA、分屏与断联后更换反例，不把 renderer 保护当成上游身份准入正确的证明。
- 完成内容：请求绑定选中 leaf 的 PTY/generation，每个同步观察到的绑定变更使用独立代次；新身份立即撤旧 native/manual 及无归属的旧 generated。空 shell、歧义 split、已移除 leaf、另一 Provider 不能继续借旧身份。库存缺失保留已确认名并记住最后绑定，直到出现明确替换证据。
- 代码或文档变更：复用既有请求收集、sync、Tab setter；新增 feature-owned 绑定跟踪和反例。公共 cache 增加按 identity 废弃未完成读/TTL 的操作，保留已确认记录；旧读不再发布，新读走正常解析。Gate 接入该操作，不增加 RPC 或持久化字段；登记 store/layout 类型依赖。
- 验证证据：最初 6 条绑定反例全失败；随后旧 generated、其他 Provider/歧义 split/移除 leaf、真实公共 cache ABA、库存缺失后再换 pane 各反例逐项失败后修复。绑定与旧同步 3 文件 41 项通过；完整注册 6 命令通过（51/12/92/64/23/187，交叉不相加），`pnpm tc` 通过。新测试 settings 类型错误已纠正；fork 依赖注册门禁曾报 3 项缺失，补登记后通过。架构、fork/docs、max-lines、本地化三门禁通过；changed-code-quality 相对 `98b0c329ff39` 检查426个分支变更文件，三类0新增。test-only fixture 按既有命名规范改名后，绑定/cache 3文件28项再通过，不新增本地化排除。
- 未解决问题：当前冻结源码的隐藏 App 测试在 `.docs/session-name-binding-ui-validation/2026-09-09/` 进行，尚未取得本轮 UI PASS；上一轮 18 项截图对应旧构建，不能覆盖新增绑定实现。上游准入、真实 Provider、其他消费面/host 和生产包仍未完成。
- 下一步：隔离 UI 实际分屏、A→B 与同路径 ABA 迟到验证，检查 Top/Sidebar 中间态；失败继续修并重建。未安装或重启用户 App，未提交、合入。

### 2026-09-09 — 人工候选投影不等待后台扫描（testing）

- 本轮目标：跟进隐藏App严格U1的Top/Sidebar不同步，区分数据到达、显示投影和测试预期问题。
- 完成内容：不同容器/人工文字暴露旧测试假通过风险；同构建自然计时确认旧U1会收敛而非永久丢名。另以canonical已通知且idle未释放的反例证实显示更新被后台扫描阻塞，复用原投影逻辑改为通知时即时更新，不新增存储、RPC或命名系统。
- 代码或文档变更：`ai-vault-tab-title-sync.ts`及其测试、全量推进Test Run、本Journal；生产输入冻结后交隔离构建复测。
- 验证证据：新反例23项中1 FAIL，修后相关6文件39项通过；完整issues-board注册6命令通过（31/12/92/64/23/187，批次交叉不相加）；类型、代码质量三类0新增、max-lines、fork与架构门禁通过。最终冻结e2e构建40.4秒场景通过，18个核心DOM/稳定截图检查点PASS，2项NOT RUN；主流程目视Top/Sidebar/U1/Dashboard，详情见全量Test Run及`.docs/shared-session-names-ui-validation/2026-09-09/`。
- 未解决问题：原有15秒authority轮询仍可能延迟人工候选到达；不能将独立idle反例说成旧U1全部延迟的根因。全量未完成项仍按Test Run，不安装用户App、不提交或合入。
- 下一步：继续未覆盖消费面和身份代次，再做真实Provider及新生产包验收；本轮测试格式文件不能替代这些项。

### 2026-09-09 — 隐藏App发现等长改名缓存缺陷（testing）

- 本轮目标：让真实读取与最终DOM验收发现单测没有覆盖的错误，失败后继续修复。
- 完成内容：五入口初始自然读取形成证据；Claude等长重写改名在API层仍旧值。独立文件反例复现mtime已变/size相同时的缓存问题，修为仅真实增长才追加解析；不靠换成append把失败抹掉。
- 代码或文档变更：既有session-scanner-parse-cache.ts增长条件、feature seam/architecture登记、provider-name-file-chain.test.ts及本轮Test Run。
- 验证证据：[全量推进记录](tests/runs/2026-09-09-全量命名验收推进.md)：新3项1红，修后含缓存/persist/多Provider的7文件73项通过；隔离旧轮S3失败与append成功分别保留，最终新构建复测进行中。
- 未解决问题：第二轮脚本把absent误期望manual回退，已明确归为测试预期错误并纠正计划；缺少原重写现场stat不补造；Provider格式文件/HTTP身份fixture仍不是实际CLI或用户安装包。全量剩余清单仍未完成。
- 下一步：按修正后的四态预期重新构建/采证，核验等长重写、append、缺名保留及初始无名manual回退，不预记最终PASS。

### 2026-09-09 — 公共名称读取、History与Dashboard续修（implementing）

- 本轮目标：回应反复漏测的问题，补实际写入和消费者反例，不再只测公共排序。
- 完成内容：修renderer低信息旧generated与容器标签阻断；公共renderer读取/订阅复用64条分host批次，Issues退出私有显示请求与缓存；History搜索/主行/拖拽、Dashboard自身pane接同一缓存。修并发新path被吞及无原生名却按5分钟轮询；保留旧人工兼容和幽灵过滤。
- 代码或文档变更：`src/renderer/src/session-names/`、对应title gate/History/Dashboard/Issues seams、renderer写入三处、registry/architecture窄范围登记与Test Run。batcher仅推广输入类型，不改变批次上限与host调度，由原行为测试替代该文件byte-parity pin；没有新增人工名持久化或RPC。
- 验证证据：[全量推进记录](tests/runs/2026-09-09-全量命名验收推进.md)：History旧3项2红、Dashboard旧2项1红、path补全8项1红、缺名轮询22项1红、index兜底2项1红均先复现；扩大23文件153项通过；tc、fork、架构、max-lines、diff及四项本地化检查通过。changed-code-quality三类0新增，issues-board注册6条命令全部通过（批次不累加）。新隔离UI报告进行中，不预记通过。
- 未解决问题：History删除/接续/子行、Activity/通知/其他消费者仍有旁路；同scope全身份、真实切换与ABA/PTY代次未完成，30秒Claude启发式不是全量归属保证。本轮UI采用格式fixture走真解析链，不能冒充真实CLI或用户安装包。
- 下一步：冻结当前构建做hidden Electron证据，再按剩余清单继续修复；不把151项或局部界面PASS当完整交付。未安装、重启用户App、提交或合入。

### 2026-09-09 — 恢复完整命名要求与验收（implementing）

- 本轮目标：回应用户对未按要求实现/测试的质疑，按已确认REQ-025/026/028继续实施，保留完整目标，不把阶段通过当最终交付。
- 完成内容：规格撤出新人工名存储/迁移；公共排序、候选质量、顶部投影修复。Claude/Codex原生证据与首任务分开，经缓存、worker、validator、slot及workspace恢复保留；旧人工名只作兼容候选。Dashboard补同身份校验，合成子会话不继承父名。
- 代码或文档变更：公共session-names与main/session-names、既有读写/解析/组件接缝，登记fork边界；不新建人工名数据库/RPC，不改Provider运行数据。旧混合parse cache提升缓存版本，旧wire title保留，证据为可选字段。
- 验证证据：[全量推进记录](tests/runs/2026-09-09-全量命名验收推进.md)：旧18项13红、parser7项6红、Dashboard3项2红均记录；扫描/命名104文件706项、Dashboard与既有身份保护12文件93项、Issues注册检查46文件186项分别通过（不相加）。实际格式文件和实际store序列化链已测；类型、fork/架构/文档、max-lines、本地化、changed-code-quality均通过。
- 未解决问题：renderer旧提前保护、共享读取/订阅、Issues/History私有读链、真实撤销、真实身份准入及ABA代次、全消费面、default具体归属、生产包端到端仍未完成；前一轮新包已落后于工作区，不能安装它后声称完整修复。
- 下一步：继续逐项修复全量清单，不把706项或任何局部PASS当完整验收；当前App未替换、未重启、未合入，保持implementing。

### 2026-09-09 — 截图中顶部与左侧标题分叉修复（testing）

- 本轮目标：针对用户截图中顶部“继续”/左侧“Read prior Orca session”等不一致，找到首次丢失 Provider 名的显示环节，不用身份保护 PASS 代替命名验收。
- 完成内容：只读核对两条真实 Codex 的 index、SQLite name、Orca aiVaultTitle、Issues provider_title，原生名已经正确读入。确认 TabGroup 重建 TerminalTab 时漏传 aiVaultTitle，TabBar 二次解析转而选择 generatedTitle；补齐该字段，并用 backing terminal 的显式 null 防止复活滞后镜像。
- 代码或文档变更：useTabGroupItemProjections 接缝、feature-owned 回归、fork 注册；不改 Provider 数据、Hook、DB、RPC 或命名排序，不新增 Issues 命名逻辑。
- 验证证据：[顶部名称投影执行记录](tests/runs/2026-09-09-顶部名称投影修复.md)。先复现 4 项红测（含截图两个精确文本），修后新 7 项及相关 39 项共 46 项通过；隔离真实 UI 回放三检查点全部通过，已截图核对左右两条同名。类型、注册检查、架构、文档及本地化门禁通过；新 production 包与 860 个 renderer 资源逐项核对一致。
- 未解决问题：全候选 Provider 第一排序、原生/派生证据分层、default 行具体归属与全消费矩阵尚未验收。用户当前 App 无 CDP，未动其窗口或进程；未将本次修复安装到用户 App。
- 下一步：等待用户确认重启当前 App 后替换新包；保留隔离回放、production 包完整性与用户实时 DOM 的证据边界。全量命名方案仍未完成。

### 2026-09-09 — 生产包身份保护验证（testing）

- 本轮目标：按用户“那你打包测试吧”及追加“打完包 替换安装 测试”，生成当前修复的macOS arm64包，替换本地安装，再从真实app.asar回归；不合入或远端发布。
- 完成内容：生产包已构建并替换到Applications；旧主App退出，旧包备份，常规profile新App已后台启动，未停止终端daemon。修复.docs证据会被打包的真实遗漏；Codex guard独立解包的初判被包体事实否定，已撤掉多余配置/断言，guard实际在main chunks中。
- 代码或文档变更：electron-builder增加.docs排除并登记fork接缝；新增验证产物包边界测试与本轮Test Run。未改身份/名称运行规则。
- 验证证据：[本轮执行记录](tests/runs/2026-09-09-打包身份保护验证.md)，过程位于`.docs/packaged-owner-ui-validation/2026-09-09/`；既有开发构建PASS不代替本轮包验收。
- 未解决问题：安装路径的Codex真实UI回归尚在进行；本轮不重跑Claude全链。
- 下一步：完成已安装包的Codex C1～C4并记录结果与隔离资源清理。

### 2026-09-09 — 修复Codex嵌套Hook抢占（done）

- 本轮目标：修复已实证的独立exec B污染，回归真实subagent和同pane正常重开。
- 完成内容：生产端在HTTP/spool前过滤独立B的完整Hook；检查中发现宿主可能继承外层线程标识，继续补齐新PTY环境清理。最终真实C1/C3/C2/C4均PASS，正常主会话/原生子Agent不误拦，同pane真实退出后可立即新开。
- 代码或文档变更：Codex managed Hook接缝及src/main/codex-session-ownership、local/daemon/relay新PTY接缝、CLI include、fork registry/policy、REQ-028、D-006及TC-261～263；不改Claude窗口、DB/wire或原用户会话/运行包。
- 验证证据：[本轮Test Run](tests/runs/2026-09-09-Codex嵌套调用修复.md)。本轮65个测试文件432通过/4跳过，类型/lint/本地化/fork feature/全量架构门禁通过；真实C3 174、C2 324冻结采样异常0。主流程复核13项源码/build指纹与C2/C4截图；36个测试进程exited、隔离profile删除、精确路径进程残留0，报告render/validate通过。
- 未解决问题：旧/其他Codex版本缺失调用者变量、自定义wrapper重注入变量、真实SSH/Windows及全部交互式TUI未覆盖；首prompt仍被现有槽标成provider，本轮不冒称完成原生人工名与全量命名统一。
- 下一步：本修复切片完成，未提交、合并、替换用户包；后续命名来源/排序仍按主方案另行推进，不将本条done作为整个Issues需求完成。

### 2026-09-09 — 真实Codex身份与名称验证（testing）

- 本轮目标：按用户“测啊”补Codex真实主/子会话验证，不将Claude或合成兼容测试视为Codex真实通过。
- 完成内容：完成正常Orca入口的真实Codex A→spawn_agent→独立exec B链路，预检/C1/C3通过，C2产品FAIL。原生子任务160份冻结采样异常0，独立B的201份冻结采样97份异常；A后续恢复不能抵消中途抢占。
- 代码或文档变更：新增本轮Test Run及忽略目录中的测试脚本/证据；保留既有Claude保护和上一轮证据，不改产品、不替换用户运行包。
- 验证证据：见[Codex Test Run](tests/runs/2026-09-09-真实Codex身份与名称验证.md)。29条原始Hook、364份总采样、4张hidden截图；主流程独立复算异常并核对8项源码/build指纹。真实子session_meta标v2，以落盘事实而非features预检推断代际。测试App及记录中的32个PID均exited，私有profile及认证副本已删除；用户App仍运行。
- 未解决问题：P1独立B无agent_id却继承同pane/token，顶替主身份/父rollout并污染标题槽，A的运行时attachment脱离；持久issueId未变。A可见名曾退化为短ID，末帧DOM仍detached，未证明所有界面恢复。原生改名、其他命名消费面、SSH/relay均未覆盖；不能把Claude窗口直接视为Codex规则。
- 下一步：以真实FAIL作为Codex独立调用保护的后续修复回归，同时验证合法换会话；本轮只完成用户要求的真实测试，不擅自新增Codex时间窗或身份系统，不发布“全部修好”的结论。

### 2026-09-09 — 真实Claude链路验证（testing）

- 本轮目标：响应用户“真实验证”，补足昨日真实App加合成Hook的证据边界，不更改30秒启发式契约或扩做全量命名。
- 完成内容：从正常Orca入口启动全新真实A，实际Bash调用headless B，再调用真实Agent；最终第七轮1/1 E2E、C1/C2/C3全部PASS。B完整序列在前一A活动后5,302ms内完成；138次连续审计采样异常0，main/renderer身份、父路径、Provider名、DOM行及Issues attachment稳定。只修测试采集、HOME隔离、B认证及选择器，没有改变产品契约。
- 代码或文档变更：本轮只新增Test Run、Journal及忽略目录中的测试脚本/证据，产品源码保持昨日版本；没有恢复原Provider会话或替换用户运行包。
- 验证证据：见[本轮Test Run](tests/runs/2026-09-09-真实Claude活跃窗口保护.md)；9项源码/build指纹一致，三个hidden CDP截图及A/B原生custom-title均保留，主流程独立核对141份总快照并查看C2/C3图片。最终App及profile已清理。首轮测试新会话曾落入默认Provider项目目录，已精确移入可恢复的隔离证据，未清理其他会话；前六轮环境/采集问题全部留痕。
- 未解决问题：30秒外误放、快速重开误拦、其他同ID/OSC/异步候选与全量命名仍为已知边界；本轮不覆盖真实SSH或交互式TUI，不把离散采样说成每帧证明，全量架构基线未解决。
- 下一步：等待用户后续部署/合并指令；本次真实验证已完成，不擅自提交、合并或替换用户运行包，整个Issues需求不标done。

### 2026-09-08 — Claude活跃窗口实施与验证（testing）

- 本轮目标：执行用户“改完验证，有问题接着修”，实现D-004选择的首期保护，不做全量命名重构。
- 完成内容：在独立`feat/claude-owner-window` worktree实现公共30秒窗口，接入shared早期准入、main远端入口及main/relay接受后计时；生命周期清理/移位复用原state，重放不续期。仅SessionStart版本红测仍被下一次prompt绕过，已按D-005补齐同窗后续事件。
- 代码或文档变更：新增领域中立`src/shared/claude-session-ownership/`及main集成测试；5处生产接缝均登记fork registry/policy。更新首期/主方案、REQ-028及TC-255～260；原工作目录的Goal/UI改动保持不动，没有恢复旧Claude会话。
- 验证证据：见[本轮Test Run](tests/runs/2026-09-08-Claude活跃窗口保护.md)。仅启动版本5条有1条后续事件失败，修复后最终142文件1201条通过/9跳过；类型检查、修改文件lint、四项本地化、fork feature/docs及Issues范围门禁通过。最新bundle后台App1条E2E/4检查点通过，9项源码/build指纹一致；两条并发超时用例单独及整组有界重跑通过，未改阈值。
- 未解决问题：全量架构门禁340条范围违规均来自本轮未改路径，未扩大白名单；长静默误放、快速重开误拦、同ID路径/OSC/异步标题和完整命名工程仍未解决。
- 下一步：由用户决定是否合并/启动到实际使用环境；全量架构基线、严格身份/同ID污染与后续命名工程另行处理。不擅自合并/提交/替换用户运行包，整个Issues需求不标done。

### 2026-09-08 按用户选择更新活跃窗口首期方案（designing）

- 本轮目标：按用户“就按这个来吧。更新一下方案”记录Cloud活跃窗口路线，不实施产品代码。
- 完成内容：新增WP0a模块稿并接入命名主方案，明确近期在位活动拒绝不同ID的SessionStart，静默/无在位者沿用原逻辑；W及冷恢复缺时策略未定，补listener私有时间状态而非新DB/wire。保留非启动事件旁路、长静默误放、快速重开误拦和同ID候选污染风险；严格G0/WP0不再阻止首期准备，但仍约束全量完成。
- 代码或文档变更：首期方案、命名主稿、REQ-028阶段边界和D-004；通过仓库生成器刷新docs/issue/README.md，未手改索引。正式用例保持needs-update，原始采样调研、脱敏证据、产品源码及他人Goal/UI修改均未改动。
- 验证证据：4份文档49处本地链接及锚点存在、围栏配对检查通过，git diff --check通过；刷新索引后fork-docs门禁通过。validate_task.py仍报既有TC-201/202表格定义识别问题，未计为通过。本轮未运行产品单测、typecheck或App；首次pnpm文档检查触发环境自动依赖准备及node-pty构建脚本，非产品构建/实现验收，后续直接运行同一仓库文档检查器。
- 未解决问题：W和冷恢复缺时策略、实际时间接缝及注册范围待实施前确定；启发式规则不证明存活/角色，不能以单次headless不跳名宣布完整隔离。
- 下一步：用户另行授权实现后，先明确上述参数，再落实既有listener接线与规则/完整序列分层验证；不自动扩大到新绑定服务或全部命名改造。

### 2026-09-08 评审后前置身份并撤出人工名工程（designing）

- 本轮目标：按用户明确“方案”的授权，修订命名方案，不实现产品代码。
- 完成内容：G0补实际归属证据、WP0先处理主pane绑定和内部调用；区分原始观察、已确认绑定与角色可见性。保留有效异步守卫和合法worker展示；原WP2公共人工名存储/RPC/迁移撤出，Provider四态与提示词质量规则保留，旧人工数据/旧端生产路径显式兼容。按方案写作与task-leader流程同步需求和D-003，正式Test Case只标记needs-update，不推进测试阶段。
- 代码或文档变更：命名方案、REQ-025/026/028及用户动线、旧技术说明提示、两份测试规格状态/影响说明、本Journal；通过仓库生成命令刷新需求索引，未手改索引。产品源码、配置、运行数据和Provider文件未改。
- 验证证据：6份相关文档链接/围栏及关键合同检查通过，29个REQ与24个原命名TC编号保留且唯一，`git diff --check`通过；生成索引后`pnpm check:fork-docs`通过。通用`validate_task.py`仍报TC-201/202未定义：已核对两条均在当前及HEAD的既有表格中，校验器只按H2～H6标题收集定义，不识别表格，属规格格式与工具识别不匹配；未记成该校验通过。未执行产品单测、typecheck、构建或App操作。
- 未解决问题：G0的各Provider/入口证据与具体wire补充仍待实施前核验；正式用例需按新矩阵同步，旧人工来源缺席的跨端兼容及旧字段完全退场未解决，不宣称全局命名已经修复。
- 下一步：后续进入实施前先完成G0和feature范围登记，再做WP0/WP1与消费面接线；进入测试阶段前同步正式用例。此次方案维持reviewing，文档交付不等于产品done。

### 2026-09-08 补齐有效摘要优先的准入规则（designing）

- 本轮目标：按用户确认补充提示词派生名与实时标题的顺序和实现边界，继续修订方案，不实施产品代码。
- 完成内容：有效摘要排普通实时标题前；纯确认/继续/注入输入跳过；短有效任务不误删；同session保持首次有效任务摘要。可靠Provider正式名经终端传输仍归第一层，普通OSC不能按“像名字”升级。复用现有派生、注入、短回复和实时过滤，不增LLM、DB或RPC。
- 代码或文档变更：当前方案、REQ-025、TC-245及TC-251～254、本Journal；产品源码、运行数据未改。
- 验证证据：回读现有deriveGeneratedTabTitle、实时标题过滤及Activity短回复规则；4份文档31个相对链接检查通过，围栏平衡，TC-231～254共24例连续且无重复，`git diff --check`通过；未执行功能测试或App操作。
- 未解决问题：这些质量门槛尚未实现；确定性规则不等于完整语言语义理解，需按短有效任务和明确命名反例验收。
- 下一步：在WP1实现并验证共享候选准入，其余命名归属和跨端工作包保持不变。

### 2026-09-08 按用户确认修订Provider优先方案（designing）

- 本轮目标：修改方案而非产品代码；同时考虑统一规则、Issues职责和实现成本。
- 完成内容：Provider第一，人工备用名第二，保留稳定prompt/可信实时等回退；左侧/Tab/仪表盘/通知等同一结果。命名迁出Issues，复用AI Vault及profile Store，不新增标题DB；全Conversation存储合并另列。新稿替代上一版并同步REQ-025/026和TC-231～250，旧名称数据先复制核验再切读停写。
- 代码或文档变更：新方案、命名验收；旧方案替代提示；需求、现状关联链接、旧技术说明/测试规格提示和本Journal。产品源码和运行数据未改。
- 验证证据：源码基线仍为`cabf7f675e36af68ba95e7b095b695f38bee38f2`；复核现有Store domain/profile字段、AI Vault缓存及Issues写入接口；6份核心文档45个相对链接全部存在、围栏平衡，TC-231～250共20例连续且无重复；现状文档结构校验和`git diff --check`通过。不执行产品测试或App操作。
- 未解决问题：各host装配、WSL/account-home精确scope以及异常主/辅助identity仍需对应工作包核验；未升级端不保证新优先级，旧存储兼容清理另设放行条件。
- 下一步：按WP1～WP4分批实施和验收；名称迁移纳入本次，全会话模型重构不混入；没有实际执行证据前维持proposed/designing。

### 2026-09-08 会话命名现状与统一方案（designing）

- 本轮目标：回答名字有几个来源、谁优先、用在哪里、预期如何修改；只调研与方案，不实施。
- 完成内容：按当前HEAD核实七类语义来源与缓存副本，覆盖Tab/Workspace/Issues/History及Dashboard、Activity、选择器、mobile/headless/structured等旁路；分开正式会话名与容器/任务名，制定来源保留、共享订阅、身份核验和兼容工作包。撤回旧技术说明两节缺乏证据的因果/统计定性，保留历史原文供审计。
- 代码或文档变更：新增现状调研、统一方案与忽略目录中的过程件，更新旧技术说明提示和本Journal；无产品源码变更。
- 验证证据：基线`cabf7f675e36af68ba95e7b095b695f38bee38f2`，开工工作树干净；主干源码回读及有界子代理消费者核实。`validate_research_doc.py`通过（2张Mermaid、59个源码索引）；两份新文档13个相对链接均存在，代码围栏平衡；`git diff --check`通过。本轮未执行产品测试/构建/CDP，不证明App行为已修复。
- 未解决问题：实际异常identity归属需host/launch/事件实证；通用主/辅助身份判别、同host的WSL/account-home歧义和跨端逐类型接线仍需对应工作包细化。旧端无provenance，不能承诺严格原生名一致。
- 下一步：按用户选定的目标范围实施工作包；实施前登记feature-owned路径与seams，之后逐项完成代码与真机验收，不把本文proposed状态转成已实现。

## 2026-10-21 上游 orcad 迁移（done）

- 本轮目标：按用户确认迁移 fork 能力，并通过官方同步入口合入上游 `2eae220b2ef`。
- 完成内容：保留 provider 身份折叠、主机会话归属、焦点标题刷新和恢复令牌；WSL 的 Claude 替换判断采用主机进程状态。
- 代码或文档变更：注册表的接缝、依赖与测试随上游结构迁移；未删除或禁用已注册功能。详见集成分支的 `2026-10-21-orcad上游同步.md` 方案。
- 验证证据：`.docs/upstream-sync-ui-validation/2026-10-21/evidence/`；四目标类型检查、最终 Web 类型复验、三项本地化、功能注册及全部注册功能回归通过；隐藏 Electron + 真实 SSH 隔离 orcad 验收通过。完整记录见 sync-upstream-gates.log、attachment-grant-matrix.log 与 remaining-feature-checks.log。
- 未解决问题：本轮实现无未解决问题；提交后需从干净 integration 复核架构门禁并观察远端构建。不在本次安装用户应用或升级已有远程服务。
- 下一步：推送通过门禁的 integration，跟踪远端检查；保留当前应用及会话。

## 2026-10-22 完整单测补齐（testing）

- 本轮目标：修复五个完整单测分片收齐后的真实失败，不删测试、不增加基线条目。
- 完成内容：被拒绝的 Claude hook 复用上游 owner challenge，旧 owner 死亡不代表整个 pane 退出；明确 exit 不再保护已结束身份。主机显式人工名投影为 manual evidence，仍低于已确认 Provider 名；缺失 Provider 身份不读缓存名字。缓存夹具核对证据刷新而非错误要求同一对象。
- 代码或文档变更：功能实现、接缝、合同和回归登记。
- 验证证据：原始五分片日志及本地复验归档在 .docs/ci-baseline-repair/2026-10-22/evidence/；最终同树验证待完成。
- 未解决问题：最终 CI 尚未通过；未部署或重启生产应用、远程服务或终端。
- 下一步：同树完整检查、隐藏应用与 SSH 验证、最终 CI 后合入。

## 2026-10-23 随 Issues 下线调整测试位置（done）

- 本轮目标：Issues 看板整体下线后，会话命名的测试和登记不再依赖 Issues 目录。
- 完成内容：顶部名称投影、Provider 名称存储链、Dashboard 名称归属三个测试从 `src/renderer/src/issues/` 移到 `src/renderer/src/session-names/`；`issues-session-name-file-chain` 文件链测试改名为 `session-name-file-chain`；checks 去掉两个只测 Issues 会话展示的用例；注释与测试数据不再提 Issues。名称逻辑本身不变。
- 代码或文档变更：上述测试文件、`config/fork-features.jsonc` 与 `config/architecture-policies.jsonc` 的会话命名条目、顶部名称投影测试用例文档；需求文档去掉 Issues 消费方与失效链接，注明「已有 Orca 会话人工名」一档在 Issues 移除后暂无来源。
- 验证证据：pnpm tc、全部 16 个功能的 38 条 checks、check:fork-features、check:fork-docs、本地化与 RPC 目录校验通过；隐藏 Electron 本机与 SSH（127.0.0.1:2222 上的 orcad）真机验收 5/5 通过，证据在 `.docs/issues-board-removal-ui-validation/2026-10-23/`。
- 未解决问题：无。
- 下一步：随 Issues 下线 PR 合入 fork/integration。

## 2026-11-25 修复配对端智能体列表标题未走统一会话命名（testing）

- 本轮目标：修复手机端「智能体」页行标题与桌面 Tab 标题不一致的问题（例如追问句「你觉得呢」覆盖手动改名、Provider 原生名或原生聊天保存名），覆盖桌面发布链路与无头 `orca serve` / SSH `orcad` 的 `worktree.ps` 链路。
- 完成内容：
  1. 抽离 `useNamedAgentPaneThreads` hook，`useAgentPaneThreads` 与 `AgentListVerdictPublisher` 共用同一套公共会话命名应用层，使发布到配对端（手机智能体页、Web 等）的 `verdict.title` 与 `readPublishedAgentPaneThreads()` 覆盖单 pane 手动改名、Provider 原生名、首个有效提示词回退、原生聊天保存名、分屏隔离及 SSH 执行主机作用域。
  2. 真机联调发现第二处漏口：无头 `orca serve` / 托管 SSH `orcad` 主机没有桌面渲染器同步 `aiVaultTitle`，其 `worktree.ps`（直连或经桌面 `mobileRelay.hosts.worktrees` 转发）返回的 `conversationName` 为空导致手机端退回显示 `prompt`（「你觉得呢」）。新增 `resolveWorktreeAgentRowProviderNames` 与 `mergeWorktreeAgentRowProviderTitle`，在 `getWorktreePs` 中按主机本地归属（仅 `connectionId === null`）有界解析 AI Vault Provider 原生名并合并入 `agentRowNamer()`，同时保持 D-010 手动改名优先与分屏隔离。
- 代码或文档变更：新增 `src/renderer/src/session-names/use-named-agent-pane-threads.ts`、`src/renderer/src/session-names/agent-list-verdict-session-names.test.tsx`、`src/main/session-names/worktree-agent-row-provider-names.ts`、`src/main/session-names/worktree-agent-row-provider-names.test.ts`；更新 `src/renderer/src/components/activity/threads/use-agent-pane-threads.ts`、`src/renderer/src/components/activity/paired-clients/agent-list-verdict-publisher.ts`、`src/main/runtime/workspaces/process-listing/workspace-process-listing.ts`、`src/main/runtime/orchestration/mailbox/senders/runtime-orchestration-sender-names.ts`；在 `config/fork-features.jsonc` 和 `config/architecture-policies.jsonc` 登记接缝、依赖、白名单与回归测试；更新本 Journal 并重生成 `docs/issue/README.md`。
- 验证证据：
  - 单元与门禁：`pnpm tc`、`pnpm check:fork-features`、`pnpm check:architecture-policies`、`pnpm check:fork-docs`、三项本地化校验、`pnpm check:changed --base=origin/fork/integration` 全量 39/39 通过；`agent-list-verdict-session-names.test.tsx` 7/7、`worktree-agent-row-provider-names.test.ts` 3/3、`runtime-orchestration-sender-names.test.ts` 7/7、Activity/session-names 前 10 组 checks 通过；第 11 组中未触碰的既有用例 `src/main/agent-hooks/server/testing/presence/server-agent-presence.test.ts` 失败（`expected 'unverifiable' to be 'exited'`）。
  - 真实应用验收（隐藏 Electron `ORCA_BACKGROUND_LAUNCH=1` + `xvfb-run` + 隔离 `HOME`/`userData` + 真实配对手机客户端）：2/2 通过，证据归档于 `.docs/agent-list-session-names-ui-validation/2026-11-25/`（本地桌面 Tab + `worktree.ps` 验证 Provider 名「日本区域页面问题」及手动改名「手动改名会话」均不落入追问句「你觉得呢」；远端独立 `orca serve` + 桌面镜像 + 手机 `mobileRelay.hosts.worktrees` 验证远端主机 Provider 名「远端原生会话名」端到端一致）。
- 未解决问题：托管 SSH `orcad` 模板构建因拉取 `quay.io/pypa/manylinux_2_28_x86_64` 超时未起 Docker SSH 容器（同路径已由无头 `orca serve` 真机与 SSH 作用域单测覆盖）；既有用例 `server-agent-presence.test.ts` 失败需另行排查。
- 下一步：创建关联 `Fartown/orca#158` 的 PR 合入 `fork/integration`。

## 2026-11-26 全链路排查并统一桌面、无头主机、编排、通知、SSH 与移动端会话命名（testing）

- 本轮目标：针对 `Fartown/orca#158` 在 PR #159 后仍暴露的跨端不一致问题，对 Desktop、Main/Headless（`orca serve` / `orcad`）、Orchestration、Notifications、SSH/远端运行时主机及 Mobile（`mobile/`）全部会话标题生产与消费面做一次性端到端收口，确保严格遵循 D-010 / REQ-025 统一优先级链（单 pane 手动改名 / 会话人工名 → Provider 原生名 → 首个合格提示词派生名 → 可信实时终端标题 → 有归属容器标签 → 身份兜底）及分屏隔离。
- 完成内容：
  1. **共享提示词准入与扫描标题链（`src/shared/`）**：新增 `extractSessionNamePromptSource` 在 512 字符截断前提取 Orca 派发前言的 `=== TASK ===` 正文；在 `isEligibleSessionNamePrompt` 中拦截单封编排邮件横幅（`──── / From: ...`）、批量邮件包装（`--- Orchestration Messages (N) ---`）、历史污染字符串（`From TERM/RUN/DISPATCH/ORCA ...`）及续跑样板提示词，避免误伤 Native Chat 邮件卡片与 Hook 状态迁移；对齐 `generatedTabTitleForStatus` 与渲染器规则（`quickCommandLabel` 不阻断首个有效派生标题，不合格旧值可被替换）；抽出跨桌面与移动端共享的 `resolveScannedSessionDisplayName`（含子智能体身份隔离）。
  2. **主进程与无头主机全入口统一（`src/main/`）**：修复 `sender-pane-title.ts` 单窗格 `trackedTitle` 误填 `paneTitle` 导致 `customTitle` / `generatedTitle` 容器归属清零的问题，同时保持分屏窗格隔离；`orchestration-sender-name.ts` 保留完整 `aiVaultTitle` 四态证据；`worktree-agent-row-provider-names.ts` 增加有界 `hostProviderTitleCache`（瞬时读取失败保留已确认原生名）并供 `RuntimeOrchestrationSenderNames`（`sender()` / `snapshotOf()` / `captureCrewInputs()` / 无镜像 `tabId` 归属行 / `identityFallbackTitle`）复用；新增 `headless-mobile-tab-session-title.ts` 为无头 `session.tabs.*`（仅 `clientKind === 'mobile'`，含分屏叶节点，不置 `resolvesSessionTitle` 以免阻断配对桌面自同步）及无窗口终端/原生聊天手机推送通知注入统一会话名；修复 `mobile-session-terminal-projection.ts` 分屏叶节点误继承父 `tab.customTitle`；修复 `ai-vault-session-title-routing.ts` 在 `ssh:...` 或失败运行时作用域下返回显式 `providerName: { kind: 'unavailable' }` 证据。
  3. **桌面渲染器漏口补齐（`src/renderer/`）**：新增 `terminal-manual-session-names.ts` 将单窗格手动改名持久化存储（`orca.aiVault.terminalSessionNames.v1`）桥接入 `canonical-session-titles.ts`（过滤打开态分屏标签），使关标签后的手动改名在 Activity、通知、History 与搜索中继续生效；修复 `use-activity-session-names.ts` 在 `connectionId === null` 且 `tab.ptyId === null` 时漏判 `runtime:<env>` 执行主机及未挂载布局（`layout === undefined`）/ 已完成轮次 / 休眠会话丢失单窗格手动名的问题；新增 `renderer-surface-session-names.ts` 补齐 Dashboard 快照卡非焦点分屏窗格异步命名（同步接入 `dashboard-snapshot-reuse`、`useLiveDashboardSnapshot`、`useDashboardPopoutBridge` 失效与订阅）、原生聊天桌面通知 `sessionTitle` 及侧栏槽位跳转菜单会话名。
  4. **移动端收口（`mobile/`）**：新增 `mobile/src/session-names/mobile-session-names.ts`，使 `agentDisplayLabel` / `agentDisplayForkedLead` 在 `row.activity.listed === true` 时优先使用桌面发布的统一 `activity.title` 再回退主机 `conversationName`，并让移动端 History 列表接入共享 `resolveScannedSessionDisplayName`。
- 代码或文档变更：新增 `src/shared/session-names/session-name-prompt-source.ts`、`src/shared/session-names/scanned-session-display-name.ts`、`src/main/session-names/headless-mobile-tab-session-title.ts`、`src/renderer/src/session-names/terminal-manual-session-names.ts`、`src/renderer/src/session-names/renderer-surface-session-names.ts`、`mobile/src/session-names/mobile-session-names.ts` 及四端回归测试（`session-name-prompt-and-scanned.test.ts`、`host-session-name-unification.test.ts`、`renderer-session-name-unification.test.tsx`、`mobile-session-names.test.ts`）；更新对应主进程、渲染器、移动端消费接缝及 `config/fork-features.jsonc`、`config/architecture-policies.jsonc`；更新本 Journal 并通过 `pnpm generate:issue-index` 刷新 `docs/issue/README.md`。
- 验证证据：
  - 类型、单测与门禁：`pnpm tc`、`pnpm --dir mobile run check:tests-typecheck`、`pnpm check:architecture-policies`、`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:code-quality:changed origin/fork/integration`（39 个改动文件 0 新增告警）、全部静态 ratchets、桌面与移动端四项本地化门禁全部通过；新增四组单测（14 条用例）及 `session-names` 前 10 组与第 12 组移动端 checks 全部通过（第 11 组中未改动的上游 `server-agent-presence.test.ts` 因本机实验性 `node:sqlite` 重开连接行为差异维持原状，与 `MobileNotificationDismissalStore` 同因）。
  - 真实应用与 SSH 验收（隐藏 Electron `ORCA_BACKGROUND_LAUNCH=1` + `xvfb-run -a`）：3/3 通过（37.0s），证据与合并脚本归档于 `.docs/session-names-full-unification-ui-validation/2026-11-26/`，覆盖：① 本机桌面 + 配对手机 + 编排邮件污染拦截 + 关标签后手动改名持久化；② 无头 `orca serve` 直连配对手机 `worktree.ps` 与 `session.tabs.list`；③ 本机隔离 `127.0.0.1:2222` `sshd` 真实 SSH 隧道（`linkSshAccess`）+ 远端运行时主机 + 桌面镜像 + 手机 `mobileRelay.hosts.worktrees` + `ssh:<targetId>` `unavailable` 证据校验（`~/.orca-remote` 零改动）。
- 未解决问题：本机 Node 实验性 `node:sqlite` 下两个未触碰的上游重启缓存单测需在 CI Node 运行时确认通过。
- 下一步：运行 `pnpm check:changed` 后提交 PR 合入 `fork/integration`（`Fixes #158`），并核对 CI 与集成构建。

## 2026-11-26 工作区侧栏在状态重建后的会话名（testing）

- 本轮目标：修复 #163。针对 REQ-025 的同一桌面工作区卡片和顶部 Tab，核对同一窗格在状态重建前后的可见标题。本地和 SSH 镜像各验证一次。
- 完成内容：状态可在短暂移除后重建。重建行缺少 Provider ID 时，侧栏曾丢弃 Tab 的原生名，改用旧追问。现在优先采用行的明确身份，缺失时复用该窗格在相同执行主机与连接下已确认的会话。主机已发布该会话的标题时，镜像使用该结果。
- 代码或文档变更：桌面工作区行和 Dashboard 共用的 `use-agent-row-conversation-name.ts`、同层回归用例和 REQ-025 测试规格。
- 验证证据：基线 `5f72d6e481` 的隐藏 Electron 在本地及 SSH 配对桌面复现两个不同的标题。通过状态层的移除、重新上报入口，仅提供状态和追问。两个窗格的已确认会话均保留。本机桌面及 SSH 镜像的修前、修后 DOM 文本、窗格身份与截图见 `.docs/sidebar-pane-title-ui-validation/2026-11-26/`。
- 未解决问题：截图当刻的 Mac 内存状态和客户端版本不可回溯。真实会话在 dbox 的 Provider 文件和持久化 Tab 均保留了正确的原生名。
- 下一步：跟踪关联 PR 与集成版本发布。

### 2026-11-26 分屏及配对客户端回归（testing）

- 本轮目标：排查同一状态转换在其他标题入口的结果。
- 完成内容：在 #164 首版重放非焦点 Codex 分屏，发现看板返回空名，跳转菜单和实时 Activity 都返回 Codex。桌面给配对手机发布的活动标题也经过 Activity 的解析器。
- 代码或文档变更：四个实时入口现在按窗格和执行主机取已确认身份。分屏只使用该会话的标题或已缓存名称。会话边界、历史事件及父窗格中的子任务各自保留原归属。主机确认的标题可直接显示。
- 验证证据：回归用例经生产 store 的状态写入、身份记录、移除与重建入口运行。真实应用同帧比较本机与 SSH 镜像顶部、侧栏和看板。验证脚本与 JSON 在同一证据目录。
- 未解决问题：原用户 Mac 客户端的版本与复现时内存仍未知。
- 下一步：跟踪 PR #164 的独立 CI 结果。

## 2026-11-26 恢复状态的标签导航与主机改名通知（testing）

- 本轮目标：排查 #163 在工作区搜索、最近标签、关闭固定标签和完成通知中的名称来源。
- 完成内容：终端有原生名而分组仍是旧标签时，三个导航入口现在和顶部分组标签采用相同的会话名字段。终端明确清空的会话名优先于分组里遗留的旧值。镜像发送通知时优先采用执行主机对该会话发布的名字。
- 代码或文档变更：新增 terminal-group-label.ts，四个标签入口复用它。在 notification-session-name.ts 中按事件身份匹配主机标题。已登记入口和依赖。
- 验证证据：7fbb6ab533 的三个导航入口均返回 Previous task，配对通知交付 Before rename。新增用例从导航模型与通知派发请求读取实际结果。隔离 Electron 从工作区搜索打开同一终端；原始状态、结果与截图归档在 .docs/terminal-navigation-ui-validation/2026-11-26/。
- 未解决问题：缺少 Provider 身份且没有可核对的绑定时，不能把持久化的旧名归给新进程。
- 下一步：核对 PR 上的 CI 与集成发布状态。

## 2026-11-26 从主机到客户端复核 #163（testing）

- 本轮目标：按 REQ-025/026/028 复核命名顺序、会话归属、离线缓存和旧协议的行为。
- 完成内容：修正镜像在换会话、主机清空及仅原生名变化时采用旧名称的问题。首次配对可显示执行主机为唯一窗格发布的名称，恢复待确认的行可使用经过归属核对的休眠记录。只有前台分屏可以写入标签的任务摘要。配对运行时断联期间保留已有证据，恢复连接时重新读取所订阅的会话。
- 代码或文档变更：镜像标题投影、快照比较、名称请求缓存，以及桌面与执行主机的提示词写入。方案和用例新增了换会话和消息顺序的条件。对主机已经接管标题的镜像，修正旧布局无会话 ID、结束边界先于新 ID 到达，以及客户端追问盖过主机备用名的情况。
- 验证证据：修前回归分别读出旧摘要、旧会话名、后台任务和离线读取结果。隔离 Linux 桌面通过真实 Hook 先提交后台任务再提交前台任务，标签和保存的摘要均为前台任务。SSH 镜像断开重连、无头服务与终端守护进程同时重启的证据见 `.docs/session-name-review-ui-validation/2026-11-26/`。
- 未解决问题：本轮没有原 Mac、Android/iOS 真机或 Windows/WSL 的安装态证据。用户已选定的 D-009 和 Claude 活跃窗口保护依旧适用。
- 下一步：由 PR #164 的 CI 核对当前提交。

## 2026-11-26 真实 Claude CLI 改名（testing）

- 本轮目标：从 Claude 自己的改名入口核对 PR #164 的标题刷新。
- 完成内容：终端窗格发出有意义的标题变动时，让对应执行主机、Provider 和会话 ID 的旧读数失效，再由既有调度读取原生名。
- 代码或文档变更：调整 ai-vault-tab-title-sync 的窗格标题变更订阅，补上命中旧缓存时的改名回归。
- 验证证据：隔离 Electron 启动本机 Claude Code 2.1.332；一轮对话的模型答复由本机 HTTP 测试服务提供，身份、Hook、会话文件与 `/rename` 由真实 CLI 生成。修前执行 `/rename` 后约 310 秒仍显示旧名，约 321 秒首次采到新名。候选同一次采样中约 1 秒读到新的 Tab、侧栏和原生名，两个阶段的 ID 一致。采样见 `.docs/session-name-review-ui-validation/2026-11-26/evidence/`。
- 未解决问题：真实 CLI 运行在 Linux，无原用户设备的安装态数据。
- 下一步：核对最终提交的 PR 检查。

## 2026-11-26 分组恢复和后台分屏改名复核（testing）

- 本轮目标：检查保存的标签组、当前会话与执行主机给出不同名称时，各入口的实际结果。
- 完成内容：终端已有会话身份或主机已裁定名称时，标签栏、搜索、最近标签和关闭确认统一使用终端字段。旧布局仍可在缺少这些证据时恢复分组数据。原生标题变化按具体分屏查找会话，后台有订阅或已有展示缓存时刷新它自己的记录。已连接的 Agent 终端没有会话名称时，采用其当前实时标题。切到空 shell 时同步替换前一窗格留下的原始终端标题及分组标签。
- 代码或文档变更：调整 terminal-group-label、标签组投影、标题变动订阅和名称缓存，增加两个归属反例及后台分屏改名回归。
- 验证证据：修前观察到旧组手工名覆盖 B、主机清空后旧名复现、后台缓存保持旧名。隔离 Electron 还复现了旧分组丢失会话 ID 后最近标签继续显示旧手工名。本机与 SSH 的导航界面已读回当前名称。真实 Claude CLI 在后台分屏执行 /rename 后，侧栏显示新名，前台窗格及标签归属保留。脚本和截图位于 `.docs/session-name-review-ui-validation/2026-11-26-group-review/`。
- 未解决问题：配对无头主机从镜像快照转到实时 PTY 事件时的身份归属另有在审改动，仍需在真实配对服务上核对。原 Mac 客户端缺少安装态证据。
- 下一步：核对候选提交门禁、隔离应用与独立 CI 结果。

## 2026-11-26 配对无头主机的会话归属与乱序摘要（testing）

- 本轮目标：解决 #163 中配对客户端的 Tab、侧栏与看板显示不同会话名的问题。
- 完成内容：统一镜像快照与实时 PTY 事件的连接标识。更换 PTY 时撤销旧窗格绑定；新会话 ID 先到时，旧任务摘要仍需证明属于该会话，才可显示。跟随身份确认的当前任务、已有同会话摘要和权威主机名称均可保留。
- 代码或文档变更：会话归属判定、镜像终端与窗格状态更新、任务摘要来源比较，以及重复快照和主机重启时的回归用例。
- 验证证据：先输入 A 的旧摘要，再依次输入 B 的新 ID、B 的有效摘要和重放的旧数据，同时核对原始标题与摘要字段。只有镜像摘要、没有原生名称时，切换到 B 或空 shell 的两个回归用例均在修前读到了 A 的摘要；现在依据摘要的会话归属清除终端和标签组里的旧值。配对无头服务验证经过 terminal.send 和真实终端输出。实机脚本及证据归档在 `.docs/paired-runtime-session-name-ui-validation/2026-11-26/`。
- 未解决问题：原用户 Mac 客户端缺少安装态复测数据。
- 下一步：由本候选的本地门禁、真实应用和 PR 独立 CI 验证后合入。

## 2026-12-06 上游投影测试改用对话标题夹具（done）

- 本轮目标：修复 Fartown/orca#190，`fork/integration` 全量单测里上游 `old-client-session-tabs-projection.test.ts` 一直失败。
- 完成内容：这条测试随 12-05 上游同步进来，夹具里 Claude 终端的实时标题是通用名 `Claude Code`，上游原样显示；fork 按 D-010 不把智能体通用标题当会话名，没有会话 ID 时回落到标签默认名 `Terminal 2`，与桌面标签一致。夹具改用对话标题 `Fix the login redirect`，上游与 fork 都原样显示，测试仍覆盖终端标题进入投影行。
- 代码或文档变更：该上游测试的夹具标题；`config/fork-features.jsonc` 会话命名接缝加一条（mustContain 新标题）；`config/architecture-policies.jsonc` 两处白名单加入该测试文件。
- 验证证据：本地 `pnpm test src/shared/workspace-layout/old-client/old-client-session-tabs-projection.test.ts` 13 项通过（改前同一用例失败，期望 `Claude Code`、实际 `Terminal 2`）。
- 未解决问题：同步脚本只跑功能登记的检查，不跑全量单测，这类上游新测试与 fork 规则的冲突要等 PR CI 才暴露。
- 下一步：PR CI 全量单测通过后合入。

## 2026-12-10 缺少会话名时的标题递归（testing）

- 本轮目标：修复 #233。另一个标签暂时失去绑定时，生成任务摘要仍应在一次同步更新内收敛。
- 完成内容：提示词标题写入复用同步订阅的写入保护。没有新旧会话名且摘要属于当前智能体和会话时，跳过清空操作。切换会话、窗格或主机仍走原有清理路径。
- 代码或文档变更：调整 `session-name-tab-title-projection.ts`，在 `session-name-generated-setting.test.ts` 覆盖未决绑定、独立刷新和会话切换，补充 REQ-025 / REQ-026 验收场景。
- 验证证据：两个父提交在相同输入下均收敛，合并提交 `f63ca8b4d27` 达到 250 次写入上限。新增用例修前栈溢出，修后与绑定切换用例共 17 项通过。隐藏 Electron 使用本机、SSH 传入的合成状态和模拟配对状态，各刷新 50 次，标题生成最大深度 1，重复改写 0 次。详见 `.docs/session-title-loop-ui-validation/2026-12-10/`。
- 未解决问题：现场首次失去绑定的具体标签和宿主延迟接管的原因尚未确定。
- 下一步：随集成包复核真实配对主机接管名称前后的长任务记录。
