# Live：一个项目的统一工作区

> 本文说明已有 Live 工作区的数据、操作和宿主接续接口。产品目标、联系人／项目群、Agent 市场、商业化和验收要求统一维护在[产品 PRD](agent-desktop-b-prd.md)；这里不另设产品路线图，也不把 PRD 中的待实现能力写成现有功能。

Live 集中展示已登记项目的八阶段、工作项、系统模块大纲、逐模块详细设计、审阅结果、修改意见和回执。AI 客户端继续承担实际执行，Kim Service 提供可发现的专业方法与本地处理工具。持续工作的可视化入口统一放在 Live。

## 从哪里看、在哪里操作

| 入口 | 内容与操作 | 数据来源 |
| --- | --- | --- |
| 工作 | 当前下一步、任务列表、状态筛选、任务详情 | 当前运行的既有状态投影与工作区索引 |
| 八阶段 | Critical、Fetch、Thinking、Execution、Review、Meta-review、Verification、Evolution；逐项查看已有记录 | 当前运行保存的阶段状态 |
| PRD → 系统总览 | 第一轮系统大纲、模块边界、当前版本；采纳、要求修改、退回 | 宿主登记的真实文件及版本绑定的 Decision |
| PRD → 模块详情 | 第二轮详细设计、依赖、规则、状态和原始内容；针对模块提交反馈 | 同一设计基线下的模块文件 |
| 记录 | 审阅、反馈、宿主接单与回传的状态 | 持久工作单及运行回放 |
| 运行图 / 项目资料 | 既有任务依赖、证据面板和项目事实 | 既有 Live 读取接口 |

### PRD 知识图谱（2026-11-16）

**一级**是同一份 `softwareDesign.architecture` 的系统边界，**二级**是它的 `modules`；Live 的 PRD 页现在将二者画成可点击的节点。灰色虚线表示“系统包含模块”，依赖箭头从**前置模块指向依赖它的模块**。左侧是一级→二级目录和模块搜索，关系图旁保留当前选中材料、原文、审阅与修改意见；内容区变窄时图谱与正文上下重排。点模块可看上游、下游关系并选择依赖层级，默认先画 40 个节点，更多节点需主动展开；未加载模块、隐藏节点及无法确认的依赖明确提示，不用不完整图谱冒充全量事实。

Live 保持近黑背景与低对比度灰色辅助信息；PRD 节点采用克制的香槟金细框，只有真实运行中的节点才加强金色高亮，对应依赖线也只有在目标确实运行时才流动。其它依赖与历史记录保持静态。装饰性光效不构成“正在执行”的证据，并在系统开启“减少动态效果”后停止。少量 PRD 节点不再撑出固定高度的空白区，手机屏幕优先保证节点文字可读，必要时在关系图内横向滚动。

这张图是**可追溯的 PRD 阅读视图**，没有另建数据源或审批系统。节点引用原设计 ID、状态和依赖；原文件保持权威地位。多页材料必须完整加载且哈希/版本一致后才可提交采纳或修改意见；阅读失败保留已读正文，但不会解锁审阅。

既有 **Graphify** 面向代码路径、符号和静态依赖，继续独立存在；PRD 关系不能被代码调用图取代。后续可借模块 `implementationNotes`、`taskIds`、`interfaceRefs` 的稳定引用去定位对应代码证据，但本次没有虚构已经跑通的代码→PRD 自动映射。

外观与目录交互借鉴 [cn-math-taxonomy](https://github.com/xiaoyang111222/cn-math-taxonomy) 的“目录、关系图、详情”阅读方式。该参考项目采用 CC BY-NC 许可；MetaKim 仅独立实现通用交互原则，没有复制其代码、素材或图谱数据。研究→制作→检查的证据与交接改进记录于 Kim Service 对应专业 Agent 的方法说明。

界面先显示索引和当前需要处理的内容。左侧模块导航、主内容和详情抽屉分别承担定位、阅读和核对；小屏幕使用折叠导航。空记录、等待、加载失败、旧版本和宿主尚未接单都有明确状态。刷新保留当前页面中的反馈输入；提交后的操作可以按原请求编号回查。

正文来自项目文件，不会由浏览器编造。未登记的产物不会凭空出现；只有当前运行拥有的文件、任务和可用投影能显示。历史运行保留只读查阅。界面上的验收样例会单独标记，样例不证明模型或原生宿主已执行。

## 大纲如何接到每个模块

```mermaid
flowchart TD
  O["登记系统大纲与文件版本"] --> H{"审阅大纲"}
  H -->|"采纳"| M["宿主领取依赖已就绪的模块"]
  H -->|"修改或退回"| F["保存意见并修订"]
  F --> O
  M --> D["登记模块详情与文件证据"]
  D --> R{"审阅模块"}
  R -->|"采纳"| E["本模块执行、审阅与核验"]
  R -->|"需要修改"| C["仅修订受影响内容"]
  C --> D
  E -->|"全部必需模块及集成检查通过"| G["整体验收"]
```

大纲和模块审阅复用现有 Decision 领域模型。审阅绑定运行、产物、文件 SHA-256、设计边界和修订号。修改内容或模块依赖时，受影响的旧采纳失效；仍然有效的独立模块继续保留。模块的审阅依据同时绑定依赖模块的结构和真实文件 SHA-256，因此只修改依赖的 Markdown 文件也会使传递下游重新审阅。分页只限制展示范围；全局就绪状态仍校验全部登记文件，页外变化不会继续显示“可继续”。大纲文件漂移时模块显示材料已变化；这些只读提示不会删除原审阅。轮询使用可信路径、设备/inode、大小及纳秒修改/变更时间校验展示缓存，稳定文件不会每次重新读完整正文；采纳、领取与回执仍做实时哈希校验。并发修改用状态修订号比较交换，重复提交同一请求返回原回执，同一请求编号携带不同内容会被拒绝。

`readyActions` 和 `blockedActions` 从同一设计、依赖和有效审阅记录推导；`nextAction` 保留兼容并推荐当前一项工作。系统大纲采纳后，互不依赖的模块可以分别准备，不因排在前面的模块等待判断就一起停下。已有任务分解且设计采纳有效的模块可领取 `continue_module`，其工作单带当前模块范围、架构和模块依据、任务成员以及实际审阅记录。一个任务属于多个模块时，必须满足所有相关设计约束，但任务本身只执行一次。提交修改意见仍保存原文，并优先生成对应修订工作单。

设计采纳只说明材料获采纳，不能显示为实现已完成。模块阶段走同一个任务图和持久运行内核；实际依赖、共享资源、权限和最后整体验收继续约束执行。独立模块的当前工作不因另一模块的私有材料变化而失效；整套设计的最终关口仍校验全部必需材料。

这条接续由**当前宿主拉取工作单**完成。Live 不启动一个固定模型，也不因收到请求就宣称工作完成：

| 状态 | 含义 |
| --- | --- |
| `waiting_host` | 请求已保存，等待当前宿主接单 |
| `host_claimed` | 宿主已领取当前工作单 |
| `host_reported` | 宿主提交了可校验的文件证据，仍需审阅和后续验证 |
| `in_doubt` | 领取租约过期，实际执行结果尚不确定；先核对，避免重复执行 |
| `recorded` | 本地判断已记录 |

这些状态的 `completionVerified` 和 `nativeInvocationVerified` 保持为 `false`。它们证明本地工作单和文件交接，不代替原生宿主观察、业务验收或最终完成证据。当前宿主停止时，工作会保持等待；这里没有新增后台模型守护进程。

## 宿主怎样接入

正常 Thinking 检查点保留整个设计的完成语义。模块领取走明确的模块范围关口，只消费当前架构、目标模块、真实依赖及共享任务所有者的有效审阅和材料；它不会把整个 Thinking 标成完成。未通过本模块设计关口的任务不能开始执行。Live 本地审阅不冒充客户端原生回答，领取与回传也不代替专业审阅、验证或用户最终接受。

宿主使用同一条 CLI 查看状态、登记文件、领取请求和提交回执。下列 `RUN_ID`、`CHAT_ID`、`REVISION`、`COMMAND_ID` 和 `CLAIM_TOKEN` 均取自当前运行或上一步返回值。`--project-root` 使用真实项目的绝对路径。`--profile` 必须使用本次登记设计时绑定的精确 profile；下面的 `default` 只是示例，不能替代项目实际使用的值。

正常宿主 handoff 返回已绑定的 `hostEntry`、兼容检查参数 `arguments` 和读取当前下一件工作的 `nextWorkArguments`；参数包含项目、profile、run 和已验证会话。将参数作为 argv 数组传给 Node，不求值拼接的命令文本。旧的 `nextAction` 只是快照，接单前和回传后都通过 `--next-work` 重新读取。错误 profile 会被拒绝；没有绑定 profile 或会话时不给可执行参数。不得尝试其他 profile，也不得回退到 `default` 或环境中的另一个档案。

```bash
node scripts/live-workspace-host.mjs \
  --project-root "/path/to/project" --profile default \
  --run-id RUN_ID --conversation-id CHAT_ID --inspect

node scripts/live-workspace-host.mjs \
  --project-root "/path/to/project" --profile default \
  --run-id RUN_ID --conversation-id CHAT_ID --next-work

node scripts/live-workspace-host.mjs \
  --project-root "/path/to/project" --profile default \
  --run-id RUN_ID --conversation-id CHAT_ID --list-requests

node scripts/live-workspace-host.mjs \
  --project-root "/path/to/project" --profile default \
  --run-id RUN_ID --conversation-id CHAT_ID \
  --publish-design --input "/path/to/project/.meta-kim/work/design-input.json" \
  --expected-revision REVISION

node scripts/live-workspace-host.mjs \
  --project-root "/path/to/project" --profile default \
  --run-id RUN_ID --conversation-id CHAT_ID \
  --claim-request --command-id COMMAND_ID --expected-revision REVISION

node scripts/live-workspace-host.mjs \
  --project-root "/path/to/project" --profile default \
  --run-id RUN_ID --conversation-id CHAT_ID \
  --complete-request --command-id COMMAND_ID --claim-token=CLAIM_TOKEN \
  --input "/path/to/project/.meta-kim/work/receipt.json" \
  --expected-revision REVISION
```

领取凭证按原值放进一个 `--claim-token=值` 参数，保留可能出现的前导 `-`；代码调用使用 `buildLiveWorkspaceCompletionArguments` 生成参数数组，不拼接成 shell 命令。

`--next-work` 不写状态、不领取租约、不启动模型。仅当返回 `ready` 且 `continuation.mayContinue=true`，宿主仍在运行、本次授权仍有效、用户没有暂停或取消时，才使用返回的 `claimArguments` 领取。参数带新鲜修订号；冲突后重新读，不盲目重试副作用。完成回执附带下一次读取结果；这不能把文件提交变成业务验收。`waiting_human`、`waiting_host`、`in_doubt`、`idle` 均不触发后台轮询；已领走但结果不确定的任务先核对原执行者，独立且就绪的任务仍可继续。

恢复模块阶段时会重新核对当前材料、Decision 和领取身份；旧阶段通过记录仍保留，但失效事实不能放行新的执行。领取租约用于判定是否需要对账，不代替宿主的实时授权；原宿主仍须在每次实际派工时检查授权，不能自动重领不确定工作。准确迟到回执仍走 `--complete-request`。审阅过期显示重新登记提示，不保留无法操作的待审入口。

分页概览会附带全设计的 `design.materialInvalidation` 只读投影。即使修订号没有变化，已加载页外的失效模块也会撤下“可继续”；无关模块和用户草稿保留。材料恢复后，点击现有刷新按钮重新读取已加载页，恢复结果以服务端当前事实为准。

父子 Agent 的派工、返回和恢复按[原生宿主交互约定](../canonical/skills/meta-theory/references/native-host-interaction.md)选择当前实际工具。子 Agent 无法继续派工时，将有边界的工作单交回原生父级；不要求用户额外安装 Codex，也不拿跨聊天发消息替代原生返回。

`--inspect` 的 `requests` 是最新优先的一页请求索引，包含 `recorded` 等历史状态。它不是“所有待办已读取”的证明，同时返回以下字段：

| 字段 | 含义 |
| --- | --- |
| `requestsTotal` | 当前运行保留的请求总数，包括已记录的操作 |
| `requestsTruncated` | 本页是否仍有未返回的后续记录；原始历史没有因此丢失 |
| `requestsNextCursor` | 下一页的游标；没有下一页时为 `null` |
| `boundedRequestRead` | 可原样执行的 `hostEntry` 与 `arguments`，带精确 profile；有下一页时包含其游标，否则提供列表首页参数 |

完整列表使用 `--list-requests [--cursor CURSOR | --command-id COMMAND_ID]`：不带参数读取首页，`--cursor` 读取后续页，`--command-id` 从完整保留历史中查询某条回执。游标和请求编号不能同时使用。列表端口先验证当前宿主会话，再复用与 Live HTTP 相同的有界分页；运行修订变化后，旧游标会被拒绝，应重新读取首页。读取多条反馈不会把它们标成已落实，执行与回执仍须逐条真实完成。

输入 JSON 留在项目的 `.meta-kim/work/` 内，材料引用使用项目内的相对路径。下面是探索阶段的最小结构；交付模式继续遵守现有软件设计合约：

```json
{
  "schemaVersion": 1,
  "design": {
    "mode": "exploration",
    "userJourneys": [],
    "interfaces": [],
    "sharedState": [],
    "taskSlices": [],
    "settledDecisionRefs": [],
    "softwareDesign": {
      "schemaVersion": 1,
      "architecture": {
        "id": "booking",
        "revision": 1,
        "summary": "顾客预约与店员管理",
        "decisionRefs": [],
        "technologyChoices": [],
        "constraints": [],
        "moduleIds": ["availability", "booking-create"]
      },
      "modules": [
        {"id": "availability", "title": "可约时段", "purpose": "查询剩余时段"},
        {"id": "booking-create", "title": "创建预约", "purpose": "提交预约且避免重复", "dependsOn": ["availability"]}
      ]
    }
  },
  "materialRefs": {"outline": "outputs/prd-outline.md", "modules": {}}
}
```

展开模块时，在同一个模块中补充 `implementationNotes`、`businessRules`、`states`，并在 `materialRefs.modules` 登记真实详细设计文件。文件回执包含 `outcome`、`summary` 和 `evidenceRefs`；每个证据引用包含项目相对 `ref` 与实际 `sha256`。身份不匹配、来源漂移、文件不存在或旧修订号都会拒绝写入。已登记工作区必须匹配项目根目录与 profile 的绑定；将状态文件复制到另一个项目不构成该项目的宿主授权。继续八阶段工作单在领取前校验全部已采纳模块的真实文件。

记录页可展开回执依据，显示首个产物路径和完整 SHA-256、其余证据数量，以及完整不可变 JSON 回执的路径与 SHA-256。展示证据摘要仍不表示执行结果已获业务验证。领取中断后保留原工作单、令牌和回执；超时先对账，原宿主的准确回执可以迟到重放，不能再次领取同一工作单重做。

## 大项目怎样避免上下文膨胀

系统基线、模块索引、单模块正文和执行记录分开保存。完整原文保留，索引保存引用与哈希。Live 默认每次显示 32 个模块、每页最多 16 KiB 正文；读取下一页要求对应的文件版本保持一致。变化后的旧副本仍可查阅，但不能用它审批新内容。

所有工作区限制集中在 [`config/live/workspace.json`](../config/live/workspace.json)，由应用层读取和校验。当前上限包括 512 个模块、32 MiB 单份材料、8 MiB 设计输入、8 MiB 工作区状态、256 KiB 概览响应，以及反馈和工作单的独立限额。限额不足会给出错误；不会截断原文后声称已经完整保存。更大的项目应按子系统划分设计包，保持各包边界与引用。

长期计划使用现有 planning-continuity 的有界摘要与按哈希分页。Kim Service 的 `evidence-pack` 进一步提供源文件分块、原文哈希、引用索引和预算内的上下文组装。它接受已经提取的 UTF-8 文本；PDF/OCR 仍由实际可用的提取工具处理。

## 层次与单一来源

| 层 | 责任 | 主要位置 |
| --- | --- | --- |
| 领域 | 审阅、失效、模块进度和下一步推导 | `src/domain/live/live-workspace.mjs`、既有 Decision |
| 应用 | 登记设计、提交反馈、领取与回传、策略校验 | `src/application/live/live-workspace-*.mjs` |
| 数据 | 既有 spine 状态的比较交换、完整材料副本和分页 | `src/data/repositories/live-workspace-repository.mjs` |
| 接口 | 默认 Hub 的私有工作区路由与同源检查 | `src/infrastructure/live/live-control-room-server.mjs` |
| 展示 | 导航、布局、内容、四语言文案和请求状态 | `src/presentation/live/live-workspace-*.mjs` |
| 宿主 | 当前运行/会话绑定的拉取接口 | `scripts/live-workspace-host.mjs` |

工作区复用原运行状态，材料保存为内容寻址文件。默认 Hub 为工作区提供专用实例令牌；读取正文也需要该令牌。工作区私有材料不会混入既有公共快照、回放、项目列表和分享结果。公共分享与本地工作区继续保持各自的可见范围。

## 验证与参考

`tests/live/live-workspace-*.test.mjs` 验证接口与展示逻辑；`scripts/verify-live-workspace-browser.py` 在真实默认 Hub、正式宿主 CLI 和真实浏览器之间执行大纲采纳、文件回传、逐模块接续及反馈流程。后者由 README visuals 工作流运行，并保存桌面、平板、手机的原始截图及明确标记的验收数据来源。

布局参考了 [Langflow 的运行追踪详情](https://docs.langflow.org/traces)、[OpenHands AgentCanvas](https://github.com/OpenHands/docs/blob/main/openhands/usage/agent-canvas/overview.mdx) 和 [Plane 工作项详情](https://docs.plane.so/work-items/work-item-details)：先定位工作，再阅读当前内容，最后展开详情。这里只吸收交互方法；没有复制这些项目的源代码或素材。

## English summary

Live is the single visual workspace for a continuing Meta_Kim project: eight stages, work items, the system PRD, per-module detail, exact-version reviews, feedback and durable receipts. Kim Service supplies capabilities; the configured AI client performs the work.

The current host registers actual files with `live-workspace-host.mjs`, pulls the next work order, and returns file-backed evidence. Local reviews reuse the Decision domain and bind project/run, artifact hash, design context and revision. Changed dependencies invalidate affected reviews. Existing native-human gates and execution verification remain separate. `waiting_host`, `host_claimed` and `host_reported` do not certify native model execution or final completion.

Full materials stay on disk while the UI reads bounded, hash-bound pages. Policy is centralized in `config/live/workspace.json`; presentation, application, domain and storage are separate. Historic runs are read-only. Private documents require the instance workspace token and do not enter public snapshots or share payloads. See the command examples and layer map above for integration. The actual browser acceptance workflow records its fixture origin and tests desktop, tablet and phone layouts without claiming model quality or all-client certification.

## 已审阅任务如何接入宿主执行

八阶段是执行主干：Critical → Fetch → Thinking → Execution → Review → Meta-Review → Verification → Evolution。十一阶段是 `workflow-contract.json` 的业务流程投影：direction、planning、execution、review、meta_review、revision、verify、summary、feedback、evolve、mirror；它们不是另一套可跳过主干关口的调度器。十一项字段齐全或发卡计划已生成，都不证明实际执行或原生卡片已经出现。

Live 的 `taskSlices` 使用已有 PRD 任务合同。每个任务应有唯一 `id`、实际 `outcome`、当前 `criterionIds`、具体 `verification` 和合法无环 `dependsOn`，并通过模块 `taskIds` 归属到模块。任务依赖跨模块时，登记会把对应模块依赖加入现有模块图；模块大纲顺序仍必须先依赖后消费者。任务及其传递依赖的完整合同进入模块的可分页审阅材料。外部 Markdown 原文保留，并追加明确标注的任务合同；原始来源与审阅快照分别验证哈希。改变任务范围、验证步骤或上游任务会改变相关材料版本，保留无关模块的原审阅。旧版本没有覆盖任务合同的票不能冒充对新合同的批准；没有任务的旧大纲票仍按原兼容规则保留。

Thinking 完成时，宿主为每个已登记任务提交一个 worker packet，`roleInstanceId` 使用原 `taskSlices.id`，`dependsOn` 使用相应 worker 的 `taskPacketId`，`acceptanceCriterionIds` 对应原 `criterionIds`。`progressBasisEvidence` 必须包含本次领取上下文中的完整 `design.ref` / `design.sha256`；它证明当前任务依据，不能替代运行结果。漏任务、多出无关任务、依赖或验收标准不一致、未引用当前 PRD，都会停在 Thinking 并返回 `live_design_worker_task_binding_missing`。这沿用已有 worker、进度和回执权威，不创建第二个队列。无任务的 exploration 仍可用于讨论，不据此声称交付完成。

本轮可重跑的实际 CLI 记录入口见 [`verification/meta-flow-probe.mjs`](verification/meta-flow-probe.mjs)，结论和合成身份边界见 [`verification/meta-flow-closure.md`](verification/meta-flow-closure.md)。
