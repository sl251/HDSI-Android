# HDSI-Android 10.0.0 迁移文档（rc57 → 1.0.1 正式版）

> 维护分支：`migration/hdsi-1.0.1-android-10`
>
> 上游仓库：`https://github.com/ISEKAI-MomoiCore/HDS-Interlude.git`
>
> 上游基线迁移：`1.0.1-rc57`（`ab512ec6b9dc00b9f738c062fe576e711a739151`）→ **`1.0.1`**（tag `1.0.1` → commit `cafc0717f2754777e631a4937d2d62c5b1bd649a`，2026-11-27）
>
> 目标定位：以稳定 1.0.1 新架构为准，保留 Android 有效能力、UI 改进、用户配置与历史数据兼容；**不发布、不 push、不改签名身份**。

---

## 0. 可交接检查点与阶段清单

| 阶段 | 状态 | 内容 | 验证门槛 | 对应提交 |
|---|---|---|---|---|
| P0 | ✅ 完成 | 核验 tag/commit、补丁清单与环境 | rc57 基线仅作对照 | 已存在的基线 `4878979` |
| P1 | ✅ 宿主检查点 | `1.0.1` pin、重放移动补丁与构建 overlay；验证逐泡/取消/重启、文本预览、语音与表情顺序 | `vendor-hds.mjs --check`、`build:host`、定向宿主测试 | 已验证工作树；`.git` 只读 |
| P2 | ✅ 宿主构建 | 生成 schema、Android codec、ModelCenter、设置页及引擎版本标识 | `npm run build` 与 Capacitor 同步；Kotlin 构建待接续 | 工作树；`.git` 只读 |
| P3 | ✅ 宿主与浏览器验证 | 合成旧版 SQLite、配置回读与重复升级、默认逐泡和实验流式、主动联系策略及媒体回归 | Node、Python、Chromium；不等同 Android 验收 | 工作树；`.git` 只读 |
| P4 | ✅ 可交接 | 核对差异、记录可重跑命令、剩余项与回退路径 | 保留全部迁移文件（含未跟踪文件），不发布 | 工作树；`.git` 只读 |

### 环境摸底（tokyo VPS）
- Node.js `v26.12.1` / npm `11.20.0` / Python 3 / `jq` / `git` 可用。
- 内存 `939Mi` + Swap `1.0Gi`，CPU 2 核 → 所有构建/测试强制低并发（`--test-concurrency=1`、`--maxsockets=2`）。
- **缺失**：`java` / `javac` / `gradle` / Android SDK / `adb` / 真机 → Kotlin 单测、Android lint、APK 打包与真机验收需在有 JDK 21 + Android SDK 35 的构建机/CI 与测试机接续（下文列出精确命令）。

---

## 1. 上游来源与 Pin 核验

| 项目 | 旧基线（rc57） | 新目标（1.0.1） |
|---|---|---|
| 上游仓库 | `https://github.com/ISEKAI-MomoiCore/HDS-Interlude.git` | 同左 |
| Tag | `1.0.1-rc57`（tag obj `88037470b9990c45a9d0b13fb90cbf2294683a99`） | `1.0.1`（tag obj `27a81cd9d9ea2bda7d40940b240af8f6db3d33c6`） |
| Commit SHA | `ab512ec6b9dc00b9f738c062fe576e711a739151` | `cafc0717f2754777e631a4937d2d62c5b1bd649a` |
| `package.json` version | `1.0.1-rc57` | `1.0.1` |
| 关键差异规模（`src/` + `package.json`） | 基线 | 85 文件变更（+17,274 / -8,458 行）；`service.ts` 拆出 10+ 独立模块 |

上游主要提交链（`1.0.1-rc57..1.0.1`）：
1. `9bdd5ac` — Issue #10 主动消息静默撤回三连修 + Issue #14 网页观察主键违约（此前 Android 9.5.2 已手工 backport）
2. `d29f2d7` — `1.0.1-rc58`：主动消息可靠性修复（#10/#14/#15）+ 实验性主叙事微调数据采集（`src/capture.ts`）
3. `2e868cc` — `1.0.1-rc60`：Service 大拆分（P1–P8/D1–D4）、Console 专属工作台重构、主动联系统一架构（P1–P5）、密度自适应上下文、表情包采集、考据 Agent（Research Desk / Jev）、审查修复 F01–F13
4. `aeac5ca` / `cafc071` — `1.0.1-rc61` / `rc62` / `rc63` → `1.0.1` 正式版：故事级 `defaultRelationship`（#26）、主动联系 `userInitiated` 额度隔离（#28）、模型响应结束判定与预算截断恢复（P2）、Focus 九档 + 事件注意度 T1–T5 + 世界播种 `importance`/`involvement` + 实况天气变化证据、**私聊逐气泡投递与打断恢复**、Koishi 日志策略与长时稳定性修复

---

## 2. 模块与变更对照矩阵（rc57 → 1.0.1）

> 分类约定：**已移植**（Android 适配/接入并保留）、**由上游替代**（旧移动补丁/backport 已被 1.0.1 原生取代）、**暂缓**（1.0.1 保留在引擎但移动端暂不开放配置/入口，附理由与后续条件）、**不适用**（仅桌面/Koishi 服务端或实验/高耗能能力，移动端显式关闭或跳过）。

| 领域 / 变更 | 上游 1.0.1 源码定位 | 判定 | 架构与移动端处理理由 |
|---|---|---|---|
| **私聊逐气泡投递与打断恢复** | `src/delivery/private-bubbles.ts`、`src/narrative/turn-executor.ts`、`src/service.ts`（`usesPrivateBubbleDelay` / `persistDecision`）、`src/intents.ts` | **已移植（核心采用 + 契约重构）** | 1.0.1 将私聊即时回复改为「完整校验 `bubbleDelaySeconds` → 事务落盘剧本+账本+逐泡计划 → 逐泡按间隔发平台 → 新消息打断未交给平台的泡并在下一轮上报已确认/已取消/未确认」。与旧版 `earlyStreamingReply` / `mobileStream` 的关系：开启 `mainStreamingMode='experimental'` 且有 `mobileStream` 时为流式单泡提前预览模式（需明确互斥，不强制覆盖非流式默认）；默认 `mainStreamingMode='off'`（含普通回复）完整走上游逐泡计划、打断、事务提交与崩溃恢复。移动端本地通道 `mobile-local` 通过 `PlatformAdapter` / `deliverOutgoing` 逐泡接收并幂等写入 `mobile_message` + 推送 `HDS_MSG_PUSH`。 |
| **主动联系统一架构（P1–P5）** | `src/script/contact-actions.ts`、`src/script/delivery-policy.ts`、`src/script/contact-plan-migration.ts`、`src/intents.ts`、`src/service.ts`、`src/urge.ts` | **已移植** | 上游引入 `deliveryPolicy`（`proactivePerTargetDailyCap` / `minimumRunIntervalMinutes` / `deferralValidityMinutes`）与 `communicationActions` + `contact-plan`，投递账本新增 `unknown` 态，用户回复标 `userInitiated` 不扣主动额度（#28）。移动端：1) 在 `mobile-config` / schema 新增 `deliveryPolicy` 分区；2) `urge.proactiveWillingnessThreshold` 在 1.0.1 已从 Schema 移除，移动端从新 schema 移除但对旧本地保存 JSON 做兼容静默忽略（避免旧用户配置崩溃）；3) `agency` 旧字段仍受 1.0.1 保守派生兼容，继续保留并标明兼容迁移语义；4) 移动端特有的 `scheduled-contact`（显式定时提醒）仍作为精简适配保留并与 1.0.1 `intents.ts` / `narrative-normalizers.ts` 对齐。 |
| **Focus 九档 + 事件注意度（T1–T5）+ 世界事件标签 + 实况天气变化证据** | `src/narrative/attention-words.ts`、`src/script/event-attention.ts`、`src/world-seeder.ts`、`src/world-seeder-runner.ts`、`src/weather.ts`、`src/weather-runner.ts`、`src/compaction/pipeline.ts`、`src/narrator.ts` | **已移植（引擎自动生效）** | 全部为纯计算/提示词标注/数据结构升级，旧 `lifeRhythm.attention` 档位上游已集中映射兼容，无额外模型开销。移动端保留 `weatherStatus()` 轻量状态追踪与 `lastWeatherSnapshot(config, location)` 缓存隔离补丁，兼容新版 `WeatherSnapshot`（`weatherCode`/`windSpeedKmh`/`observedAt`/`observationPoint`）。 |
| **密度自适应上下文（`contextEntryMode` / `contextEntry`）** | `src/context-density.ts`、`src/service.ts`、`src/index.ts` | **已移植（移动端受控上限）** | `fixed` 沿用移动端既有 20 条锚点、10 分钟窗；`auto` 使用 `burst`/`high`/`normal`/`low` 四档，推进单独用 `advance`。私聊和群聊自动模式均最多 20 条，不开放自定义大窗口。 |
| **模型响应结束判定与预算截断恢复（P2）** | `src/provider-response.ts`、`src/narrator.ts`、`src/anthropic.ts`、`src/gemini-interactions.ts`、`src/http-proxy.ts` | **已移植（叠加移动重试过滤）** | 上游精细区分 `budget-truncated` / `incomplete-stream` / `parse-failed` / `empty-response` / `refusal`，单次去上限恢复共享 provider deadline，失败响应仍记录 usage。移动端保留 `mobileRetryFilter` / `mobileTurnDeadlineMs` / `mobileBeforeRequest` 钩子以维持 429 Retry-After、24h 后台预算与总回合截止控制，不破坏上游的预算恢复与早发停止逻辑。 |
| **Service 模块拆分（P1–P8 & D1–D4 `PlatformAdapter`）** | `src/narrative/turn-executor.ts`、`src/delivery/pipeline.ts`、`src/intents.ts`、`src/compaction/pipeline.ts`、`src/endpoint-registry.ts`、`src/narrative-normalizers.ts`、`src/platform/adapter.ts`、`src/platform/onebot-adapter.ts`、`src/sticker-library.ts`、`src/media-loading.ts`、`src/history-recall.ts`、`src/inbound-gate.ts`、`src/session-platform.ts` | **已移植（重构移动补丁锚点）** | rc57 的 78 个 `service.ts` patch hunk 绝大多数因函数迁入上述子模块而失效；1.0.1 拆分后，移动适配锚点分散到对应单责模块，耦合显著下降且更易审计。`TurnHandle` 取代 `Turn.latestSession`，需在 `turn-engine.ts` / `turn-executor.ts` 中改为通过 `handle.platform === 'mobile-local'` 判断本地通道。 |
| **可靠性修复：Issue #10/#14/#15、F01–F13、X1/X2、#26（故事级 `defaultRelationship`）、`interlude_fact.sourceChannel` 补列** | `src/database.ts`、`src/service.ts`、`src/delivery/pipeline.ts`、`src/narrative/turn-executor.ts`、`src/database-cleanup.ts`、`src/narrative/narrative-salience.ts`、`src/browser-runtime.ts` | **由上游替代** | 此前 Android 9.5.2 手工 backport 的 `annotateWithdrawnTurnIntents`（#10）和 `WebObservation` 省略 `id: 0`（#14）已原生合入 1.0.1，移动补丁移除重复代码。`interlude_fact.sourceChannel` 补列、群显著度清理、范围删除防自死锁、停机/清理生命周期由上游原生保障。 |
| **表情包采集（Sticker Harvest，实验性）** | `src/sticker-harvest.ts`、`src/sticker-library.ts`、`src/inbound-gate.ts`、`src/index.ts`（`stickers.harvest`） | **暂缓（默认关闭，不自动唤醒）** | 维持 `stickers.harvest.enabled = false` 的上游默认值，不开放设置、不增加下载/暂存或周期视觉模型调用。本地表情导入、识别和发送仍保留；自动采集待另行评估存储配额、流量和模型费用。 |
| **考据 Agent（Research Desk / Jev，实验性）** | `src/research/desk.ts`、`src/research/runner.ts`、`src/research/search.ts`、`src/research/jev.ts`、`src/index.ts`（`research`） | **不适用 / 默认关闭** | 外部搜索与额外模型调用可能处理剧本和聊天上下文；Android allowlist 不接受 `research`，沿用上游关闭默认值。 |
| **HDSI 专属 Koishi Console 工作台** | `src/console/index.ts`、`src/console/actions.ts`、`src/console/config-center.ts`、`src/console/contract.ts`、`src/console/rpc.ts`、`client-dist/` | **不适用（跳过注入）** | Android 宿主不运行 `@koishijs/console` 与 Vue 前端，App 自带 React 移动端 UI 与令牌鉴权本地 RPC。`runtime/host.ts` 仅注入 `database`/`http`（可选 `puppeteer`/`server`），**不注入 `console`**，且在打包时安全隔离 `@koishijs/console`（或可选依赖零运行时加载）避免打包报错。 |
| **桌面桥（`desktop-bridge.ts`）扩展（`communication-actions-v1`）** | `src/desktop-bridge.ts` | **不适用（不启用 HTTP 桥，复用 `setDesktopRuntimePhase`）** | 移动端继续只复用 `service.setDesktopRuntimePhase('paused' | 'running')` 暂停/恢复契约，不开启桌面 HTTP 桥。 |
| **微调数据采集（`modelCapture`，实验性）** | `src/capture.ts`、`src/narrator.ts`、`src/index.ts` | **不适用 / 默认关闭** | 提示词与模型输出会写入 JSONL；Android allowlist 不开放该配置，沿用上游关闭默认值。 |
| **浏览器观察 / QQ 空间 / 预设自动同步** | `src/browser-runtime.ts`、`src/qzone-executor.ts`、`src/share-sync.ts` | **维持既有边界（默认关闭）** | 延续 Android 既有 `qzone: { enabled: false }`、`browser: { enabled: false }`、`presetSync: { enabled: false }`（预设码仍通过 App 显式 `preset.sync` 审核后应用）。 |
| **Android 特有扩展（保留）** | `runtime/host.ts`、`runtime/experience-runtime.ts`、`runtime/background-budget.ts`、`runtime/retrieval-config.ts`、`runtime/model-probe.ts`、`runtime/voice*.ts`、`runtime/stickers.ts`、`runtime/qq*.ts`、`scripts/mobile-hds-1.0.1.patch` | **已移植（精简保留）** | 保留：`local` 通道与 `mobile-local` 端点隔离、角色卡 V2/V3/PNG 注入钩子、`mobileBeforeRequest` 24h 后台预算、`mobileRetryFilter` & `mobileTurnDeadlineMs`、Embedding 索引身份（`embeddingIdentity`）+ 外部 Rerank 扩展、`mobileVoiceCapabilities` & MiMo/OneBot 语音桥、`mobileStream`（与逐泡模式清晰分工）、`mobileDecisionCommitted`（动态/生图扩展动作）、`mobileRecordLocalOpening` / `mobileManageFact` / `mobileObserveFeed` / `mobileDrainBeforeStop`、显式 `scheduled-contact` 定时提醒、消息诊断 overlay。 |

---

## 3. 架构判断与关键设计决策

### 3.1 `mobile-stream` 与 1.0.1 私聊逐泡投递的契约重构
1.0.1 引入 `usesPrivateBubbleDelay`：在普通私聊用户回合，默认要求模型返回 `reply.bubbleDelaySeconds` 数组，经 `validatePrivateBubbleDelay` 校验通过后，在**单一数据库事务**中原子提交：
- 正式剧本条目（`interlude_script_entry`）
- 投递账本（`deliveryActions`）
- 私聊逐泡计划（`interlude_intent` `type='split-message'` + `payload.privateBubblePlan`）

随后按首泡耗时补偿 + 后续泡以上一泡确认时刻为起点逐泡投递；新私聊入站时通过 `interruptPrivateBubbleGroup` 同步取消未交给平台的泡，并把已确认/已取消/未确认信息注入下一轮。

与 Android 既有 `mainStreamingMode: 'experimental'`（边生成边显示气泡预览）的关系：
- **默认模式（`mainStreamingMode === 'off'`）**：完整启用 1.0.1 原生逐泡投递、逐泡延迟、打断取消与重启恢复。`mobileStream` 仅作为回合状态信号（`generating` / `completed` / `failed` / `superseded`）驱动失败重试状态，不走 `onReplyDelta` 提前拆流。
- **显式流式模式（`mainStreamingMode === 'experimental'` 且存在 `mobileStream`）**：
  - `usesPrivateBubbleDelay` 在此模式下返回 `false`（显式互斥，避免要求 `bubbleDelaySeconds` 与 early/progressive 流式预览冲突）。
  - 保留 `partialReply`（`src/mobile-stream.ts`）解析未完成 JSON 的 `interaction.reply.content`，通过 `onReplyDelta` 增量推送到 `experienceRuntime.stream`，在首段可见字符送出后通过 `turn.visibleRequestId` 阻止后续入站打断同一回合、并在中断时抑制自动重试（留给用户手动 `turn.retry`）。
  - 取消/过期的 `requestId`、暂停态、重置态或不同会话绝不继续发流式预览；最终投递沿用同一 `id`（`experience.takeStream`），确保幂等无重复气泡。
  - 流式预览不是回执；语音合成等待完整意愿。显式定时联系的确认文本不预览，先校验未来时间和承诺绑定。
- **打断与逐泡恢复**：
  - 本地通道 `mobile-local` 的逐泡投递经 `deliverPrivateBubbleGroup` → `platformPort.deliverOutgoing` → `deliverOutgoingMessages` → `bot.sendMessage('private:local-user', ...)`，每泡生成独立 `mobile_message` 行并推送 `HDS_MSG_PUSH`，按序递增 `occurredAt` 保证顺序。
  - `mobileDrainBeforeStop` 在停机前先 `setDesktopRuntimePhase('paused')`，排空 `mobileNarrativeTasks`、故事串行队列和数据库/端点写队列，避免进程退出时把半途状态写脏或留下僵尸计时器；重启后未确认的 `attempting` 气泡保守记为 `unknown`，不盲目重发。
  - `after-text` 表情与随附原生表情在最后一个已确认文本/语音气泡之后执行；尾泡取消时附带动作也取消。重启后，仅本地贴纸可按原参与者通道恢复；没有有效 OneBot 会话句柄的附带动作不改投其他会话，已尝试但无法确认的动作不重发。

### 3.2 打包与 `@koishijs/console` 零耦合处理
1.0.1 `src/index.ts` 顶层 `import { installHdsiConsole } from './console'`，后者 `import { DataService } from '@koishijs/console'`。Android 宿主 `package.json` 不安装 `@koishijs/console`（也不需要 Vue 控制台）。
移动补丁从 `src/index.ts` 移除 Console 注入及安装入口；原 Console 源码和上游发布内容仍在固定 vendor 树，不进 Android 宿主执行链。原 Koishi 自写配置迁移在移动宿主停用，避免热重载销毁宿主钩子；保留群策略的运行时旧值兼容。

### 3.3 数据与配置原地迁移兼容性
- **SQLite 数据库**：1.0.1 `registerTables` 对既有表执行非破坏性补列（新增 `interlude_fact.sourceChannel`），配合移动端 `mobileEmbeddingIdentity` 的可空列（`interlude_fact.embeddingIdentity`、`interlude_sticker.embeddingIdentity`），绝不清库。
- **用户 `mobileConfig` JSON**：旧版可能保存已移除的 `urge.proactiveWillingnessThreshold`；在 `normalizeMobileConfig` 与 `MobileSettingsCodec.kt` 中需平滑忽略该已弃用字段（而不是抛「不支持的配置字段」阻断启动或打开设置）。
- **配置边界**：`deliveryPolicy` 只开放现行的每目标上限和间隔。`deferralValidityMinutes` 尚无生产延期路径，暂不开放。旧 Agency 设置在未设置显式策略时保守派生；旧 `proactive-check` 保留可读与运行兼容，不在移动启动时批量改写或删除。自适应上下文为显式选择，私聊/群聊均将 `low`、`advance` 限到 20 条；`fixed` 仍为 20 条锚点和 10 分钟窗口的并集，不等于 20 条硬上限。
- **版本区分**：应用测试版为 `10.0.0` / `versionCode 43`，沿用包名 `io.hdsinterlude.android` 和原有签名。CI 对比已发布 9.7.6 的 APK 校验签名证书和版本，真机体验验收由用户手动执行。引擎 `1.0.1` 取自 vendor 包版本；Android `BuildConfig.HDS_VERSION` 与宿主健康状态使用该来源，UI 分开显示。

---

## 4. 测试证据（持续更新）

### P1 接手检查点（2026-12-05 UTC）
- 当前分支 `migration/hdsi-1.0.1-android-10`、基线 `4878979b8021af403636bcb2a36e0ea7d3d53369`，无 `HD-SI-10-HANDOFF.md`。未重铺 vendor；变更前 `git archive cafc0717f2754777e631a4937d2d62c5b1bd649a` 与工作树 vendor 的 `diff -qr` 无差异。`git rev-parse refs/tags/1.0.1` / `refs/tags/1.0.1^{commit}` 符合上表。
- `npm run build:host` → exit `0`（从 1.0.1 源码打包）；`node --import tsx --test --test-concurrency=1 tests/host.test.ts` → exit `0`（1/1，合成 SQLite 与 loopback 模型，重启读回）。初次组合 smoke 失败：1.0.1 的 Koishi 自写配置迁移重载了独立宿主并丢失移动钩子；现由宿主继续掌握配置，禁用该路径的自写重载。旧模型未提供逐泡延迟时保留打字下限，不再为缺字段额外调用模型；显式非法延迟仍由 1.0.1 校验。
- P1 封存：`node scripts/vendor-hds.mjs --check` → exit `0`（固定 archive、两次幂等重放、全 vendor 比对）；`npm run build:host` → exit `0`；`node --import tsx --test --test-concurrency=1 tests/m4.test.ts tests/host.test.ts tests/hdsi10-host.test.ts` → exit `0`，9/9。合成数据验证了普通回合、跨重启逐泡、尾泡取消、表情不抢在文本/语音前、旧表及数据保全。`git add` → exit `128`，`.git/index.lock` 所在文件系统只读；不改变权限，不清理工作树。检查点依赖 Dot 的原始快照与本工作树，包含未追踪 vendor 文件。

### P2–P4 验证（1.0.1 工作树）

| 命令 | 退出码 | 证据 / 边界 |
|---|---:|---|
| `node scripts/vendor-hds.mjs --check` | 0 | 核验 tag 对象与解引用提交；两次重放并与完整 vendor 逐文件比较。`.gitattributes` 保留原 archive 的换行。 |
| `npm test` | 0 | 256/256（串行；编译真实宿主、合成 SQLite 与本机模型/OneBot）。在新增暂停/恢复用例及 Kotlin 版本来源断言之前运行；增量用例另列。 |
| `node --import tsx --test --test-concurrency=1 tests/hdsi10-host.test.ts tests/retrieval-native.test.ts` | 0 | 最终增量 4/4：暂停跨过到期点、恢复后的 RPC 补读与去重，配置上限、旧 SQLite 与 Kotlin 源码静态契约；不是 Kotlin 测试。 |
| `npm run build` | 0 | TS 前端及宿主检查、Vite 生产包。复核后的类型基线仍为 166 条上游诊断；最后一次刷新只调整行号。Vite 有大 chunk 警告，无构建失败。 |
| `./node_modules/.bin/cap sync android` | 0 | 把前端生产包同步到 Android；未启动 Gradle，不代表 APK 构建。 |
| `HDS_BROWSER=/tmp/hdsi-port.HjexSZ/isolated-chromium npm run test:ui` | 0 | 15/15 Chromium UI 套件，通过本机合成桥接和临时浏览器配置。launcher 保持 Chromium 沙箱，未复用真实浏览器 profile；不代表 Android WebView 或原生桥验收。 |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/runtime-pack.test.py` | 0 | 6/6，合成归档策略。 |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/guest-openssl-config.test.py` | 0 | 4/4，合成 guest 配置。 |

首次 1.0.1 全量宿主测试未通过：发现表情/语音顺序、预期沿用 rc57 的候选/预算/流式断言、诊断与生成哈希等迁移问题。已修实现与针对稳定行为的测试，未将 rc57 基线当作 1.0.1 结果。完整本次日志位于 `/tmp/hdsi-port.HjexSZ`（临时；不纳入交付）。

定向上游验证（在 vendor 目录执行，**69/69，exit `0`**）：

```sh
cd upstream/hds-interlude
node --import tsx --test --test-concurrency=1 test/private-bubble-delay.test.ts test/private-bubble-durability.test.ts test/context-density.test.ts test/event-attention.test.ts test/proactive-unification-p2.test.ts test/proactive-unification-p2b.test.ts test/sticker-harvest.test.ts test/issue-14-web-observation.test.ts test/issue-21-fact-source-channel.test.ts test/issue-26-default-relationship.test.ts
```

同组在 Chromium 同时运行且测试使用 `nice -n 10` 时曾 exit `1`（68/69）：原样的跨参与者唤醒用例要求真实数据库操作后计时器误差不超过 100ms，负载下该断言失败。停止 UI 后串行重跑全组通过，未修改用例或调度断言。未在无移动补丁的上游工作树运行此基线（其 Console 依赖不在宿主环境），故不将该次失败标记为已确认的 pristine 基线失败。

应用差异 `git diff --check HEAD -- . ':!upstream'` → exit `0`；`git diff --check HEAD -- upstream/hds-interlude` → exit `2`，列出的 Markdown 空格、声明文件空格与 EOF 空行沿用上游原样，不改写 pin。两份生成 schema 的 `cmp` → exit `0`。应用版本、依赖锁、Gradle 构建/签名脚本无差异。没有额外的仓库 JS lint 命令；修改的五个 `.mjs` 构建/校验脚本 `node --check` 全部 exit `0`。

### P0 基线摸底
- `npm ci --ignore-scripts --no-audit --no-fund --maxsockets=2` → exit `0`（357 packages）
- `npm run typecheck`（rc57 迁移前基线）→ exit `0`（133 existing upstream diagnostics match baseline）
- `npm run build:host`（rc57 迁移前基线）→ exit `0`

---

## 5. 剩余项、阻塞与回退路径

### Android 仍待验证
本机无 JDK 21、Android SDK 35 / build-tools 35.0.0、`adb` 或专用设备。Gradle lint、Kotlin 测试、ARM64 guest 打包、签名 APK 与真机未运行。Dot 在独立构建机接续（工作目录为仓库根，签名由原批准流程提供，不使用真实数据）：

```sh
npm run build:host
npm run android:sync
(cd android && ./gradlew --no-daemon --max-workers=1 compileReleaseKotlin)
python3 scripts/build-runtime.py
(cd android && ./gradlew --no-daemon --max-workers=1 lintRelease testReleaseUnitTest assembleRelease :app:assembleDebugAndroidTest)
```

ARM64 运行时按原 `scripts/build-runtime.py` 的锁定产物路径写入 `android/app/src/main/assets/runtime`；APK 输出在 `android/app/build/outputs/apk/`。使用原 CI 的签名校验和隔离的合成旧 rootfs 夹具；不得覆盖真实安装。专用 ARM64 设备验收：

- 在合成旧版安装里建角色、关系、事实、记忆、语音/表情与有序历史，备份后同签名原位升级两次；核对用户设置、历史、媒体和新消息都可读。模拟损坏配置与恢复失败，旧备份必须可读且没有清库。
- 私聊验证逐泡延迟及顺序、快速连续输入和首泡/尾泡间打断、相同 request ID 重投；验证 OneBot/本地通道及角色切换互不串发。
- 隔离设备覆盖前后台、锁屏、服务重入、进程被杀、WebView/QQ 断线再连；收敛到同一组回执，不重复已确认气泡、不复活已取消尾泡，`unknown` 不盲目补发。
- 分别检查定时联系人请求、角色主动联系、Quota 与侧任务预算、实验流式失败/手动重试及与语音的互斥。确认不增加不必要的后台唤醒、远程调用或数据采集。

### 回退路径
1. 代码回退：此 checkout 未提交（HEAD `4878979b8021af403636bcb2a36e0ea7d3d53369`）。优先保留当前完整工作树，必要时用 Dot 的迁移前快照在备注所示基线恢复；不要在此树 `reset --hard` / `clean`，不要操作主分支。后续经 Dot 提交后才可回退对应提交。
2. 数据回退：回旧引擎时使用升级前的隔离测试存档副本（数据库、日志/WAL、角色、配置、媒体目录配套），不承诺已被新版写入的数据库可直接降级。不删除唯一的数据副本。
3. 补丁独立可核验：`node scripts/vendor-hds.mjs --check` 不换出工作树；重建仅在另行留存工作后使用无 `--check` 的 vendor 命令，随后 `node scripts/patch-mobile-hds.mjs`。旧 rc56/rc57 补丁作为历史记录保留。
