# uuu-class — 当前开发路线与并行集成契约

日期：2026-11-29（北京时间）
上次规划基线：[863b2839](https://github.com/RXY712200/UUUClass/blob/863b283972916cfb02b85a637b7b9dcf19a0f512/PROJECT_ROADMAP.md)。
**接续入口：先读本文件全篇，尤其第 8–27 节的最新决策、验收状态与未完成任务。第 13 节覆盖此前 P-F10–P-F12 的任务状态；第 14 节为 C.1 基础施工指令；第 15 节为双版本 P 集成任务与 C.1 接续状态；第 16 节为服务器资源与视频目标；第 17 节为主备路线优先级和 C.1 候选收尾状态；第 18 节为当前 S.1 有限研究任务；第 19 节为首个正式版范围与全项目开源复用原则；第 20 节为 S.1 研究验收及 S.2 单应用实验任务；第 21 节为 P 整合候选封存与 A 接续；第 22 节为 S.2 离线交付审查与首次真实实验门禁；第 23 节为 S.2 单应用实验验收及 S.3 中继任务；第 24 节为 S.3 离线候选审查及 VPS 接续门禁；第 25 节为双分支最新进度及 Codex 暂停状态；第 26 节为 VPS 原生验证、动态执行者分配及 S.3 接续；第 27 节为 S.3 实证验收及 S.4 多实例实验。**
状态：当前项目规划基线；不是产品发布或验收报告。
历史需求来源：[PROJECT_HANDOFF.md](https://github.com/RXY712200/UUUClass/blob/4bee7f51bdc142b611a7c9714a5b038719e68a78/PROJECT_HANDOFF.md)。

## 1. 生效规则与需求变更

本文件仅在明确冲突处覆盖原交接文件，其他已确认需求继续有效。后续明确的所有者决策优先。不得把旧交接文件中服务器候选、阶段顺序、姓名要求恢复为现行要求。

- Windows 教师端与学生端均可安装独立软件；标准安装向导，运行时无需用户安装开发环境。
- 一位教师、最多 120 名学生（121 个参与者）。教师是唯一屏幕发布者；没有声音、麦克风、摄像头、录像、远控或监考。
- 教师一键创建、结束课堂；自动发现优先，手动 IP 加入为保底。学号按字符串保存；学号和姓名共同用于 Excel 名单记录匹配，不是登录门槛。未匹配或信息缺失者可正常参加，使用独立编号未知记录。支持名单文件导入、多段学号范围生成、前导零。每个活动会话绑定一个独立记录，异常可见；不做考试级身份认证。详见第 8 节。成员在线、媒体播放、签到、交卷状态相互独立。支持多次随堂签到、名单与交卷对照。
- HTML/CSS 编辑与实际网页预览、题库、模板、出题、发布、权威计时、自动保存、提前交卷、到期或教师主动收卷、不可变提交、120 项作品墙、实际渲染与原始代码批阅、匿名纠错练习、历史本地持久化，均为第一版要求。保留原交接中的可靠性、隔离及隐私要求。
- **服务器为首个正式版主力且唯一必需交付的媒体路线**（最新所有者决策，详见第16–19节）。教师电脑仍保有课堂业务权威；服务器部署、费用、信任与长期可用性按第16–19节验证，旧的取消独立服务器决定已被覆盖。
- **校园网直接分发与学生协助 P2P 分发保留为后续版本候选备用路线，不作为首个正式版门禁**（第19节）。直接分发可使用单播或经验证的组播；P2P 的学生端自行评估转发能力及提出上游偏好，优先适合节点，随后使用条件较差但仍可安全转发的节点。不得强迫无法连接、无物理容量或不愿转发的节点。所有优先节点不足时扩大安全候选、在容量内分配、允许教师直连并明确失败。
- P2P 与校园网是分发拓扑而非互斥物理网络；P2P 不能凭空穿越 AP 隔离、ACL 或不可达网络。无可用路径时必须诚实报错；不关闭防火墙或 TLS 检查。
- 项目整体许可证仍未决定。优先合法复用成熟实现，保留所有第三方许可、署名与修改记录。

## 2. 角色及并行开发

| 角色 | 职责 |
|---|---|
| 所有者 | 目标、需求、优先级、最终授权 |
| ChatGPT | 总体架构、具体源码与函数级设计、统一接口、风险判断、独立审查与 PASS/FAIL |
| Codex | 教学主程序工程实施；不负责另造媒体系统 |
| DeepSeek Harness | 独立 P2P 媒体模块工程实施；不负责另造教学应用 |

执行者按明确的有限施工任务实施。Codex 的提前停止问题与 Harness 的持续执行问题分别处理；Harness 不使用持久 Goal 或强制持续执行指令，允许自然结束并报告部分成果。详见第 9 节。架构负责人先确定上游版本、调用链、改造位置、接口与验收标准，避免把系统设计转交给实施者。实施者仍须发现并修复本范围遗漏，不得仅以指令列出的缺陷为全部验收范围。日常沟通中文，工程实施指令与报告英文。源码及可复现证据优先于报告。普通缺陷在原步骤内修复。

## 3. 固定阶段大纲（阶段顺序不等于执行串行）

### A — 教学业务功能（Codex）

- A.1 开源教学项目搜索、源码/许可审查、选择性复用。
- A.2 HTML/CSS 编辑与安全离线实时预览。
- A.3 出题、题库、模板、答题、计时、保存、可靠交卷与状态恢复。
- A.4 120 项作品墙、实际渲染、原始代码批阅与纠错来源保留。
- A.5 学号名单、成员、签到、差异检查及可用历史记录。
- A.6 师生端本地整合、真实桌面运行、离线、安全、持久化、异常与 120 逻辑会话验证。

A 阶段不得因网络或媒体开发而延迟。其本地替身不代表真实跨电脑通信。
PR #1 的已审查固定版本 1d0bbfb1a2af3baf71a3d6ed7095e850a1c986e7 为 FAIL；保留成果，在原分支整改。当时主要问题：复用不足、IPC 全操作隐私过滤、身份重绑/重启恢复、异步保存竞态、无效同步写盘、签到生命周期、作品墙刷新、纠错来源、题库选择、长学号精度、历史 UI、106 作品渲染与真实 Electron 运行（当时为 106 人旧标准）。此清单非穷尽；最新审查见第 10 节。
2026-11-28 上传规划前观察到分支已推进至 a87970355cc5172aa2e3c8ec8042c3f1f71caafb；该新头尚未独立验收。

### B — 本地屏幕功能

- B.1 复用 Windows 原生屏幕采集与资源释放。
- B.2 一次编码；比较 H.264/VP8、1080p、10/15 FPS、0.8/1/1.5/2 Mbps（实验起点，不是已通过指标）。
- B.3 本地接收、解码、播放与恢复帧。
- B.4 Electron 中开始/停止广播、选择来源、观看及答题界面接入。

B.1–B.3 可由并行 P 模块成果覆盖，经独立验收后复用，禁止重复实现。B.4 由后续集成工作完成。

### C — 课堂通信与分发（保留原编号；备用路线延期见第19节）

按最新细化顺序：
- C.1 课堂业务通信：教师权威状态、可靠请求/确认、鉴权、重连、版本及幂等。
- C.2 自动发现与手动 IP 加入；失败诊断。
- C.3 校园网直接分发，教师是唯一媒体源，不选择学生中继；单播/组播及回退需实际验证。
- C.4 客户端转发能力自主评估及候选偏好。
- C.5 P2P 多级分发、动态重选、故障恢复、模式选择。
- C.6 双模式 120 观看者及业务通信容量、资源、故障隔离验证。

C.4–C.5 和部分 C.6 可由 P 模块成果覆盖；C.1–C.3、最终双模式及业务联测仍须完成。媒体中断不应阻塞签到、保存、交卷。

### D — 集成、安装及交付

- D.1 统一主程序与媒体模块，完整师生工作流及模式切换。
- D.2 Windows 安装包，自动启动/退出所需进程，最小权限与明确防火墙提示。
- D.3 端到端、故障、安全、容量和离线测试。
- D.4 实际校园网络与课堂渐进验证。
- D.5 文档、第三方许可、正式发布准备；合并、标签、Release 需相应授权。

不增加音频、录像、监考、远控、自动评分、C/C++ 或 JavaScript 专门评测等范围。

## 4. P — 独立 P2P 媒体模块（DeepSeek Harness，并行实施）

- P.1 固定 Piik 上游版本、保持依赖闭包和原构建机制、构建基线。
- P.2 教师原生屏幕采集、编码、学生接收播放，默认转发原编码数据。
- P.3 终端能力分类、申请者候选偏好、现有认证会话及 Go/TS 协议同步。
- P.4 多级转发、容量账本、防环、失效边恢复、受限重试。
- P.5 扩展至 120 观看者，真实协议媒体与故障测试。
- P.6 独立模块接口、独立 Windows 演示、构建与交付证据。

### Git 与文件所有权

| 分支 | 所有权 |
|---|---|
| main | 仓库级规划、已授权集成成果 |
| phase-a/local-teaching | Codex 的 Electron 主程序、教学业务；现有 Draft PR #1 |
| module/p2p-media | DeepSeek 独立模块；现有 Draft PR #2 |
| 后续集成分支 | 两者分别验收后创建，名称待定 |

DeepSeek 使用独立 clone/worktree，全部修改限定 modules/p2p-media/，不修改主程序、根 package.json/lockfile、教学数据库、原交接文件或 Codex 分支。Codex 不修改该模块。两个执行者不得未经协调互相合并或强推。规划文件的 main 新提交不要求立即中断现有任务或 rebase。

模块目录：
```text
modules/p2p-media/
  upstream/piik/
  adapter/
  contracts/
  scripts/
  tests/
  docs/
  evidence/
```

## 5. 技术依据与具体源码改造预案

### P2P：Piik（已指定实施基础，尚未完成可行性验收）

上游：https://github.com/TNTcraftHIM/Piik/tree/c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32
固定 SHA：c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32。
根许可 MIT；第三方依赖另行核对。保留相干包和依赖闭包，不摘几个函数后重写整个协议。

| 路径（相对上游） | 真实函数及修改方向 |
|---|---|
| native/capture/windows/、internal/app/nativecapture/ | 原生采集、编码与构建，避免自行重写 |
| internal/app/nativehost/session.go | Start、prepareVideo、runVideo、PrepareEdge、PrepareLocalEdge、SetAnswer、AddCandidate、CloseEdge、Close；保留生命周期 |
| internal/app/nativehost/capture.go | processCapture.Video；禁止实际启用音频、麦克风及远控 |
| internal/app/mediaedge/engine.go | NewEngine、NewSource、PhysicalSourceCapacity；保留物理容量限制 |
| internal/app/mediaedge/source.go | WriteVideo、WriteRTP、ConfigureOutputs、RequestRecoveryFrame、Close；优先原始编码转发 |
| internal/app/mediaedge/receiver.go | NewReceiver、consumeTrack、RequestKeyFrame、Close |
| internal/app/mediaedge/edge.go | NewEdge、CreateOffer、SetAnswer、AddRemoteCandidate、Close |
| src/client/media/relay-capability.ts | relayVolunteerLimit、relaySettingsLimit、relayPhysicalCapacity、relayCapacityMessageForBrowser；扩展终端能力策略 |
| src/client/media/{sender-quality-evidence,viewer-quality-evidence,viewer-quality-evidence-store}.ts | 复用已有质量证据；未知不得冒充高带宽 |
| internal/server/route/candidates.go | buildCandidates、buildCandidatePlans、planCandidate、candidateValid、targetFits、remaining、depth、descendantsOf、sourceUsable；加入优先级与申请者偏好，保留硬性资格、容量、防环、机会账本和原排序作为同级 tie-breaker |
| internal/server/route/controller.go | UpsertParticipant、SetEffectiveCapacity、DisconnectSession、ConfirmDeparture、InvalidateEdge、InvalidateDirectEdgeFromParent；保留协调、修复及会话生命周期 |
| internal/server/route/relay_volunteer.go | SetRelayVolunteer、recordCapacityReduction、transitionCopyLimit、SetDefaultCapacity |
| internal/server/protocol/constants.go、src/shared/protocol.ts | 当前人数限制均为 20；扩展 120/121 时同步所有衍生边界、消息大小、配置与验证；不得将单节点 fanout 同步扩大到 120 |
| src/client/native/{native-viewer-peer,media-bridge,media-ingress}.ts | 复用原生播放桥接；隔离展示视图 |
| scripts/{app-browser-fanout-gate,app-native-host-gate,app-local-gate,app-media-gate,media-lifecycle-gate}.ts | 扩展现有验证，复用原生 relay 与路由 fixtures |

Piik 的 teacher-hosted 控制器协调路由并保证原子容量预留；客户端自行判断并提出候选偏好，不等同于教师手工固定树。学生优先 PREFERRED，其次 FALLBACK，UNAVAILABLE 不可强制。优先转发的节点耗尽再尝试其他安全节点和教师直连；重试与切换须有界。每个观看者最多一个已提交上游，根可达、无环；暂时的切换重叠不得超出物理限额。质量未知且满足硬限制可归为 FALLBACK。原生单表示测试默认禁用可导致额外编码的 relay derivation。不复用 internal/media/inputroute/relay.go 作为视频转发（它属于输入传输）。禁止 SFU 外部依赖、公共隧道及必需公共 ICE 服务。不可仅隐藏音频与远控界面，须关闭实际调用/协商路径。

### 校园网直接分发及课堂通信（技术预案，未授权复制 GPL 源码）

- [MatrixClass 固定源码](https://github.com/MatrixClass/MatrixClass/tree/26bc370167c767fab344272525252c9268dcf65a)：GPL-3.0。internal/transport/multicast.go 的 BroadcastMulticast、startMulticastReceiver、processIncomingMulticastPacket、sendNACK、serveNACK、sendFallbackToSessions；discovery.go 的 StartBeaconBroadcaster、ListenDiscoveryFiltered；internal/media/capture_windows.go 的 CaptureScreenScaled。参考组播、重传与单发回退设计；项目许可未决，暂不复制其代码。
- [GiaoScreenSharing 固定源码](https://github.com/wangke0809/GiaoScreenSharing/tree/f4f8ac15d5f1641d05ee6534e910bfd2e1e0cb4d)：Apache-2.0，UDP 组播、差分 JPEG；仅作为组播实验对照，非已选生产编码。
- [Veyon PR #1187](https://github.com/veyon/veyon/pull/1187)：未合并，作者报告 56 台有线设备树状转发；中继退出导致子树断开，故不直接采用。
- Piik 的 buildCandidatePlans 可作为教师直连模式候选限制的改造点；实际 120 直连容量和组播兼容性待验证。
- 课堂可靠消息通信优先候选 [Socket.IO](https://github.com/socketio/socket.io)：Server、io.use、connection、emitWithAck、timeout、connectionStateRecovery、disconnect；业务可靠性仍靠持久化 ACK、操作 ID、版本与幂等，不把库的重连当必达保证。
- 自动发现优先候选 [bonjour-service](https://github.com/onlxltd/bonjour-service)：publish、find、unpublishAll、destroy；发现不是认证；手动 IP 保底。
- 安装及测试候选 electron-builder/NSIS、Playwright；版本及适用性待核实。

Electron/CodeMirror 教学基础仍须阶段 A 验收。Piik 已在 P 分支由实施者构建并完成小规模合成媒体和逻辑路由测试，尚无架构负责人独立运行或实际课堂容量验收；其他候选仍待验证。

## 6. P2P 模块集成契约 v1

此为架构负责人提出并已下发的接口边界；参数的完整类型、错误表、事件和状态机由模块交付写入 modules/p2p-media/contracts/，经独立核验后成为可执行契约。不得声称未定义的字段已经冻结。任何破坏性变更须协调两个执行者。

Electron 主进程监督独立辅助进程（建议 uuuclass-p2p.exe），UTF-8 NDJSON 经 stdin/stdout，stdout 仅协议，stderr/独立文件记录诊断。视频不得经 JSON、stdout 或教学数据库。由原生媒体链路处理；提供隔离的本地播放视图/端点，禁止将特权 Electron bridge 暴露给不可信网络内容。关闭模块须清理子进程、端口、设备和连接。

示例请求：
```json
{"version":1,"id":"request-1","method":"module.info","params":{}}
```
成功/失败/事件：
```json
{"version":1,"id":"request-1","ok":true,"result":{}}
{"version":1,"id":"request-1","ok":false,"error":{"code":"ERROR_CODE","message":"Description"}}
{"version":1,"event":"media.state","data":{}}
```

| 公共方法（新适配器 API，不是上游函数） | 行为 |
|---|---|
| module.info | 版本、能力与契约信息 |
| module.shutdown | 资源释放与进程退出 |
| capture.listSources | 教师可选屏幕来源 |
| host.start | opaque classroom ID、capture source、bind config、video profile；返回加入信息 |
| host.stop | 停止该广播 |
| host.authorizeViewer | 签发课堂范围内单参与者媒体授权；详见第 11 节 |
| host.removeViewer | 权威教学会话移除后撤销媒体授权、释放连接、恢复受影响下游；详见第 11 节 |
| viewer.join | 教师 endpoint、opaque classroom ID、media authorization |
| viewer.leave | 退出媒体会话 |
| media.getStatus | 实际连接及播放状态 |
| relay.getStatus | 能力分类、当前上游、下游数量、余量及状态 |
| relay.setPolicy | 转发能力策略及偏好设置 |
| diagnostics.getSnapshot | 诊断、资源及拓扑快照 |

异步事件覆盖 host readiness、viewer connection state、first decoded frame、interruption/recovery、relay capability change、upstream change、recoverable/fatal errors。具体事件命名由 contracts 定义。请求 ID 用于关联确认。媒体授权独立于学号；不传名单、签到、答案、历史或教师业务秘密。最终接口必须可独立启动、测试、关闭，主程序通过适配器而不是直接访问 Go/C++ 内部对象。校园网直接模式未来与 P2P 共享媒体生命周期接口，其额外模式参数在正式集成前确定；当前契约不假装已实现直接模式。

## 7. 验收、集成及证据

- A 与 P 分别独立验收；不能用另一模块进度替代自身缺失。验收范围以产品全部相关需求及实际代码为准。固定 SHA、diff、测试/CI、实际日志、复现命令与原始数据，不仅检查报告。
- P 容量测试 1/10/30/60/100/120 观看者，区分拓扑模拟、真实媒体订阅、物理设备；fanout 先试 2/3，保留真实物理容量。覆盖优先/备用/全部备用/无可用、并发请求、过期偏好、重复、循环拒绝、容量耗尽、节点断线和子树恢复、重新加入、停播、非法报告、授权、丢包/延时、释放资源。记录首帧、CPU/内存、教师及中继流量、恢复时长、画面文字可读性。不得宣称 120 真机已通过。
- C/D 分别验证两种拓扑；校园网真实可达性、组播支持、无线吞吐与延迟须实测。不得用 loopback、第三方报告或模拟替代实地证据。
- A 与 P 的执行者只提交和推送各自授权分支、各自 Draft PR、报告和证据。优先 GitHub 固定链接，生成的大型二进制优先构建产物，不进历史。不得提交真实学生信息和凭据。
- A/P 通过后由 ChatGPT 设计集成分支与契约测试；检查两分支实际差异与依赖，协调适配器、统一安装和生命周期；合并 main、tag、Release 需对应授权。任何尚未验证或阻塞项显式记录，普通修复留在既定步骤。
- 当前不需要继续搜索或申请独立服务器。本文件不是运行结果；P 分支已存在且有实际实现；A/P 尚未最终验收，B/C/D 尚未完成。最新状态见第 10–12 节。

## 8. 2026-11-29 最新所有者决策：身份、容量、网络

### 8.1 身份与名单

- 教师导入无表头 .xlsx，第一行起 A 列学号、B 列姓名；支持文本及常见零填充数字格式的前导零，拒绝已失精度长数字与重复学号，旧 .xls 先转 .xlsx。当前实现使用 ExcelJS 4.4.0；保留原文本/范围名单入口。缺失单元格显式显示学号未知或姓名未知。
- 学号+姓名匹配成功关联名单，失败/缺失均不是拒绝入场理由。独立未知1号、未知2号等保存填报信息、签到、草稿、提交、历史，不覆盖其他已知/未知记录。不设置用户密码，不将匹配冒充强身份认证。
- 未知记录的人工核对/合并留待以后，不是当前缺陷；同一合法会话恢复是当前可靠性要求。使用应用管理的 opaque resume credential，不能凭相同填报姓名学号获取旧记录。凭据与学号分离，失效、重入、撤销、冲突、重启须有明确语义。

### 8.2 120 人活动上限与满员回收

所有者将 106 改为 120 名同时活动学生（教师另计，总计 121）；历史记录不占活动席位。所有业务/协议/测试/界面中的旧容量须同步，不能盲目替换历史测试事实、版本数字或每端 fanout。120 名活动学生不等于历史记录总数上限；名单与作品历史不因自动踢出而删除。

满员时按优先级找未知会话：断线且占用陈旧席位；加入后未发生有效活动；其他长期不活跃者。相同类别选最长不活跃。暂定可配置 5 分钟与短时在场确认（架构策略初值，不是实测指标）；自动轮询和心跳不算有效活动；实际编辑、签到、交卷、明确交互和在场确认算有效活动。保护待保存、正在提交、活跃未知学生；不自动踢名单匹配成功者。连接中的候选须有有界确认机会，最终移除前重新核验；等待确认期间不持有阻塞事务。撤销、释放、准入原子化，防并发超额和重复踢出。无候选则清晰报告满员并允许重试/教师手动释放。保留全部数据与可审查事件；通知被移除学生。恢复旧未知身份仍须遵守活动席位上限。

教学权威层决定准入、活动与淘汰；仅向媒体层发出 transport-independent participant-removal 通知。P 模块不重复实现身份或不活跃策略。媒体授权与课堂 session 映射独立于学号。媒体层负责撤销、释放及下游恢复。

### 8.3 对称型 NAT 与双模式连接

所有者明确要求按教师和学生两端均处于对称型 NAT 的困难网络设计（目前是需求假设，未实测学校每条链路）。同时验证教师→学生、学生→学生；校园网直接分发与 P2P 两条产品路线均保留。内网可达则优先直接 IPv4/IPv6，普通 ICE，再使用已有增强预测（满足前提时），连接失败由现有路由机制有界重选。对称型 NAT 不等于校园内网必然不通；AP 隔离、ACL、信令不可达、随机映射均可能使无外部中继的连接无法建立。不能承诺普遍打洞成功，不引入必需外部 STUN/TURN/信令/隧道/媒体服务器。

Piik 固定版本 NAT 源码：docs/adr/0009-optional-nat-prediction.md、docs/research/nat-traversal.md、internal/app/mediaedge/{punch,punch_sockets,stun,ice_socket}.go、internal/server/config/local.go、internal/app/nativehost/punch.go、internal/app/nativeviewer/punch.go、src/client/native/native-punch.ts。复用 Engine.BeginPunch、PunchPreparation.Prepare/Run、Engine.TakePunchedSocket/ClosePunch、punchSocketArray、querySTUNBinding、punchIceConfig，不重写底层算法。保留鉴权、套接字所有权、取消、超时与释放。P 实际适配器还需验证 local-first/remote-first、重复、失败与 generation 隔离。虚拟 NAT fixtures 不等于真实校园网；顺序与随机端口映射、不可达信令、替代节点路径都需区分测试。

当前 P 实现默认 LAN 本地 STUN，仅观察能到达教师监听端的路径，不能观察教师自身经过出口 NAT 的公网映射。增强预测需三个能在双方 NAT 外观察映射的 STUN 目的地，当前为可选配置，未授权把公共服务变成必需依赖。见 [P NAT 文档](https://github.com/RXY712200/UUUClass/blob/3bcd6e9358dfd05f190b84b908975df2fb8e5d94/modules/p2p-media/docs/NAT.md)。实际采用任何外部服务前须单独明确其必要性与所有者授权。

## 9. 并行协作及执行管理变更

- 既有分支所有权仍是默认隔离手段，但所有者明确：若 Codex/Harness 已产生重合实现，不因为作者或原分工而丢弃成果。独立审查两者实际正确性、性能、安全、可靠性、维护成本、集成代价；选更好者或取长补短，明确迁移与接口。无须打断已有任务；最终统一架构。
- 架构负责人提供明确文件、函数、修改行为、测试断言及范围；不将复杂选型、协议设计和整个系统架构推给低思考等级执行者。优先直接复用成熟开源项目/相干模块，其次修改、提取组合，最后才补写不可复用部分。
- **Harness 不主动设置 Goal，不使用 Do not stop / Complete all work continuously / Continue without intermediate approval 等强制持续语句。** 允许自然停止、报告部分结果与真实阻塞。以有限普通任务、具体修复和完成报告为边界。Codex 提前停止问题按 Codex 自身情况处理，不能将其规则套给 Harness。
- 首轮 Harness 约两小时、近 500 步、约 2.6 亿累计 token（截图中 2.582 亿，其中绝大部分为缓存读取；约 33.2 万输出），执行者自述主要为 gh run watch 高频轮询、重复全套测试/构建、重复 WGC 尝试、未限制日志、重复截图/证据整理，而非无限代码循环。所有者怀疑 Goal 机制异常并停止任务。根因尚未独立诊断，不能宣称已证实是 Harness bug。
- 后续 Harness 使用针对性测试、限制日志大小、不重复下载 SDK、不为文档改动重编译，不用 gh run watch/持续轮询；最终一轮相关验证，CI 未结束提供链接后自然完成。普通运行不需要等待所有验收条件最终满足。
- Codex 五小时使用限制已触发，当前不能依赖其及时交付；所有者决定 Harness 按需继续已有 P 模块整改，项目不因 Codex 暂时不可用而整体停滞。尚无授权据此擅改 Codex 分支；若需接管其他工作，先明确边界与当前源码。两个工作区实际运行状态由所有者/执行者确认，远端未更新不代表本地未做工作。

## 10. A 阶段最新独立审查与接续任务

固定审查提交：[021f0e2d69b41d6800cd02068f0dd4a0f8d96c12](https://github.com/RXY712200/UUUClass/tree/021f0e2d69b41d6800cd02068f0dd4a0f8d96c12)，[Draft PR #1](https://github.com/RXY712200/UUUClass/pull/1)，[Windows CI 46163388517](https://github.com/RXY712200/UUUClass/actions/runs/46163388517) 在第二轮审查中核实成功并对应该 SHA。当前判断 FAIL/未最终验收，主体功能完成，非重启阶段。

已核查实际 Electron/CodeMirror/ExcelJS 实现、teacher-workbench/LiveCodes/Popcode/签到应用有限源码比较、中文界面、Excel 导入、已知/未知匹配、19 项测试报告、Windows 便携构建与启动/Excel 导入、106 个实际 320×180 缩略图（旧容量；由 teacher API 注入 106 份提交，不是独立联网设备）。原 F01–F12 多数已显著修复。架构负责人未亲自运行 exe，报告及 CI 不是独立运行结果。见 [REPORT.md](https://github.com/RXY712200/UUUClass/blob/021f0e2d69b41d6800cd02068f0dd4a0f8d96c12/REPORT.md)、desktop-smoke.cjs、security.test.cjs、roster.test.cjs、evidence/final-local。

剩余已下达完整收尾任务（F13–F20 + 120 人），Codex 受额度限制，远端是否已更新以最新 PR 为准：

| ID | 文件/函数及行为 |
|---|---|
| F13 | domain.cjs Classroom.perform() 的 join/joinUnknown；gateway/main/ui：120 活动会话，已知未知共同计数，按 §8.2 进行满员回收、确认、原子准入、教师通知、保留历史、媒体移除事件；幂等重入不新增占用 |
| F14 | gateway.cjs Gateway.command/studentView/release：每次验证当前 classroom/session token；撤销旧 binding，旧窗口不可读取替换会话私有草稿或执行操作，也不能关闭新会话 |
| F15 | ui.js studentKeys/studentLabel 复用；未知会话管理及手动释放，名单数/历史未知数/活动已知与未知/总活动/余量独立；签到、交卷分母语义准确 |
| F16 | domain.cjs Classroom.perform roster/importRoster：c.roster 与 c.students 一致，切换名单清理过期姓名映射，历史归属不变；保留长 ID/前导零 |
| F17 | ui.js correctionSource 在空白、示例、普通新题、换课堂时清理，题库加载恢复自身来源；domain 校验真实不可变提交来源，匿名展示、原稿不变 |
| F18 | thumbnails.cjs Thumbnails.get：按课堂/练习/学生的不可变作品键共享 pending Promise，完成或失败移除；有界渲染时间/队列/缓存及窗口清理，旧历史记录不因缓存而删除 |
| F19 | domain/main/gateway/ui：已有 Classroom.recovered 暴露教师中文提示，明确可能丢失近期记录；保留 corrupt evidence |
| F20 | domain/gateway/ui：应用管理 opaque resume credential（非用户密码）绑定课堂和未知记录，重启恢复、撤销、错误/重复/并发/满员/淘汰后重入；不得凭相同姓名学号继承旧记录 |

还需检查练习切换/异步保存/排队提交竞态、权威截止时未同步内容、指定签到轮次、结束/新课堂、教师控制状态、预览隔离、历史归属等全产品相关缺陷。要求 120 已知/未知/混合活动会话、121st 拒绝、回收候选/保护/在场确认/并发/恢复/历史数据测试，真实 Electron 120 提交与 120 缩略图、Windows CI、便携包启动和 Excel 导入；报告精确 SHA、真实证据和限制。不要求 120 台实际网络设备在 A 阶段完成。不重写教学主程序、不启动网络媒体工作。人工未知记录合并仍推迟。PR #1 不合并，等待独立审查。

## 11. P 阶段最新独立审查与接续任务

### 11.1 已交付版本及证据

- [Draft PR #2](https://github.com/RXY712200/UUUClass/pull/2)，module/p2p-media 从初始 main 4bee7f5 分出，未修改 Codex 分支。
- 第一轮 [0d3d7fe90017a7cdedd9675f226da4e221612c26](https://github.com/RXY712200/UUUClass/tree/0d3d7fe90017a7cdedd9675f226da4e221612c26/modules/p2p-media) FAIL。1,333 文件/306,822 新增行主要为 vendored Piik，不是全新原创；构建 piik-capture.exe 与 uuuclass-p2p.exe，原生 RTP，NDJSON、中文隔离展示、Electron 示例、小规模合成 loopback。三查看者媒体接收约 1.28 秒，另一次意外中继进程退出恢复约 3.007 秒（不是端到端延迟）；106 旧规模仅模拟/准入。
- 第二轮 [3bcd6e9358dfd05f190b84b908975df2fb8e5d94](https://github.com/RXY712200/UUUClass/tree/3bcd6e9358dfd05f190b84b908975df2fb8e5d94/modules/p2p-media) FAIL/局部整改。1 个新增提交、62 文件。报告记录最终本地 suite 通过、120 逻辑路由/准入及 121st 拒绝、离开后补位、98 TS 契约测试、11 NDJSON 请求/响应、1/3 真实 loopback 合成媒体、进程失败恢复、授权移除 smoke、虚拟 NAT。最终可执行 SHA-256 46ebb696bab1f4174eaf629d3b64302b8c7e6d7edfcf83f4f5031a53baaa2572 为实施者报告，未独立校验二进制。 [本地记录](https://github.com/RXY712200/UUUClass/blob/3bcd6e9358dfd05f190b84b908975df2fb8e5d94/modules/p2p-media/evidence/tests/test-20261128T173533Z.log)，[限制](https://github.com/RXY712200/UUUClass/blob/3bcd6e9358dfd05f190b84b908975df2fb8e5d94/modules/p2p-media/docs/LIMITATIONS.md)，[CI 46171646777](https://github.com/RXY712200/UUUClass/actions/runs/46171646777) 第二轮审查时 in_progress，不能宣称绿。无 120 真设备、无真实校园 NAT、无 120 解码媒体压力证据。

### 11.2 已修与剩余问题

P-F01 容量饱和不再使健康中继 existing children 无效，AcceptingNewChildren 单独表达新准入；P-F02/F03 能力完整状态比较，成功发送后更新，ACK 分离及退避；基本通过静态审查，仍需实际回归。
P-F04 分离 signaling/transport/encoded/decoder/firstFrame/interruption，仍有旧回调归属风险（F12）。
P-F05 120/121 逻辑容量已实现；物理端 fanout 当前原生 2–3、协议 20，不能扩大为 120。
P-F06 host.authorizeViewer + host.removeViewer 已实现，叶移除/重复/容量回收/撤销与重新签发有证据，但唯一会话与强制中继恢复未通过（F10/F11）。
P-F07 per-participant token 校验为可选，默认 requireParticipantAuthorization=false，产品集成必须开启；明文 HTTP 仍默认，TLS/WSS 证书信任引导未实现。后续需明确 LAN-IP 证书或可验证 pin bootstrap，不能关闭 TLS 校验、不能要求用户手动装证书作为最终常规流程；不自行发明密码协议。课堂身份不作为密码系统，不等于允许泄露传输凭据。
P-F08 host/relay punch local-first 与 remote-first 已修改，但现有 punch_test.go 仅测试 readiness helper，非完整异步握手测试。保留进一步实证缺口。
P-F09 WGC capture-item-display/window 返回 0x80070005，source/encoder probe 和 native build 已成功；真实桌面采集没有成功。错误原因尚需交互式桌面定位，不将推断的会话权限原因当成已证明。不要重复相同失败尝试或绕过系统安全；后续交互 Windows 验证并测实际 1080p 文字清晰度、编码、CPU/GPU、码率、流量。

### 11.3 已给出的本轮有限整改任务（P-F10–P-F12）

从 3bcd6e9358dfd05f190b84b908975df2fb8e5d94 继续现有分支及 PR #2；不重建、不换底座、不设置 Goal。是否已经发给 Harness/实际在执行由所有者确认，不假设。

- P-F10 唯一授权会话：adapter/internal/module/{authorization,viewer,host}.go 与 upstream/piik/internal/server/signal/server.go。当前每进程 random clientID，可复用同 participantID+token；RemoveViewer() 只处理首个匹配即返回。利用现有 Piik replacement/rejection 与 room admission 机制确保每课堂每授权 participant 至多一个活动媒体会话；撤销全部残余匹配会话，合法授权重连与过期会话隔离，重复 token 并发、移除、重新授权测试。关注认证和撤销的原子边界。
- P-F11 强制移除中继：tests/authorization_smoke.py 的 status() 返回 NDJSON envelope，但 recovered 判断直接读 viewer/state，需先验证 ok 并取 result。测试本身未以 recovered 为通过条件；同时原始 [authorization.json](https://github.com/RXY712200/UUUClass/blob/3bcd6e9358dfd05f190b84b908975df2fb8e5d94/modules/p2p-media/evidence/media/authorization.json) 确有 route exhausted、encodedMediaReceived=false，不能只修断言。对照普通进程退出成功的 lifecycle，检查 upstream/piik/internal/server/signal/{server,router}.go、route/controller.go、adapter host/viewer：RemoveViewer、DisconnectSession、ConfirmDeparture、InvalidateEdge、边/容量预留与候选机会清理。确定有可达备选路径和容量时必须恢复；确实无容量/无路径时有界明确失败；不强行超限。测试实际拓扑及强制移除，断言新连接收到媒体；另测不可恢复。不是重写路由引擎。
- P-F12 播放 generation：adapter/internal/module/{presentation_media,viewer,presentation}.go 的 PresentationFirstFrame/PresentationState 验证当前 presentation connection 与活动媒体 generation，拒绝 retired/stale callback；不要混淆 upstream connection 与 local presentation connection ID 空间。测试延迟旧首帧、decoder-ready、interruption/recovery、当前事件及切换上游。保持 encoded receipt 与实际播放分离。

仅执行针对性测试，提交并推送，同 PR #2，报告精确 SHA、测试、未完成项、CI URL；不连续轮询、不重下 SDK、不重试已知 WGC 错误、不在此有限任务扩展 TLS、校园真实测试、课堂业务。允许正常结束。三个问题中 F10/F12 来源静态推断，F11 有实际失败记录。审查员未独立运行二进制。后续不得把此清单当产品全部验收范围。

### 11.4 实际模块契约与集成要求

以 [module-v1.md](https://github.com/RXY712200/UUUClass/blob/3bcd6e9358dfd05f190b84b908975df2fb8e5d94/modules/p2p-media/contracts/module-v1.md)、同目录 module-v1.schema.json、examples/electron/main.mjs 为已提交的实现依据，但仍非最终冻结接口。host.start.requireParticipantAuthorization 在产品必须启用。host.authorizeViewer 接收 opaque participantId，返回 participantToken；viewer.join 携带 opaque participantId/participantToken 与 room endpoint/grant 等；host.removeViewer 接收 participantId、reason，应幂等、撤销授权、回收会话并恢复下游；实际 response/event 以源码契约为准。不得把 student ID 填为 participantId。教学会话撤销与媒体撤销须有明确映射、重复与乱序处理、失败诊断及补偿；媒体故障不阻塞教学数据可靠性。新增 host.viewerRemoved 等事件与实际播放状态需统一验证。产品不应暴露合成 source 或无授权测试模式作为普通课堂入口。

## 12. 接续窗口工作顺序（不要重启项目）

1. 首先读取本文件、原始 PROJECT_HANDOFF.md、实时远端 main/两个分支、PR #1/#2 及最新 CI；固定待审查 SHA。此前报告/审查只能证明相应固定版本。
2. 当前 A 继续 F13–F20（含 120 与未知会话回收）；Codex 额度限制，等待新交付但不阻塞其他独立工作。当前 P 已到 972ff57，P-F11 已取得真实恢复证据，结束重复专项整改，剩余可靠性与正式验收见第 13 节；不盲目发送旧指令或再次完整 P.1–P.6。
3. 对两分支所有可能重合的实现按实际证据择优或组合，不机械按作者取舍，不擅改另一分支。确认剩余接口、运行时依赖、授权、构建产物、状态机。分别独立审查后再决定集成；不未经所有者授权合并 main。
4. B 的原生媒体基础可复用 P，但真实 WGC、实际编码质量与 Electron 接入尚未验收；C.1 课堂业务通信、C.2 自动发现/手动 IP、C.3 校园直接分发均未下达正式实施任务，仍需架构负责人给出函数级方案；C.4–C.5 复用 P；C.6 两种拓扑及业务联测。TLS/WSS、真实校园连接、物理采集、120 实际媒体及性能、完整安装/交付依各自阶段验证，不能以模拟/报告掩盖。D 尚未启动。
5. 保留既定 A/B/C/D/P 步骤数；不因为修 bug 新建阶段。技术研究、真实测试、产品功能各自明确边界。不要再搜索免费/收费独立服务器。
6. 每次任务结束提供英文工程报告、固定 GitHub 链接和证据；架构负责人中文审查，区分已确认、推断、未验证、真实阻塞。重大需求与新验收状态同步本规划，历史版本靠 Git 固定 SHA 回溯。

本次文档更新是阶段接续记录，不是代码修复、独立执行测试或发布授权。上传前远端观察：main 863b283972916cfb02b85a637b7b9dcf19a0f512，A 021f0e2d69b41d6800cd02068f0dd4a0f8d96c12，P 3bcd6e9358dfd05f190b84b908975df2fb8e5d94，两个 PR 均未合并。后续以实时远端为准。

## 13. P 模块后续三轮整改与最新接续状态（2026-11-29 北京时间）

本节覆盖 §11.3 的旧任务状态；保留旧问题及历史审查用于追溯，不代表仍须重发原指令。

- [ce2641b1de27877fc29acd8a1dd286be778a0ed4](https://github.com/RXY712200/UUUClass/commit/ce2641b1de27877fc29acd8a1dd286be778a0ed4)：17 文件。P-F10 已增加 SESSION_IN_USE、扫描全部匹配会话撤销；P-F12 已检查 presentation connection/upstream/revision/readiness 并增加 isolation test，主体通过静态审查。P-F11 FAIL，实际进程退出后 45.028 秒未恢复，三名剩余学生无媒体；[失败记录](https://github.com/RXY712200/UUUClass/blob/ce2641b1de27877fc29acd8a1dd286be778a0ed4/modules/p2p-media/evidence/media/relay-failure.json)。
- [32c75c3ab69c79bdcbc05a2362edbd42529f6874](https://github.com/RXY712200/UUUClass/commit/32c75c3ab69c79bdcbc05a2362edbd42529f6874)：4 文件。按 RouteUpdateActiveMessage.Assignment.ChildPeerIDs 清理旧连接、过滤 Current() 为 false 的事件、清理重复准备边、处理部分 closed 事件；修正 smoke 目标选择。实施者报告连续三次失败，但该提交未更新相应原始失败证据，不能独立确认三次记录。
- [972ff57b29e0dbded47824dd0fb4fff38ca32b03](https://github.com/RXY712200/UUUClass/commit/972ff57b29e0dbded47824dd0fb4fff38ca32b03)：11 文件，viewer.go +112/-27。架构负责人在上轮实际源码发现：Viewer.runNativeEvents 仅通过 childEdge 转发本地 ICE，丢失上游 receiver 的本地候选；handlePeerSignal 将下游候选交给 AddReceiverCandidate 而非 AddCandidate；旧 upstreamConn 非空时新候选缓存不正确；并发 offer 缺少代际保护。精确指令后 Harness 使用 V4 Pro High 完成相应修改。候选双向传递已修，实际恢复成功。模型与指令同时变化，不能单独归因模型能力。所有者没有要求恢复 Goal，仍使用有限普通任务。

### 13.1 已核验的恢复证据

固定 972ff57：
- [relay-failure.json](https://github.com/RXY712200/UUUClass/blob/972ff57b29e0dbded47824dd0fb4fff38ca32b03/modules/p2p-media/evidence/media/relay-failure.json)：实际四个 viewer 进程，原中继接收教师媒体并给三个学生转发；退出后新中继接收教师媒体并给剩余两人转发，三个剩余学生均为 media-received、encodedMediaReceived=true、无 lastError；恢复约 21.019 秒。不是物理设备实测，不是端到端画面延迟。
- [authorization.json](https://github.com/RXY712200/UUUClass/blob/972ff57b29e0dbded47824dd0fb4fff38ca32b03/modules/p2p-media/evidence/media/authorization.json)：教师主动移除中继后 recovered=true，两名剩余学生恢复编码媒体；重复授权拒绝、撤销、重新签发有记录。
- [test-20261128T182908Z.log](https://github.com/RXY712200/UUUClass/blob/972ff57b29e0dbded47824dd0fb4fff38ca32b03/modules/p2p-media/evidence/tests/test-20261128T182908Z.log)：本地综合测试最终 passed=true，98 TS 测试通过，NAT stable-receiver-drift4 首次失败、一次重试通过，不是所有测试首次全绿。实施者报告 3/3 专项恢复成功，远端原始数据支持至少一次真实恢复，未独立运行二进制或核对三次独立原始记录。
- [CI 46176522799](https://github.com/RXY712200/UUUClass/actions/runs/46176522799)：本次同步前仍 in_progress，精确 head 972ff57；未宣称成功。PR #2 draft 未合并。

### 13.2 验收边界与剩余可靠性问题

P-F11 核心故障已有成功修复证据，暂时结束反复专项整改，不能将整个 P 模块宣布 PASS。保留 P-F10/F12 修复和 P-F01–09 已有成果。最终可靠性门禁至少检查：每连接独立 parent/child 身份与操作 token（当前仍使用部分全局 parentPeerID）；异步 prepare/offer/answer/candidate/first-packet/failure/commit 的乱序、重复、旧回调、当前 generation；候选队列上限及清理，AddReceiverCandidate/AddCandidate 在对象不存在时可能返回 nil，不能把 nil 当实际应用成功；接收器和边资源实际释放；原有健康转发不中断；可恢复与真正耗尽场景区分；授权撤销与信令关闭时清理；旧连接回调不污染状态。新增 candidate_dispatch_test.go 主要分类验证，尚非完整异步回归。上述为审查风险/待验证项，不宣称已证实全部触发。21 秒恢复偏长，先保留事实，后续按实际课堂测量再优化，不为单一数字扩大范围。

真实 WGC capture 0x80070005、TLS/WSS 信任引导、实际校园网双端对称 NAT、120 真设备/媒体容量、文字清晰度、资源流量、直接分发和集成仍未完成。保持零独立服务器、无必需公共基础设施、双模式约束。P 后续最终验收不重复 P.1–P.6；以现有代码为基础。当前 A 远端仍 021f0e2，F13–F20 未收到新交付，不能宣称 Codex 本地任务完成。两条分支均未合并。继续顺序按 §12，利用独立工作推进而不擅改 A 分支。

本次同步前 main d329163978cf5b51ec296524ed597382efdd044b；P 972ff57b29e0dbded47824dd0fb4fff38ca32b03；A 021f0e2d69b41d6800cd02068f0dd4a0f8d96c12。

## 14. C.1 课堂业务通信基础模块 — 下一项独立施工

架构负责人决策（所有者要求继续开发）：Codex A 的 F13–F20 尚无新远端成果，P-F11 已取得成功证据，故先推进不依赖 A 最终实现的 C.1 通信基础；不是 P 整体通过或 A 验收。C.1 完整验收必须在真实教学权威层接入并验证持久化语义后进行。只交付独立模块和接入契约，不重写教学主程序，不在旧 Gateway 缺陷上建立产品依赖。以下为本次 Harness 的英文有限任务；未确认实施者已开始。

### C.1 implementation assignment

**Scope:** create a separate worktree/clone and branch `module/classroom-transport` from current remote main, preserving the active A and P branches. Implement only `modules/classroom-transport/` (a dedicated CI workflow may be added if necessary). Open a separate draft PR to main. Do not merge, tag, release, edit root application dependencies, or modify planning/handoff files. Read the current roadmap and original handoff. Do not restart previous stages.

**Upstream:** use npm packages socket.io and socket.io-client at exactly 4.8.4, with a committed lockfile. Server source tag socket.io@4.8.4 resolves to c239eb5d8945cee40a696a26e4aca00016f9565f; client tag socket.io-client@4.8.4 resolves to 11a6f561a757264c3231c3383c4cdbf37bcf52de in https://github.com/socketio/socket.io. MIT root LICENSE inspected. Retain license/notices and verify dependencies. Use the library rather than copying its networking implementation.

Source-level reuse: packages/socket.io/lib/index.ts Server, attach(), use(), close(); packages/socket.io/lib/socket.ts emitWithAck(), timeout(), disconnect(); packages/socket.io-client/lib/socket.ts connect(), emitWithAck(), timeout(), disconnect(), existing reconnect and queued acknowledgement machinery. Docs: https://socket.io/docs/v4/delivery-guarantees/ and https://socket.io/docs/v4/connection-state-recovery/ . Socket.IO ordered delivery and retry are not durable application commits. Use a single classroom-local authority. No Redis, cloud, public relay, external discovery or server requirement. Prefer explicit application resync after reconnect; if using connectionStateRecovery, do not skip authentication middleware and never substitute socket recovery for authoritative session validation.

**Existing A interface (read-only reference, not accepted final code):** https://github.com/RXY712200/UUUClass/tree/021f0e2d69b41d6800cd02068f0dd4a0f8d96c12 ; gateway.cjs Gateway.command(role, client, op, args), studentView(), release(); main.cjs ipcMain.handle("command") and local roles Map; domain.cjs Classroom.act(). Actual A is being corrected; do not import that fixed revision into production. Provide an injected authority interface and documented thin future Gateway mapping, not a second Classroom, roster, exercise engine, attendance engine, eviction policy or production database.

**Transport contract v1 (proposed for this implementation):**
- teacher-local `createClassroomTransportServer({server, authority, limits})` attaches Socket.IO to an explicitly supplied local HTTP(S) server. Local teacher calls stay in the privileged main process; never expose teacher command over student socket. Student client `createClassroomTransportClient({endpoint, credentialStore, ...})`. These are new module APIs, not upstream names. Document start/stop, error codes, close ownership, configuration and callbacks.
- Authentication: transport connection and classroom admission are separate. A newly connected client can only request join or resume via the authority. Socket.IO middleware validates transport metadata, version and supplied reconnect credential where appropriate; authority validates actual classroom/session. Do not require roster match or a user password to join. After admission, use opaque classroom/session/participant identities and app-managed credentials, not student ID, socket.id, IP or claimed role. The authority enforces 120 active students, unknown recovery/eviction and revocation; network connection limits must not silently block recovery or count unauthenticated sockets as admitted students. Never let clients select their role or identity via arbitrary args. Validate authoritative session on every command and resync; prevent stale binding, replay and revoked session access. Never expose teacher state, other students' private drafts/submissions, room credentials or secrets.
- Versioned events: `classroom:join` (initial claim or resume, requestId/operationId), `classroom:command` ({version:1, requestId, operationId, classroomId, expectedRevision where applicable, operation, args}), `classroom:sync` (current authorized state or explicit expired/revoked/rejoin status), `classroom:changed` (notification of newer authoritative revision, no private full-state broadcast). ACK envelope {version:1, requestId, ok, result, revision} or {version:1, requestId, ok:false, error:{code,message}, revision if available}. Allowed student operations state/confirm/draft/submit; join is a dedicated admission path. Bind classroom and session server-side; do not trust payload student identity. Operation-specific validation and payload bounds; allow code strings of legitimate configured size. Unknown operation/version, malformed requests, stale context and authorization failures get bounded explicit errors. Never include secret credential in logs.
- Separate requestId (attempt correlation) from stable operationId (logical mutation). Timeout/disconnect does not mean failure to commit. On retry, reuse operationId and identical payload; authority returns prior committed result or explicit conflict for different content. Serialize actual mutations through the teacher authority. ACK successful mutation only after authority confirms durable commit; no ack-before-save. Persist operation receipt and business mutation atomically in the real authority later. Do not implement an independent production receipt store that can diverge from domain persistence. The module may provide a clearly labeled test-only durable fixture with atomic mutation+receipt for regression tests, demonstrating correct behavior after simulated restart; document that production durability depends on A integration.
- Draft/submission commands carry explicit exercise ID and draft version; confirmations explicit attendance round. Reconnect sync gives authoritative deadline/current exercise, prior confirmed version, pending-operation outcomes. Do not silently replay stale drafts into another exercise or count heartbeat as attendance/activity. Maintain unsynced/outcome-unknown state in client, bounded pending queue, retry policy, coalescing only for safe drafts, no coalescing distinct submit/confirm operations. No automatic resubmit as new logical mutation. Offline pending payload persistence belongs to the injected client storage adapter; provide test fixture, not another production UI or database.
- Security: production-capable API accepts preconfigured HTTPS server and verifies TLS by default. Test with loopback HTTP only via explicit test option, plus HTTPS with test CA and rejection of wrong/untrusted certificate. Do not disable TLS checks. No automatic certificate installation or trust-all. Secure LAN trust bootstrap and discovery handshake remain explicit B/C/D integration work; no claim that localhost tests settle deployment trust. Never expose remote teacher commands or privileged Electron APIs. Keep networking in Node/Electron main, renderer untrusted. Rate/size/session limits and lifecycle cleanup, bounded handshake/ACK timeouts, no resource leaks on start/stop. Document limits and reasonable initial values as configurable, not established performance targets.
- Expose teacher-local authority subscription for classroom-change and participant removal; transport disconnect is not necessarily authority eviction; distinguish disconnect, explicit leave, revoked session and reconnect. Define removal notification as opaque participant/session id plus reason and revision, for later P host.removeViewer mapping. Do not call P module in C.1. No video over Socket.IO, no screen capture or P changes.

**Focused verification:** actual Socket.IO server/client over loopback, not only mocked calls. 120 authorized logical network clients (not physical devices) with isolated identities; 121st admission result provided by fixture authority, join after release, unknown admitted/resume fixture, duplicate token/client and revocation, student isolation/teacher-operation denial, malformed/oversize payloads, reconnect and state sync, ack lost after commit followed by duplicate retry, same operationId different payload conflict, restart durable fixture dedup, stale exercise/deadline/round rejection, disconnect during pending submit, session replacement and old-session denial, bounded cleanup of timers/sockets/listeners, HTTPS validation and wrong cert rejection. Record exact scope of fixture vs production, measured client count/time/resources only if actually measured. Demonstrate a concise mock-authority integration example and a separate actual source mapping to A Gateway; do not claim A's pending F13–F20 are fixed. Use node:test and locked dependencies; produce README, protocol schema, integration notes, evidence and English report. One relevant final validation pass, push exact revision, provide CI URL if applicable, no waiting loop. This is an ordinary bounded task, no persistent Goal, no forced continuation, no unrelated full-suite reruns. Report blockers and finish normally.

**Acceptance boundary:** a standalone transport foundation may be accepted independently; C.1 production completion still requires the real A authority's durable mutation/receipt, session security, 120 capacity, privacy and actual teacher/student integration. C.2 discovery, C.3 direct media, TLS trust bootstrap and other stages remain outside this task.

## 15. 最新所有者决策、C.1 审查、P 双实现择优集成（2026-11-29 北京时间）

### 15.1 最新所有者决策

正式产品名为 `uuu-class`（小写与连字符）。仓库实际名称仍 RXY712200/UUUClass，尚未改名；不破坏历史固定链接或擅改其他施工分支。各自模块下一次修改采用正式产品名，统一安装包/可执行命名及兼容迁移在集成阶段确定。项目新写代码许可证未获授权，不擅自指定 MIT；保留各上游许可与声明。

所有者最新明确考虑三条独立媒体路线：P2P/打洞、校园网直接分发、服务器中转。覆盖此前仅两条路线的产品构想；并不构成购买、部署或依赖外部公共服务器的授权。自托管/校方服务器可行性及协议设计待专门决策，现有本地运行模式不能依赖服务器路线。校园网专项由另一 ChatGPT 窗口组织实地测试，只交付网络证据，不修改产品架构/源码。此前按三路线均可成功假设提出 1080p 下 P2P 理想30/稳定20/正常最低10 FPS，校园网和服务器理想60/稳定30/正常最低15 FPS；是建议实验目标，不是已测或所有者正式冻结门槛，不能仅按拓扑保证帧率。

### 15.2 C.1 状态

[PR #3](https://github.com/RXY712200/UUUClass/pull/3) 首轮 2fb1c529046fc97a59fe27732c7e65107386339e，20文件、13项统计实际12具名测试+fixture。审查 C1-F01–F11：非持久化成功ACK、全局去重/绕过权威验证、缺学号姓名、重复准入、未确认操作丢弃、重连、白名单、协议/资源限制、测试不符、未授权MIT。第二轮 [597b4e5c5106471bb741d27a748c35d6c2ffcd08](https://github.com/RXY712200/UUUClass/tree/597b4e5c5106471bb741d27a748c35d6c2ffcd08/modules/classroom-transport) 已修正大部分，18具名测试报告通过，仍 FAIL 局部整改。无 CI；未独立运行。已下发有限收尾任务：authority.admitJoin 必须接收安全绑定的稳定准入 operationId（当前未传）；丢失 join ACK 跨连接幂等、并发不同加入冲突、撤销/断开异步准入清理、凭据绑定课堂；pending store 绑定课堂/参与者/操作、不可变载荷、并发不覆盖、未知提交结果保留；resumeAndSync 在完成同步和必要协调前不得 ready；拒绝过期 ACK/snapshot；权威 fixture 先身份验证再查已提交回执、再检查当前 revision，合法恢复不重复提交，读操作不改变 revision；按实际 operation 判定 readOnly，sync/ACK/event schema 与真实消息对齐，未授权连接与响应限制、HTTP 仅显式 loopback 测试、TLS 不可绕过；真实断开恢复、丢 ACK 后重试与实际 mutation counts。当前测试 reconnect sync 仅调用 resync，pending test 在断开后清空 pending 并未真正恢复。不得重复已完成修复或替代 A 权威层。教学 A 尚无新远端提交。

### 15.3 P 两个固定版本的独立对比

- Harness [PR #2 / 972ff57b29e0dbded47824dd0fb4fff38ca32b03](https://github.com/RXY712200/UUUClass/pull/2)，Windows [CI 46176522799](https://github.com/RXY712200/UUUClass/actions/runs/46176522799) 已核实 completed/success，对应该 SHA；保留 §13 的真实多进程编码媒体恢复、教师强制移除、契约及 Electron 示例证据。无真实 WGC/120设备/校园验收。
- Codex [PR #4 / 6238c9d65e97ffa25e668260dd9da75bb95cf446](https://github.com/RXY712200/UUUClass/pull/4)，分支 module/p2p-media-codex，源开发基线 863b2839，PR当前 base main 03f4d8e。已独立核实 1266 模块文件、未合并；[REVIEW.md](https://github.com/RXY712200/UUUClass/blob/6238c9d65e97ffa25e668260dd9da75bb95cf446/modules/p2p-media/evidence/REVIEW.md)、go-race.txt 四包通过、protocol.txt 49通过、typecheck.txt 无错误。两个树均未截断，模块文件 Harness 1343 / Codex1266，共同且同 blob 1226，同路径不同 blob 20，Harness独有97，Codex独有20。没有独立执行测试。
- Codex runtime.go trustedClient/startHost、peer.go HTTPS/WSS 客户端：复用 Piik tlsconfig.SelfSigned(address)、明确本地IP、证书PEM、系统信任池追加教师证书、TLS>=1.2、保留主机名验证。实际初始证书来源认证尚未解决；追加证书不等于精确证书 pin。Harness 当前 teacher_server.go 为 HTTP/tcp4，signal.go 需接入可信 HTTPClient。TLS 选择性复用 Codex，不照搬其整个 Runtime 或第二套 API。
- Codex peer.go connection(id,parent,child,revision,inbound,active,ready,receiving,pending,source,punch)、peerWork/loop、accept/activate/routeFailed/closeConnection：连接独立 peer identity，信令校验 sender 与 connection owner，串行化状态转换的设计比 Harness 部分全局 parentPeerID/并发 goroutine 更明确；但 prepare 清理所有同方向非active边、未知连接信令直接丢弃、commit后 CloseReceiver 连带下游、旧revision/代际以及 ICE restart 等仍须审查，不能整套替换已有真实恢复实现。
- Codex room/uuuclass.go、signal/uuuclass.go 将授权与移除放在既有 room/store 与 signaling mutex 下，RemoveModuleViewer 先撤销 admission，再按 EdgeGuard invalidation、revokeGrantViewers、事件处理；可参考其权威线性化与保护，不直接替换 Harness 授权机制；Codex 新指定 participantID 必须先存在的语义与现有教学 opaque ID 映射不一致，需保持现有已定义契约。不得未经实测宣称 Codex 真实中继恢复通过。
- Codex route/uuuclass.go SetRelayPolicy/policyCapacity/moduleRelayPriority/parentPreference 与 candidates.go 排序、route/uuuclass_test.go 等值得吸收其 session-scoped policy、UNAVAILABLE 不被后续容量更新恢复、过期会话隔离测试；不能因饱和把健康转发误标 UNAVAILABLE，不能机械引入其 host priority=2 或导致既有可行路线/未尝试候选饥饿。Harness 已有能力分类和容量 ACK 等，统一唯一 policy wire contract，不并存两个路由控制方案。
- 选择：Harness 作为集成底座；Codex 提供可复用的 TLS、安全授权/策略、connection ownership 设计与回归测试。两者都尚未整体验收。以下委托 Codex 做单一有限集成任务，不继续独立重复开发另一整套P模块。保留两份原始PR作为证据；不合并main、不覆盖Harness/Codex分支。

### 15.4 P integration assignment (Codex)

Create a fresh isolated worktree and branch `module/p2p-media-integration` from Harness 972ff57b29e0dbded47824dd0fb4fff38ca32b03. Use Codex 6238c9d65e97ffa25e668260dd9da75bb95cf446 as a read-only source donor. Preserve both source branches and draft PRs #2/#4. Open a new draft PR to main. Do not merge either full vendor tree or replace the working Harness adapter. Keep the existing module-v1 NDJSON contract and media status semantics; extend only explicitly documented optional fields where necessary. New code uses product name uuu-class; existing filenames/contract compatibility remain until coordinated migration.

1. Compare actual blobs and upstream modifications, record a file/function-level selection manifest (retain, port, adapt, reject, rationale). Reuse upstream Piik, not a second routing implementation. No parallel production adapters. Preserve all working Harness P-F01–12 fixes, real encoded-media recovery, capability reporting, presentation isolation, schemas, examples, test/evidence and provenance.
2. Port Codex TLS primitives from internal/uuuclass/runtime.go (trustedClient, startHost) and peer.go to Harness adapter/internal/module/teacher_server.go, signal.go, host/viewer/types and contracts. Production HTTPS/WSS with verified certificate and hostname/IP SAN, TLS >=1.2 on server and client; no InsecureSkipVerify, trust-all or permanent test-key use. Require authenticated teacher certificate material from the future teaching admission channel; do not make an unauthenticated certificate download a trust decision. Preserve explicit test-only synthetic/loopback mode, ensure clear failure when required trust absent, document bootstrap as not yet integrated. Keep private key/host credentials local; never expose in student status or logs. Test trusted cert, wrong cert, wrong endpoint/hostname, unauthorized grant, revoke/re-authorize, restart. Respect local interface binding and existing STUN/NAT configuration; do not add external infrastructure.
3. Review and selectively port Codex room/uuuclass.go, signal/uuuclass.go authorization/removal synchronization and regression tests. Preserve Harness externally supplied opaque participantId and existing valid join/removal/renewal semantics. One authoritative room/participant/session owner; stale or revoked sessions cannot use old grants. Ensure removal and actual live subtree repair survive; do not copy incompatible room/admission APIs wholesale. Audit inherited audio, microphone, remote-control and extra server routes; enforce module-specific gating where exposed, not just hide UI.
4. Review Codex internal/server/route/uuuclass.go, candidates.go, route/uuuclass_test.go and session policy handling; selectively port tested invariants into Harness's existing relay policy path. Preserve hard eligibility, source reachability, acyclicity, capacities, bounded overlap/retries, healthy existing children, and preferred/fallback ordering. Saturation prevents new children, not an automatic removal of healthy children. Stale session cannot alter policy, genuine UNAVAILABLE cannot be accidentally enabled by later reports; legitimate new session and recovery can restore eligibility. Do not increase fanout to 120. Maintain one Go/TS protocol path.
5. Adapt the useful connection-specific ownership/serialized transitions from Codex internal/uuuclass/peer.go (connection, peerWork, loop, accept, activate, closeConnection, routeFailed) into Harness host/viewer/signal. Use existing Piik route-transition.ts semantics for planned/active token and exact connection owner. Keep known-good P-F11 bidirectional ICE dispatch, candidate buffering and actual recovery; avoid global parent for retired/active connection, validate actual sender and generation, guard duplicate/late offers/answers/candidates/first packet/commit/failures. Bound queue and cleanup; retain healthy committed sources/children across transitions, account for CloseReceiver closing dependent edges. Do not port Codex prepare's blanket nonactive-edge cleanup or unknown-signal drop without proving protocol ordering. Keep playback and encoded receipt distinct.
6. Focused regressions: existing Harness adapter/signal/route/protocol and contract tests, Codex four-package race coverage adapted to actual integrated packages, TLS and removal tests, 120 logical admission/route, actual synthetic 1/3+ viewer encoded-media and live process-loss/forced relay-removal with demonstrably valid alternate routes, transition with delayed/duplicate events, genuine exhaustion, preserved unrelated healthy edges. Capture exact current topology/connection/recovery evidence, not historical JSON. Compare before/after against fixed 972ff57, don't optimize only to one 21s measurement. Native interactive WGC/physical campus/120 physical media not claimed; do not repeat known failed capture setup in this integration task. Report one relevant final validation pass and actual CI links if available, no continuous polling, no Goal or unrelated work.

Deliver an English report with exact base/donor/head, selection manifest, test and evidence paths, known regressions/limitations. If a selected transplant fails real media recovery, retain or restore the proven implementation for that component and document the conflict. No merge, tag, release or root application edits. This integration is a candidate, not final P acceptance.

## 16. 云服务器专项移交、三条媒体路线与最新目标（2026-11-29 北京时间）

来源：所有者提供的《UUUCLASS 云服务器及 RTC 基础设施专项研究交接报告》（685行）及最新明确资源取得确认。以下为架构相关摘要，资源状态为所有者/专项报告确认，不是本窗口登录控制台核验；不得把候选 SDK 接口或理论容量当成实际实现。不公开 AppId 值、AppKey、Token、IP、SSH 登录凭据、个人付款信息。

### 16.1 生效要求与资源

- 正式名称 uuu-class，实际课堂约106学生，系统上限120学生+1教师；Windows 独立客户端，教师可能是较老办公电脑，学生主要个人笔记本。仅屏幕教学、无声音/录像、无长期云端视频存储。
- **最新统一视频目标 1920×1080，理想15 FPS，正常可接受10–15 FPS**，文字清晰度、低延迟、稳定性优先，不能持续积压旧帧。覆盖 §15.1 以及此前30/60 FPS建议；码率1/1.5/2 Mbps仅估算，非实测或固定帧率换算。教师优先硬件编码，H.264为候选，H.265/AV1为技术对照，不能牺牲低端教师机可用性。既有P VP8不因候选研究而强制重写。
- 三条独立路线均保留：P2P/打洞、校园网直接分发、服务器中转。服务器实验允许使用当前取得资源，不意味着其他两路线依赖云，不自动授权收费或购买。最终部署可研究学校服务器，长期资源尚未落实。原“停止寻找独立服务器”不再限制已获资源的实验。
- 火山引擎 RTC 已开通，所有者已创建15个 AppId；新应用创建曾实际增加免费资源包。标称每应用每月10,000参与者分钟，15份合计150,000；尚未逐一核验15份到账和完整账单抵扣，同一课堂分组叠加权益是否合法合规仍须官方确认。100应用上限不等于允许100份同业务免费权益。文档：https://docs.volcengine.com/docs/real-time-communication/resource-package 、https://docs.volcengine.com/docs/real-time-communication/audio-video-call-billing 、https://docs.volcengine.com/docs/real-time-communication/create-app 。报告称普通免费包1080p按1:1时长，付费包通常1080p按1:9折算，须以实际套餐及规则复核。一次性1元25万分钟/12个月、100元100万分钟/6个月优惠未购买，不是长期免费或购买授权。
- 阿里云轻量应用服务器已领取并运行：华北2北京、2 vCPU、1 GiB RAM、30 GiB系统盘、200 Mbps共享峰值公网带宽、无固定流量包、独立IPv4、Ubuntu24.04 LTS、1台、免费试用1个月，领取订单0元。尚未登录部署、核验持续吞吐、SDK兼容、到期日/自动续费实际状态；不假设永久免费或200 Mbps保证。控制台 https://swas.console.aliyun.com/ 。优先利用有效试用期，先核实续费/费用风险再运行实验。
- Oracle 免费申请未成功，其他海外免费/开源赞助资源尚未获得；Cloudflare Realtime 仅候选，未确认开通。无必要再为研发前置条件寻找永久服务器。赞助按实际用途申请。

### 16.2 架构与条件性容量

核心约束：教师屏幕采集并编码一次，学生本地解码，VPS仅接收、复制、转发已压缩视频帧，不解码/重新编码，不承担120学生全量分发（独立SFU可作为小规模对照，非默认）。两条 RTC 实验子路线：
A 教师直接向若干AppId发布同一编码输出；B 教师上传一路至北京VPS，VPS向若干AppId发布，RTC平台向各组学生分发。AppId是逻辑应用而非独立机器；不假设跨AppId官方级联。所有者不采用同AppId跨房间转发来扩展免费资源，也不默认使用额外收费云端拉流/转推。各发布实例仍需正确处理时间戳、关键帧请求、拥塞反馈、队列、丢包、重连，不能假设原始帧可直接无条件复制到任意会话。

按15应用、120学生每组8+1发布端、每应用9000分钟计划阈值、假设实际1:1抵扣且政策许可，9000/9=1000分钟=16小时40分钟/月，约5次180分钟广播+100分钟。106学生固定组按最先耗尽者停止。课程220分钟/次，预计实际广播170–180分钟，未来保守57–69小时/月，远高于此条件性免费容量；不能将15万参与者分钟当成广播分钟。1/1.5/2 Mbps 单路下教师直接15/22.5/30 Mbps，经VPS教师及VPS入站1/1.5/2 Mbps，VPS出站15/22.5/30 Mbps，出站预留20%后18/27/36 Mbps，不含全部实际协议开销。1.5 Mbps、69h理论VPS入站46.58GB、出站698.63GB、双向745.2GB、加20%894.24GB；2 Mbps约1.19TB含余量。120学生聚合下行180 Mbps@1.5 Mbps，校园共享无线瓶颈仍可能存在。1 GiB内存是15 RTC实例并发潜在瓶颈；国内路径不等于延迟保证。争取端到端200ms，关注P95/P99及不积压，仅研究指标。

### 16.3 SDK与费用安全门禁

接口研究线索（实际 Linux 版本/许可证/无头环境仍须核实）：pushExternalEncodedVideoFrame、registerRemoteEncodedVideoFrameObserver、onRemoteEncodedVideoFrame、setVideoDecoderConfig、setVideoSourceType、onRequestKeyFrame、setExternalVideoEncoderEventHandler。官方 https://docs.volcengine.com/docs/real-time-communication/custom-video-codec 、https://docs.volcengine.com/docs/real-time-communication/rtc-windows-api-details 、https://docs.volcengine.com/docs/real-time-communication/rtc-linux-api-overview 。先证明单实例外部H.264帧发布与真实解码、单/多进程是否支持不同AppId、复制开销、SDK分发条件；实际证据优先。

RTC按量后付费，未确认硬性零消费上限，账单告警/滞后余额不是硬停服。未经所有者批准不得产生付费、购买资源包或扩大云消耗。开始实际测试前核对服务规则、套餐、费用上限/停服能力，用户确认实验预算；不以应用拆分规避服务条款。以每AppId实际参与时长进行本地持久化保守计量，8000预警/9000计划停止仅候选，考虑计量延迟、崩溃、重启、并发预留与无法精确观察的计费；停止发布及订阅、阻止重连、强制退房/停用应用须验证官方API、权限与生效时间。额度重置验证后恢复。若无法保证符合已授权预算，停止真实云实验并报告。所有密钥仅本地环境变量/安全凭据存储，不提交公开仓库或原始证据。

### 16.4 服务器专项 S 实验顺序（架构负责人建议，未下达生产施工）

S.1 SDK与环境：确认Linux SDK版本、Ubuntu24.04无头可运行、依赖及许可证、Windows外部帧接口、可用资源与费用约束。
S.2 单AppId：教师一次编码、外部帧推送、真实学生解码；验证1080p文字、10–15FPS及码率。
S.3 VPS无转码：接收一路已编码帧并发布，证明不解码/重编码，测试关键帧/重连/拥塞/延迟。
S.4 多实例：本地或授权实际2/3/5逐级实验，服务规则及预算确认后才扩大到15，不默认使用全额度。测CPU/RSS/网络/丢包/队列；比较教师直发与VPS转发。
S.5 资源与费用保护：限额、计量、失败恢复、实际账单核对，校园条件下跨路径性能与安全；独立小规模自托管SFU为可选对照。
S.6 产品集成：统一媒体接口、身份/撤销/状态、采集与编码共享的适配边界（不同SDK编解码兼容性尚待验证），三路线可独立运行，不使教学业务依赖媒体成功。

保持 A/B/C/D/P 原有计划与P集成任务，S并行实验不代替真实校园网调查、C.1/C.2业务通信或P验收。不将临时云服务锁定为永久架构。优先安排真实资源验证，但当前尚未登录VPS、运行RTC或消耗新额度。资源专项窗口负责进一步政策/资源验证，中央架构窗口负责选型、任务指令及验收。

## 17. 主备路线优先级与 C.1 独立模块收尾（2026-11-29 北京时间）

### 17.1 所有者最新优先级（覆盖此前平行主路线安排）

- **服务器中转为主力媒体路线；校园网直接分发为本地备用；P2P/打洞为分布式备用。** 已取得 §16 所述国内VPS与RTC资源，因此将研发重心转向服务器；不是已经证明服务器性能、费用或长期可用性，也不是删除另两路线。
- 先完成已下达的有限任务（Codex §15.4 P集成、Harness C.1收尾），然后优先 S.1—S.6；不以全部P生产级验收或校园网研究结束作为服务器专项前置条件。C.2/C.3等备用相关施工让位于主路线，保留原计划。真实校园网络调查继续独立收集证据。
- Codex 最近报告 §15.4 已创建独立本地集成工作树/分支，基于972ff57，TLS辅助函数未提交、未接入host/viewer，未开集成PR，尚未完成；已指示继续原任务，不重启、不扩范围。原PR #2/#4 保留。
- 服务器主力仍必须有可用的课堂业务传输：若校园网客户端隔离或教师端不可直达，须研究经可信服务器建立的双向轻量业务连接/转发与认证，不能假定RTC媒体成功就能完成C.1业务连接；教师权威与持久化语义不变，云端仅承担经明确设计的传输角色。此为架构待验证项，不是已授权新生产部署。
- 统一视频目标仍为1080p、理想15 FPS、可接受10–15 FPS，教师一次编码/服务器不转码；保持§16费用安全门禁、凭据安全、单AppId优先、合规确认后再多AppId。S.1优先核实SDK、许可证、无头运行、外部编码输入及可执行实验条件。1个月VPS试用期优先利用，不盲目安装或购买服务。未授权实际云消费；不公开凭据。此前§16.4仍为研究规划。

### 17.2 C.1 最新固定候选与验收边界

[PR #3](https://github.com/RXY712200/UUUClass/pull/3) 当前固定 head [f1277e2cb5b5657870621f017cd02c36febb8d5a](https://github.com/RXY712200/UUUClass/tree/f1277e2cb5b5657870621f017cd02c36febb8d5a/modules/classroom-transport)，未合并、无CI。第三轮0b1f3a84e3fdd366a938d28452bd92ea1036c860 的20项测试报告及第四轮 f1277e2 的25项具名测试记录已独立读源码与日志核实，未独立执行。第四轮相对0b1f3a8修改4文件。已确认的改进：resumeAndSync 将ready移到reconcilePending之后；join/resync和旧socket事件增加部分代际校验；同课堂重复join调用syncSession验证并保留恢复凭据；pending逻辑载荷比较排除requestId；confirm/draft/submit强制durableCommit；new URL解析、HTTPS/显式loopback HTTP以及顶层rejectUnauthorized限制。真实Socket.IO fixture的120连接/121拒绝/释放重入、丢提交ACK跨客户端恢复仅一次mutation等证据保留。

**决定：结束重复的独立fixture整改循环，固定为C.1待集成候选；基础功能阶段收尾，不是完整安全/可靠性PASS，不批准合并或发布。** 剩余缺陷/证据缺口必须在真实教学权威接入及最终集成验收中处理，不能因本次转移优先级被视为关闭：
1. Server同课堂重复join虽调用syncSession，但未比对全部请求身份/claims；不同课堂已admitted时没有无条件拒绝的server guard，现有切换测试依赖fixture的凭据绑定。并发join仅比较课堂和admissionId；admissionId应在首次请求前安全生成并持久保存，按秘密恢复凭据保护；fixture的admissionId查找直接返回resumeCredential，必须验证授权、冲突及失效。断开期间releaseSession为可选best-effort，不能误释放已被另一连接恢复的会话；生产按权威所有权原子校验，不删除历史记录。
2. connectionGeneration仅在显式connect()增加；同Socket.IO对象自动重连、disconnect、revoke、close的完整代际未建立。resumeAndSync在await reconcilePending后不复查当前连接/身份，仍可能断线后ready=true；resync不比对最终sessionId/generation及snapshot revision，join直接赋值revision。必须验证真实自动重连及迟到事件、断线/撤销中恢复，保证ready与有效会话绑定。
3. pending以冒号拼接key并split，未约束分隔符；args仍可变引用，重试实际发送旧requestId，不能宣称完整immutable/fresh attempt correlation；并发相同操作的异步完成可能复活已清除项。应使用结构化键、持久化不可变逻辑载荷、当前attempt ID、确定与未知结果及跨代际回执验证。恢复不得把不明确的授权失败直接当作确定未提交。读取操作不要挤占长期mutation队列。
4. TLS顶层rejectUnauthorized:false已拒绝，生产还需防止嵌套transportOptions、checkServerIdentity等覆写安全策略；统一可信证书bootstrap。IPv6 loopback URL hostname处理、Engine.IO层未准入连接/超时/响应大小等仍需集成验证；schema未同步修正全部真实消息。
5. 新增5项测试确实包含durableCommit误标、端点、重复请求、切换及ready顺序，但ready测试pending为空，旧pending测试仍在close后clear，未证明同对象自动恢复及跨课堂对抗性隔离。丢join ACK测试同连接重试、未覆盖首ACK丢失后断线换连接；丢mutation ACK测试验证mutationCount=1但未断言pending已清空与返回回执，暂不宣称完整。fixture的临时文件序列化并非生产原子持久化。
6. A F13–F20、真实120学生容量、权威原子commit+receipt、名单及数据隐私、撤销、信任分发、云业务路径均未验收。整合时使用唯一生产权威，不继续把fixture扩展成第二套教学应用。保存本候选作为复用底座。下一阶段优先服务器S研究；不自动开展C.2或C.3大范围备用模式开发。

## 18. S.1 — Server SDK and execution environment research (Harness)

Owner authorization: start S.1 now; P integration remains Codex-owned and continues independently. The primary media route is server-based (sections 16–17). This is a finite engineering research task, not a production implementation or permission to incur charges.

### 18.1 Baseline and scope

Create a separate worktree/branch `module/server-media` from exact main revision `45aeb69904a12066b206de0da8d6a8934ba3b010`. Use `modules/server-media/` for research scripts, minimal SDK probes, source, English documentation and sanitized evidence. Open a draft PR. Do not modify root application, roadmap, A/P/C branches or PRs. Inspect the existing P module's capture/encoding and playback interfaces at fixed Harness revision 972ff57b29e0dbded47824dd0fb4fff38ca32b03 as read-only input; the integration candidate is not a prerequisite. Preserve one future capture/encoding pipeline where feasible, without forcing current P VP8 implementation to change. Project name uuu-class; project-code license undecided.

Available resources reported by owner: 15 Volcengine RTC AppIds and one Alibaba Cloud SWAS Beijing VPS (Ubuntu 24.04 LTS, 2 vCPU, 1 GiB RAM, 30 GiB disk, 200 Mbps shared peak, IPv4, one-month free trial). These are not 16 physical servers. Credentials are not supplied for S.1; no need to request all AppIds or secrets. Do not log into, configure, deploy to, or initiate real paid/usage-metered cloud services until separately authorized. Ask owner only for genuinely necessary local nonsecret inputs or later local secure configuration. Do not block offline research because SSH or RTC credentials are absent.

### 18.2 Required research and executable probes

1. Locate official Volcengine Linux x86-64 Server and Client SDK distributions and Windows SDK, exact current supported versions, official samples, source of download, checksums, headers, license and redistribution terms. Initial official discovery reports Linux Server 3.60.107.700; verify actual archive/version and compatibility. Sources:
   - https://docs.volcengine.com/docs/real-time-communication/rtc-get-sdk
   - https://docs.volcengine.com/docs/real-time-communication/rtc-linux-api-details
   - https://docs.volcengine.com/docs/real-time-communication/rtc-windows-api-details
   - https://docs.volcengine.com/docs/real-time-communication/custom-video-codec
   - https://docs.volcengine.com/docs/real-time-communication/linux-cli-sample-project
   Inspect official sample implementation and SDK headers/shared library exports. Do not assume Linux Client APIs exist in Server edition. Do not commit vendor binaries or headers unless redistribution permission is verified; prefer an external SDK directory, documented reproducible fetch and SHA256.
2. Verify availability/signatures/lifecycle of external encoded H.264 frame input, external encoded-video encoder events (start/stop/keyframe/bitrate requests), encoded frame observer, decoder configuration, engine/room creation and destruction, callback ownership, timestamp/frame format, H.264 Annex-B vs AVCC, IDR/P frames, SPS/PPS, single-layer requirements. Determine whether multiple independent AppIds can coexist in one process, or need isolated processes. Distinguish documentation, actual header/export, compile, offline runtime, and authenticated real RTC evidence. No unsupported claim of no-transcode or multi-AppId capability.
3. Prepare minimal C/C++ SDK compile/link/load probes using official SDK and samples, not a replacement RTC stack. On available Windows and local Ubuntu/Linux environments check architecture, dynamic dependencies, compiler/ABI, headless prerequisites, memory and safe initialization/shutdown. Use offline/no-room probes only when SDK behavior cannot initiate metered activity; otherwise defer runtime and document exact reason. If Linux environment is unavailable, provide exact reproducible commands and script for Ubuntu 24.04, report unexecuted honestly. No broad dependency installation, Docker requirement, or live VPS access without owner authorization.
4. Design S.2 minimal one-AppId publisher/receiver proof with synthetic pre-encoded H.264 fixture (1080p 10–15 FPS target, low-motion code/text, 1–2 Mbps exploratory). Define a finite run, frame identifiers and timestamps, actual receiver decode/visual proof, no audio, and explicit connection/room cleanup. Determine how to reuse existing capture/encoder interfaces later; separately outline S.3 one upstream compressed frame stream and VPS fan-out interface, including keyframe/capacity/backpressure and no-transcode evidence. Do not implement S.2/S.3 production or live RTC in this task. No need to choose final uplink protocol before reviewing real APIs.
5. Provide an owner preparation checklist for S.2/S.3: one chosen test AppId, short-lived role/room-bound tokens, safe local credential configuration, package status and experiment usage budget, VPS expiration/renewal status, verified SSH host key and owner-controlled local SSH authentication. Never request passwords, AppKeys, private keys or tokens in a report/chat/GitHub. AppId is an identifier, but keep actual values in local configuration. Provide only placeholders and ignored local config templates; do not print credentials. Confirm official free package scope/limits/settlement delay and multi-AppId policy ambiguity; one-AppId first, no quota circumvention, no purchase or real cloud usage under S.1 authorization.
6. Identify the primary-route business transport gap from §17.1: if teacher cannot accept incoming campus connections, RTC media alone does not transport authoritative teaching commands. Outline a narrow future secure VPS rendezvous/relay alternative preserving the existing C.1 authority and durable receipt semantics, not a second classroom database. Do not implement it now.

### 18.3 Delivery and gate

Deliver an English report with exact SDK source/version/hash and rights status, platform/edition API compatibility matrix, actual commands and raw sanitized outputs, minimal probe source/scripts, precise limitations and S.2 readiness recommendation. Provide dependency and owner checklist, including what actually requires a real AppId/VPS. A successful offline compilation is not real media success. Report an unavailable SDK download or missing licensed feature as a concrete blocker with evidence rather than inventing results. Do not spend time researching more free VPS services or implementing 15-AppId fanout. Use one normal finite task, no persistent Goal, no continuous polling. Commit/push branch and draft PR; no merge/tag/release.

## 19. 首个正式版范围、交付顺序与全项目开源复用原则（最新所有者决策，2026-11-29）

### 19.1 首个正式版：服务器模式先行

所有者明确授权改变首个正式版的范围：先打通服务器路线并完成正式版；校园网直接分发和学生辅助P2P留待后续版本。此决定覆盖第1、3、4、15、17节及历史交接中要求两种本地媒体模式同时交付、三路线统一集成或完成P阶段才能正式发布的旧条件。原阶段编号、已有源码、固定证据及未解决缺陷仍保留，延期不代表通过验收或删除功能。

- 首个正式版仅要求服务器媒体路线实际可用；教师到服务器再到学生的媒体传输为主力，具体RTC直发/无转码VPS中继/其他合法服务器方案依据S阶段实证选择，不预先锁死提供商或SDK。15个AppId为已创建逻辑应用，不等同于15台服务器；多AppId权益合规、免费额度、预算、试用到期及长期可部署性仍受第16–18节门禁约束。
- S.1已下达，继续原有限任务；S.2–S.6依次验证单路真实发布与解码、VPS无转码链路、按授权范围扩大规模、性能和费用保护、产品集成。可根据实验结果淘汰不必要的实现，不能把实验成功等同于生产就绪。
- A教学业务继续按现有功能要求完成，B屏幕采集/编码/播放只需满足首版服务器模式（1080p、理想15 FPS、正常10–15 FPS），C.1可靠课堂业务通信必须接入真实权威且在实际网络中验证；如教师不可直达，研究安全服务器业务转发/会合机制。首版需具备可用且经过验证的课堂加入方式，但不强制为它另行实现局域网mDNS或组播发现。媒体故障不得阻断可用的签到、保存、交卷，且必须给出明确状态。
- D阶段按服务器单模式收敛：完整师生工作流、Windows安装和进程生命周期、安全与持久化、实际网络下120逻辑容量及相应真实媒体/课堂证据、文档和第三方许可、真实可部署配置、试用到期/费用风险与明确运行限制。现有A、C.1缺陷不能因范围收窄而豁免。未实现的备用模式不得显示为可用，不以模拟fixture/逻辑准入冒充120真实媒体验收。最终正式版须由架构负责人审查、所有者单独授权合并及发布；本节不是当前发布授权，不指定版本号。
- C.2中仅与备用模式相关的发现、C.3校园网直接分发、C.4–C.5 P2P、C.6双模式联测、P.1–P.6剩余生产验收与D.1多模式切换均延期至后续版本；其中首版真正需要的业务加入与容量/隔离验证仍保留。校园网实地调查可以独立收集证据，服务器路线同样受实际校园网络影响。
- Codex正在执行的第15.4节P整合已有独立工作树；保留其成果与原PR #2/#4。遵循此前“先把手上的干完”的有限任务安排，完成当前整合任务或在真实阻塞处保存可追溯候选及报告；不得继续无限追加备用路线整改、等待其生产验收才推进服务器，也不擅自合并。完成当前有限任务后，执行者优先投入首版服务器、教学业务及其集成。

### 19.2 全阶段工程原则：成熟开源实现优先，避免重复研发

所有后续实施任务（A/B/C/D/P/S）均应用以下顺序：
1. 在架构设计阶段查找并比较成熟开源项目、官方SDK和官方示例，核实真实维护状态、版本、许可、平台和依赖；阅读具体源码、调用链、测试及实际行为，不以README或宣传页替代。
2. 优先复用已存在且兼容的项目内实现、可合法集成的库/模块及上游接口；其次最小必要适配、抽取或独立进程调用；仅在现有方案无法满足经确认需求时开发缺失逻辑。保留必要依赖闭包、来源、固定版本、修改记录及许可证，不为少写代码牺牲可靠性、维护性或安全。
3. 先明确复用范围、接口、数据流、兼容约束与验收标准，再交付实施者。优先共享采集、编码、播放、业务身份与状态管理的合理边界；不同传输协议/SDK可能需要不同编码格式或播放适配，不预设全部可以共享同一实现，不为提前实现延期模式而扩大首版范围。
4. B阶段优先研究现有Piik原生采集/媒体模块、OBS Studio（https://github.com/obsproject/obs-studio）、Microsoft Windows Graphics Capture示例（https://github.com/microsoft/Windows.UI.Composition-Win32-Samples）、FFmpeg（https://github.com/FFmpeg/FFmpeg）及Windows硬件编码API。OBS的候选研究范围：plugins/win-capture、libobs-winrt、libobs/obs-encoder.c、plugins/obs-ffmpeg、plugins/obs-qsv11；具体路径、函数、版本、适用性在正式任务前核验。比较WGC/DXGI采集、GPU纹理、硬件H.264编码、低延迟及资源释放；不要求引入整个OBS。S优先复用官方RTC SDK和示例，独立SFU对照可研究LiveKit（https://github.com/livekit/livekit）、Pion WebRTC（https://github.com/pion/webrtc）等成熟项目；不自行重写WebRTC、通用编解码器或媒体服务器协议。C.1继续复用Socket.IO；其他已选上游和候选见第5节。上述是候选研究入口，非已经选定、固定版本或许可审查通过的生产依赖。
5. 项目自身许可证仍未决；OBS的GPL许可、FFmpeg具体构建配置的LGPL/GPL等条件、RTC SDK再分发条款以及其他上游许可均须逐项核实。可研究源码与架构，但未经兼容性确认和必要所有者授权不得直接复制不兼容代码、分发受限SDK或擅自改变项目许可证。优先考虑许可兼容的官方示例及成熟库。
6. 复用成果以源码和可复现实验证据验收。不能把使用知名项目等同于产品可靠性。核心自主工程集中在课堂业务、低负载教师体验、服务器分发适配、身份与权限、可靠提交、资源和费用保护、真实校园环境及完整产品交付。

本节仅更新规划与工程原则，不修改已下达S.1/P集成任务的具体施工内容，不授权登录服务器、产生云消费、改动产品源码或正式发布。

## 20. S.1 研究验收与 S.2 单 AppId 媒体实验（2026-11-29）

### 20.1 S.1 固定候选与验收

[PR #5](https://github.com/RXY712200/UUUClass/pull/5) head `43f60b894c13b1f61b3695ab185b7a91b0f5aa0d`，实际开发基线45aeb69904a12066b206de0da8d6a8934ba3b010，26个新增文件均限定 modules/server-media/；无CI，未合并。已审阅源码、SDK fetch/compile原始记录、RESEARCH/INTEGRATION/RIGHTS/owner checklist、探针及Linux构建脚本。S.1 **有限研究阶段通过，S.2有条件推进**，非原生链接、运行或实际媒体验收。Linux Server 3.60.107.700、Desktop 3.60.107.800、Windows x64 3.60.107.2100 及其下载URL/SHA256记录在固定版本 docs/RESEARCH.md、evidence/sdk-fetch.txt；未独立重新下载或计算哈希。MinGW针对两套头文件的syntax/object检查不等于Linux ELF或MSVC ABI验证。外部H.264 Annex-B输入、无自动simulcast模式、外部编码器反馈、远端编码观察接口有头文件依据，createRTCEngineMulti有符号依据，不证明多AppId运行或实际无转码。官方Linux Terminal样例为I420原始帧，不是外部编码成功证据。供应商SDK再分发未获确认，保留external-only。P VP8不能直接作为RTC H.264输入，不能仅通过封装格式转换更换编解码器。保持备用P原状。

探针 encoded_frame_probe.cpp 只用于编译，现有main使用未显式填入真实AppId的EngineConfig、无效SPS占位字节、忽略push返回状态，不能直接当作运行验收程序；SDK帧内存所有权、回调并发、初始化及销毁顺序仍须核实。build-linux-probe.sh仅链接和ldd，未证明进程启动或依赖全部解析。S.2将这些实际运行门禁前置，不安排无意义的S.1文档重复整改。

### 20.2 S.2 implementation assignment — one RTC application (Harness)

Continue on `module/server-media`, draft PR #5, exact starting head `43f60b894c13b1f61b3695ab185b7a91b0f5aa0d`. Keep S.1 evidence and vendor SDK external. This is one finite experimental task, split into offline readiness and separately owner-authorized real room execution. Do not modify A/P/C, the roadmap, or root application; do not implement S.3 VPS forwarding or multi-AppId experiments now.

1. Verify native toolchains: Ubuntu 24.04 x86-64 local VM if available (owner has used VMware Ubuntu; accessibility to Harness is not assumed), GCC and official pinned Server SDK; Windows x64 MSVC + pinned Windows SDK. Use official sample and headers. Identify actual lib layout, link flags, loader dependency paths including libbytenn, compiler ABI and headless dependencies. Make link/load checks fail if a library is missing. Separate safe loader-only probe from engine/network initialization; do not run the existing compile-only placeholder frame main as a valid media probe. Avoid broad toolchain installations without owner approval. If native environment not available, deliver exact executable build instructions and report blockers.
2. Build minimal publisher/receiver executables or equivalent official-SDK-based harness, using official room/event/lifecycle samples and FFmpeg or another existing legally usable H.264 encoder to produce a short deterministic code/text fixture (1920x1080, 15 FPS initially; 1–2 Mbps exploratory, no audio). Use actual Annex-B access units with SPS/PPS, IDR and inter frames; no placeholder bytes. Do not write a new encoder, parser when mature tooling suffices, or screen capture pipeline. Verify frame ownership/release contract from headers/docs; thread-safe callbacks, onStart gating, keyframe/rate feedback, timestamps/pacing, bounded queues and teardown. Validate every relevant status. Decode/present real remote frames on receiver; distinguish subscription, encoded callback, decoded frame and displayed image. Use frame identifiers/pixel or other meaningful correlation, sanitized timing logs, counts, and evidence of text readability. Note clock assumptions for latency. A one-frame success is not sustained playback success.
3. Prepare local-only configuration for exactly one AppId, one room and two distinct user IDs/tokens (suggest room uuuclass-s2-test, publisher teacher-test, subscriber student-test; names configurable). Use official temporary-token console for testing: https://docs.volcengine.com/docs/real-time-communication/token-authentication?lang=zh . No AppKey needed in the test executables. Tokens are room/user-bound, temporary and not for production; use narrow permissions where supported, no wildcard credentials, never commit or print token/secret. Official API states billing begins on successful room entry; publisher/subscriber join duration counts even before useful video. Add explicit live-run opt-in, finite wall-clock duration (initial proposal 60 seconds total live-run cap per attempt), no automatic retry or rejoin, bounded join time, guaranteed leave/cleanup attempt on errors, and sanitized participant-time estimates. No assertion of zero cost.
4. Complete offline builds and local fixture validation first. **STOP before any actual RTC room join until owner confirms the selected application's available resource package, authorizes the real test and its maximum participant-minutes/cost, and places two short-lived tokens in ignored local config.** No VPS access is necessary for this first two-client proof. If owner authorization or secrets unavailable, report offline results, precise missing inputs and a single local command for the live test. Do not treat that as failure of offline work; do not manufacture live success. After explicit authorization use only the selected app and agreed budget, record actual run duration and subsequent billing/usage checks when available, exit promptly, no loops or broad fanout.
5. Evaluate the observed external encoded-frame path, actual receive/decode, no unnecessary publisher-side re-encode, frame pacing, keyframe behavior and errors. Do not infer that the provider's internal infrastructure never transcodes merely from successful publication or matching codec. SDK licensing/distribution remains an independent release gate; vendor files must not enter the repository. Provide design notes for S.3 but do not implement or deploy it.

Deliver English report, source, build instructions, deterministic fixture generation command, sanitized logs, exact SHA and test coverage; separate offline verified results from authorized live evidence and remaining blockers. Push to PR #5; no merge, tag, release, persistent Goal, continuous polling, extra apps or paid purchases.

## 21. P 整合候选收尾及 Codex 回归首版教学业务（2026-11-29）

[Draft PR #6](https://github.com/RXY712200/UUUClass/pull/6) 固定 head `4aedcaf1a5b00565fdd5285efa23829e5a1b6cdc`；Harness baseline 972ff57b29e0dbded47824dd0fb4fff38ca32b03；Codex donor 6238c9d65e97ffa25e668260dd9da75bb95cf446。远端确认原始分支未改、PR #6 draft/unmerged/mergeable、相对Harness仅63个模块文件变化、无该SHA工作流运行。独立读 INTEGRATION_SELECTION.md、INTEGRATION_VALIDATION.md、TLS/signaling/host/viewer关键函数、回归测试和原始恢复及race日志，未独立执行。

- TLS使用独立信任池、调用者提供教师证书、TLS>=1.2、SAN验证；明文仅显式测试loopback。证书认证分发仍待产品集成。
- bounded signaling dispatch与prepare worker、连接/sender归属、有限缓存、授权更新/撤销串行化、prepare中旧未连接边回收、依赖边清理均有源码依据。完整并发状态机未独立证明；prepare worker与active/native事件仍可交错，childPeerIDs与精确连接归属、迟到事件和退役路径仍需后续验收。不能把有限回归测试当穷尽证明。
- final-process-loss.jsonl：实际4查看者合成媒体，学生中继退出，3幸存者改道并恢复encodedMediaReceived，24088ms；final-forced-removal.jsonl：教师撤销活动中继后2幸存者实际恢复编码媒体，容量释放、续发授权有记录。原始状态 decoderReady=false/firstFramePresented=false，未证明可见画面。baseline 39138.7ms为不同拓扑/负载单次记录，不可宣称统计性能提升。
- race-upstream.log明确4个signal密码相关测试失败；baseline复现其中3个，第四个未复现。focused race排除4项后通过，不能宣称完整race通过或所有失败均为继承。其他8包、147 TS测试、120逻辑准入/路由及NDJSON等通过依据实施者记录。无物理WGC/120实际观看/校园NAT/完整产品认证验收。
- **决定：§15.4有限整合任务收尾，固定PR #6为延期P2P路线的复用候选，不是P.1–P.6全PASS，不合并、不发布、不追加P整改。** 根据§19，P2P不属于首个正式版必要门禁。保留PR #2/#4/#6及所有失败/成功证据；后续版本重启P时处理上述风险和实际播放。

### 21.1 Next finite Codex assignment — resume A

Resume the existing A-stage correction task in §10 on branch `phase-a/local-teaching`, draft PR #1, verified remote head `021f0e2d69b41d6800cd02068f0dd4a0f8d96c12`. Inspect existing local work before changes and preserve valid uncommitted progress. Do not restart A.1–A.6 or redo the P integration. Complete F13–F20 and the associated product-wide relevant teaching reliability checks and 120-session/local desktop evidence specified in §10. Use the current server-first first-release scope in §19 and reuse principles; keep teaching authority independent of media and transport. This task is local teaching implementation, not C.1 integration, cloud deployment, RTC work or a new P task. Keep a single production teaching authority; maintain the handoff surface for future C.1 adapter and server relay. Preserve other branches, leave draft PR #1 unmerged, commit/push and return concise English report with exact head, actual evidence, limitations, and CI status. No tag/release or continuous polling. S.2 continues independently with Harness on PR #5. Owner has prepared temporary tokens for one test application, but no token/AppKey values belong in repository; live experiment requires §20.2 authorization.

## 22. S.2 离线交付审查与首次真实实验门禁（2026-11-29）

[Draft PR #5](https://github.com/RXY712200/UUUClass/pull/5) 固定 head `f60f0443f0af308273c5770bdb19ee023c5d9be7`，相对 S.1 43f60b894c13b1f61b3695ab185b7a91b0f5aa0d 新增/修改15个模块文件，未合并、无CI。已独立审阅 src/s2_rtc_probe.cpp、docs/S2.md、scripts/decode-received.ps1、evidence/s2-offline.txt 与 s2-owner-authorization.txt；未独立编译或运行。MSVC 19.44.35230 / Windows SDK 10.0.26100.0 链接固定 Windows RTC SDK 3.60.107.2100、DLL加载和配置检查记录成功；本地1080p 15fps 60帧 H.264 fixture及其FFmpeg解码有离线证据。Linux实际link/load仍未执行。未进入RTC房间、未收到远端媒体、未使用VPS；离线准备有实质进展，不是S.2通过。

所有者已在 UUUCLASS01 创建同一测试房间的teacher-test与student-test临时Token，本地自行保管。Harness报告所有者确认免费包、一次实验最多4参与者分钟、最长60秒；具体包名、余量、1080p抵扣比例及结算延迟仍需核对，未授权额外费用、重试、多AppId或VPS。应用名称不是实际AppId，实际标识仅填入本地配置，不写进本规划。配置文件为模块下被Git忽略的 .local/s2-live.env：APP_ID实际标识、ROOM_ID=uuuclass-s2-test、PUBLISHER_USER_ID=teacher-test、SUBSCRIBER_USER_ID=student-test、PUBLISHER_TOKEN与SUBSCRIBER_TOKEN分别由所有者本地填写、MAX_SECONDS=60。不在GitHub、报告或聊天中提交密钥/Token；不得提交本地配置。当前是否已填入真实Token尚未确认。

### 22.1 首次真实连接前有限修正（已下达）

Continue PR #5 from f60f0443; preserve S.1/S.2 offline evidence and ignored local configuration. Correct actual AppId vs application name in instructions. Fix split_access_units: splitting individual four-byte Annex-B start codes produces NAL units, not complete access units, ignores three-byte start codes; use mature FFmpeg tooling or proven framing, validate SPS/PPS, IDR, P-frame grouping and exact picture count. Enforce whole-run deadline including join/startup and cleanup, not only sending loop; use bounded watchdog/cleanup and stop early on no media or error, respect authorized budget and prohibit automatic retries. Honor keyframe callbacks; validate relevant return codes and actual asynchronous room state; failed push/no media must not report success. Require UUUCLASS_S2_LIVE exactly "1" together with explicit flag. Verify output freshness, actual remote encoded callback data, valid decoded image and meaningful counts; post-run FFmpeg still-image decode does not establish live SDK rendering or provider-internal no-transcode. Ensure callback/stream ownership and teardown per SDK contract. Rebuild and do focused offline checks before live run. No new broad research or S.3 development. Do not run live until package/ratio/budget and valid local credentials are confirmed and the offline defects are corrected. Report exact head and offline vs live evidence separately, no secrets. Keep all other assignments unchanged.

## 23. S.2 单应用真实媒体实验验收与 S.3 接续（2026-11-29 北京时间）

**S.2 单应用双客户端概念验证 PASS，非生产级媒体验收。** [PR #5](https://github.com/RXY712200/UUUClass/pull/5) 固定 head `9dde3362180826516f0734fb606d131955efb905`，draft、未合并。此前 1d21bcd 完成 AUD access unit grouping、关键帧请求、实际AppId配置、精确live opt-in、启动计时、错误返回与新鲜解码输出等有限整改。80cf35d 首次实验教师成功入房并推送786帧，学生-1000 InvalidToken、0帧，凭据问题；代码新增fatal room/engine error提前退出。所有者重新生成同AppId/room/student-test Token并授权一次额外实验。

06:31 第二次实验：[原始证据目录](https://github.com/RXY712200/UUUClass/tree/9dde3362180826516f0734fb606d131955efb905/modules/server-media/evidence/s2-live-attempt-20261129T0631)。独立读取publisher/receiver stdout与summary、核对10个变更文件；两端room state=0，publisher push 783帧、关键帧请求，receiver真实encoded callback 681帧/9,826,698 bytes。报告记录接收流681 access units、51 IDR/SPS/PPS、FFmpeg解码681帧、1080p H.264 High yuv420p及可读文字。两张PNG已提交，但当前GitHub文本读取接口无法读取二进制，未独立查看图片；原始H264保留本地，SHA256 231E25B327208D5AF1781D1BD96C216203E16F1787087B888A2F028BAE39BA42 为实施者记录，未独立重算或解码。783与681差值不等于网络丢帧，未做同步发送/接收窗口归因。后验解码不是实时渲染证明；未测真实屏幕采集、端到端延迟、供应商内部是否转码、Linux link/load、实际账单、120人负载。报告无第二AppId/VPS/购买/额外重试，实际计费待出账；60秒程序软deadline及70秒外部监督不等于硬计费上限。S.2通过仅指单AppId真实编码媒体传输和接收数据解码的可行性，实时显示等在后续B/S.6/D验证，不再重复S.2。

### 23.1 S.3 finite assignment — Linux encoded relay (Harness)

Continue existing `module/server-media` draft PR #5 from 9dde3362180826516f0734fb606d131955efb905. Keep both S.2 attempts and all source/evidence. Goal: demonstrate a Windows teacher sends ONE already-encoded H.264 stream to an Ubuntu 24.04 x86-64 relay, which publishes those encoded access units to ONE RTC application without performing media decode or encode; Windows student receives and decodes the actual RTC output. S.3 is one finite task with offline preparation and separately authorized VPS/live operation. No S.4 multi-AppId, no production teaching UI, no unrelated module changes.

1. Use pinned Linux Server RTC SDK and official examples from S.1. Establish real native GCC x86-64 link/load on an accessible Ubuntu 24.04 environment; use local VM if available, otherwise the acquired VPS only after owner authorization. Inspect ELF dependencies/ABI and SDK runtime requirements, memory/CPU/disk footprint. Do not assume Linux equals Windows; no SDK redistribution. Reuse the proven S.2 H.264 fixture and Windows receiver, and shared framing/RTC lifecycle where practical. No new codec.
2. Select the narrowest mature, reusable authenticated encrypted ingest transport for the single continuous encoded stream. Compare only relevant existing library/sample options and document the chosen version/license/API; use established TLS verification and bounded framed streaming (no plaintext public ingest, no disabling certificate checks, no custom cryptography). Define access-unit framing, sequence/timestamp, codec metadata, IDR/SPS/PPS, max message size, backpressure/drop/recovery, keyframe requests back to source, lifecycle and authorization. Source reads existing fixture for this experiment, not actual desktop capture. Relay must not decode/re-encode; verify via code/linked components actually used, payload hashes at ingress/RTC push, and CPU/RSS/traffic measurement; do not assert provider-internal behavior from this. Local offline tests for malformed/truncated input, stale session, bounded queue, slow receiver, reconnect/IDR recovery and stop. Avoid overbuilding transport or another generic service.
3. Prepare native executable, narrow deployment/run/cleanup commands, service dependency inventory, security group requirements and resource bounds for the actual Beijing Ubuntu 24.04 VPS (2 vCPU, 1 GiB RAM, 30 GiB disk, shared peak 200 Mbps per owner report). No unapproved broad installs, public listener, firewall modifications, SSH login, background persistent service or cloud resource change. Provide exact local ignored config paths and secure owner-mediated SSH/key/known-host process; never request actual private keys/passwords/AppKey/Token in chat or commit. If no Linux environment accessible, complete locally feasible work and report exact blocker; do not claim Linux tests executed.
4. STOP before actual VPS access/deployment or another RTC room join until owner explicitly authorizes VPS access and scoped changes, confirms valid package/credentials and a fresh participant-minute/time budget. Proposed first run: Windows teacher ingest (no RTC join) -> Linux VPS publisher -> UUUCLASS01 -> Windows student, using existing room/user tokens if valid (teacher-test now runs on VPS only, student-test on Windows), single publisher/subscriber, one bounded attempt, no automatic RTC retries. Separate actual network participant duration from process time; external supervisor with teardown margin, fail fast if auth/join/first-media errors, keep no secret in logs. Verify available free allowance before any cloud execution; previous S.2 authorization exhausted as a one-attempt authorization, not transferable. No purchase or second AppId.
5. Collect sanitized exact SHA, build logs, actual native dependency results, ingest/push payload identity/counters, timestamps/clock assumptions, media receipt/decoding/visual proof, queue bound, CPU/RSS/traffic including baseline and measured peak, cleanup and conservative participant-time/usage limits. If offline only, report clearly. One successful S.3 run does not establish 15-instance capacity; S.4 follows later with separate provider-policy and budget authorization. Keep PR draft/unmerged; return English report. Do not restart S.1/S.2 or set continuous Goal.

## 24. S.3 离线候选审查及 VPS 接续门禁（2026-11-29）

[Draft PR #5](https://github.com/RXY712200/UUUClass/pull/5) head `4371c21eb35d6c58ef5ea38156630ca7e83e9bc7`，相对 S.2 9dde336 修改19个server-media文件，draft/unmerged。已独立读取 S3.md、S3_VPS_CHECKLIST.md、s3_relay.cpp、s3_sender.mjs、s3_wire/queue实现、build/run/certificate脚本及loopback记录。实施者报告MSVC wire/queue测试、60 AU fixture dry-run、72帧Node mock relay mTLS测试通过；mock不是实际C++ Linux relay，未独立执行、未证明Linux SDK link/load或VPS媒体。TLS1.3/mTLS、64字节framing及2MiB payload bound为当前实验候选；不冻结为最终生产协议。S.3未通过。

已确认所有者原则上授权一次有限S.3部署/实验，最多4参与者分钟、每进程60秒、已有AppId/房间/Token仅有效时复用。实际SSH端点/账号/可信主机指纹/安全认证方式、具体9443或替代端口的来源范围、包余额与Token有效性仍待落实；不因此自动扩大授权，不购买、不长期运行、不开放全网端口。当前未访问VPS。优先请所有者提供阿里云实例详情并通过可信控制台验证SSH主机密钥；使用本地SSH agent或专用临时公钥授权等所有者控制的认证方式，私钥/密码不进入聊天、仓库或报告。不要自行假定root账号。端口确认为何、是否用仅loopback+SSH tunnel作为安全预检，与正式直连测试应区分。

### 24.1 Continue S.3, focused pre-live correction and native preflight (Harness)

Continue PR #5 from 4371c21; do not restart transport research. Correct the following concrete defects in the existing implementation while preparing native Linux build. The owner is preparing secure VPS access separately.

- `s3_wire.cpp::validate_video_payload` and `s3_relay.cpp` both require SPS/PPS for every AU, rejecting ordinary P pictures (56 of 60 fixture pictures). Require appropriate parameter sets at IDR/start/recovery, allow valid inter AUs once synchronized; test the complete actual 60-AU fixture through the real relay ingest validation, not just a mock receiver. Verify flag/sequence/timestamp consistency and meaningful validation failures.
- `BoundedQueue` uses an unsynchronized deque, byte count and flags across reader and writer threads. Serialize ownership or implement proper synchronized bounded queue operations. After a dropped dependency, discard undecodable inter frames until a suitable IDR; avoid excessive stale latency (120 frames at 15fps is 8 seconds). Use an explicit bounded latency/byte policy, validate numeric config caps. Test concurrent push/pop, overflow/recovery and teardown.
- `TlsPeer` invokes SSL_read and SSL_write on the same SSL object across main/SDK callback threads; the write-only lock does not make this safe. Use one TLS I/O owner and bounded control notifications, avoid blocking SDK callbacks. Check TLS errors/identity, exact HELLO/control framing and output failure. Test actual implementation, not only Node mock.
- `s3_relay.cpp` lacks explicit live guard, accept/read may exceed deadline, sender starts its timer after handshake/READY, wrapper timeout 75s plus kill-after 10s is not a 60s hard cap. Enforce bounded process and join/teardown windows with explicit opt-in, fail on fatal errors or truncated/unexpected input, propagate writer error, verify room success and enough media rather than returning success after any pushed frame. Reserve cleanup margin, no retry.
- Linux build script only prints ldd; explicitly fail unresolved dependencies, use pinned external SDK paths and actual loader-only execution with no room join. Validate ABI and native builds; inspect SDK frame ownership and teardown. Certificate script should distinguish IP SAN from DNS SAN (or explicit verified test DNS identity), use separate CA/client/server secrets and check command results; only relay key/cert and CA public cert on server, never transfer CA signing key or teacher private key. Restrict permissions and preserve existing credential files.
- Before live execution use the already defined secure access gate in §23.1 and this section. On authorized VPS, make only necessary scoped changes, inspect dependencies/resources, do actual Linux build and offline native ingest tests first. Use temporary listener restricted to approved source address; preserve SSH and existing services. Report exact deployment/run/cleanup commands and status. Verify actual package allowance, valid room-bound tokens and budget before one live run. Preserve no-purchase/no-multi-AppId/no-auto-retry boundaries. Collect evidence of same encoded payload at ingest and SDK push, actual receiver decode, process CPU/RSS, network bytes and teardown. No production or S.4 claim. Keep all other branches untouched; return English report, no merge/tag/release.

### 24.2 VPS owner-side inventory confirmation

Owner supplied an Alibaba Cloud Simple Application Server console screenshot: Beijing (华北2), running, Ubuntu 24.04, general-purpose 2 vCPU / 1 GiB RAM / 30 GiB ESSD, expiry 2026-12-29 23:59:59 as displayed. Public IPv4 and private IPv4 are assigned. Remote connection and password setup controls are present. Actual SSH account, port, host-key fingerprint, authentication setup, installed packages and firewall rules are not yet verified. Public/private IP and instance identifier intentionally omitted from the public repository; pass endpoint details to the local implementation environment only. Next owner action: open the console remote connection interface, identify the available access method, and verify the host key through the trusted console before configuring local SSH access. No password reset, firewall change, login or deployment has been performed by the architecture reviewer. Section 24.1 remains the active Harness assignment.

## 25. 双分支进度检查点与 Codex 暂停（2026-11-29）

所有者指示：Codex 5小时使用额度接近耗尽，暂不下达任何新任务。保存现有工作，待所有者恢复授权后再接续；不自动将A工作转交Harness，不合并、不发布。Harness继续既有S.3路线及SSH接入准备。首个正式版范围仍按§19。

### 25.1 A 教学主程序候选

[Draft PR #1](https://github.com/RXY712200/UUUClass/pull/1) 远端 head `8622dcdcd74145a4a063ad1fa0a9aea11a290358`，相对021f0e2修改59个文件，draft/unmerged。已核对远端比较、[A_CORRECTIONS.md](https://github.com/RXY712200/UUUClass/blob/8622dcdcd74145a4a063ad1fa0a9aea11a290358/A_CORRECTIONS.md)和精确SHA的CI记录，未完成全量独立源码审查或独立执行。

实施者报告F13–F20及120本地活动会话准入、未知记录恢复凭据、会话撤销、历史身份、来源验证、缩略图并发与恢复、跨练习排队保存等整改完成；保留单一教学权威。新增所有者交互需求：中文原生菜单/标题、名单及成员对话框、浅色点缀、完整HTML文档编辑、教师模板、默认折叠预览开关；CSS模式使用圆形单选，有非空外部CSS时禁止误切换隐藏，教师锁定策略由authority执行；外部CSS必须有明确虚拟文件名并在HTML中写匹配link，当前每份答案仅一个虚拟CSS文件，旧提交渲染兼容。parse5 8.1.1及entities 9.0.0新增依赖有许可证记录。实施者本地34测试、真实Electron流程/120提交120实际缩略图/编辑预览像素/恢复/便携包启动Excel导入及audit通过；证据目录 evidence/a-stage-120。120逻辑本地会话与教师API注入作品不等于120联网电脑，sessionStorage留存不保证崩溃恢复。

**最新CI实际为FAIL，不再是running。** [Windows run 46199131891](https://github.com/RXY712200/UUUClass/actions/runs/46199131891) exact head 8622dcd，completed/failure；job 141147140266。npm ci/test、node syntax、audit、desktop-smoke、desktop-recovery-smoke成功；desktop-editing-smoke.cjs第103行调用nativeStudent.evaluate内webContents.capturePage出现 `jsHandle.evaluate: Error: UnknownVizError`，exit 1。已核对实际日志及该源码位置，根因尚未确定，不直接归咎CI环境或产品。证据artifact上传成功，后续build-demo/portable-smoke及最终artifact步骤跳过。不得宣称CI通过；A阶段待完整独立验收。此处仅记录问题，不是给Codex的新任务，不重跑CI。

### 25.2 S.3 最新离线整改候选

[Draft PR #5](https://github.com/RXY712200/UUUClass/pull/5) 远端 head `beda0b8b6bd5271c9e17aeb4eabbfe0c5ed2aba5`，相对4371c21修改15个server-media文件，draft/unmerged。核对s3-offline.txt及队列/relay/run wrapper关键源码：SPS/PPS校验改为同步IDR所需、实际fixture 60AU/4IDR/56inter；队列互斥、45帧8MiB实验默认、回调改原子关键帧标志、严格live opt-in、deadline及55秒软限制。实施者记录wire/queue/fixture及Node mTLS mock 72帧通过；非实际Linux RTC relay运行。未独立执行测试。外部timeout 60s再加kill-after 3s，严格60秒硬上限仍需监督与清理余量，不等于计费上限；队列等待IDR与请求通知应保持独立状态，后续原生验证中关注丢帧后恢复、真实帧序列/错误处理。Linux build/link/load、实际中继收发、VPS资源实测尚未执行，S.3未PASS。保留§24.1未验证门禁，不重新启动mock研究。

### 25.3 VPS接入进度

所有者经阿里云Workbench一键免密登录实际实例，控制台终端确认admin账户、Ubuntu 24.04.2 LTS x86-64、SSH端口22，已从可信服务器控制台取得ED25519主机密钥指纹。连接地址、主机名、具体指纹及账号认证材料不写入公开仓库。此前已给Harness有限SSH准备指令：生成独立本地ED25519密钥对，保留已有密钥，返回公钥和所有者在Workbench授权的精确命令，不输出私钥、不在授权公钥之前尝试登录。当前尚未收到该公钥交付；尚未确认本地SSH可达、安装公钥或远端部署。所有者此前原则上授权一次S.3，4参与者分钟/60秒每进程，已有Token有效时复用；具体源地址防火墙、余量及凭据有效性等门禁仍生效。不要自动设置密码或关闭验证，不扩大费用/网络授权。A暂停不阻塞该既有S.3任务。

### 25.4 当前保留候选

C.1 PR #3 f1277e2 仍为待集成候选，P PR #6 4aedcaf延期开发，原PR #2/#4保留。S.2 9dde336单应用双客户端实证PASS范围不变。首版A/B/C.1/安全课堂准入/S/D整体未完成。

## 26. VPS 原生验证与动态执行者分配（2026-11-29）

所有者明确修正§25执行者分配：Codex额度不足仅暂停Codex执行，不暂停A工作，也不禁止Harness接手。Harness优先完成自身服务器专项S.3–S.6所需的可执行工作；完成或遇到真实外部阻塞后，可由架构负责人按首版关键路径安排接续A/C.1/B/D，继续现有分支/源码/证据，不重启、不让两执行者同时改同一分支。具体任务逐项安排，Codex额度恢复后按可用性重新分配。A仍须独立审查和解决已记录CI失败，不因执行者变更而验收或自动合并。

### 26.1 S.3 native preflight

[PR #5](https://github.com/RXY712200/UUUClass/pull/5) head `3743bd16c9efcdbe56aba6dc3a1574896d068fdb`，相对beda0b8仅5个server-media文件，draft/unmerged。审阅s3-vps-preflight.txt、S3.md、build-s3-linux.sh及relay关键源码。已由实施者在授权VPS严格known-hosts认证登录，Ubuntu24.04.2 x86-64、2vCPU、894MiB RAM，约25–26GiB空闲（报告与记录略不同）；安装libssl-dev/pkg-config/unzip，apt重启ssh服务后重新连接成功，报告未改SSH配置。Linux Server SDK3.60.107.700、g++13.3/OpenSSL3.0.13实际链接，ldd无缺失，loader --check约14.7MiB RSS；原生wire/queue及60AU/4IDR/56inter fixture测试通过，实际Linux offline-ingest走SSH tunnel接收验证67帧/5IDR，无RTC engine/room。未独立重跑；加载RSS不是RTC运行RSS。已复制实验程序/依赖/测试证书到VPS并执行预检，不是未接触VPS；没有持久服务、公开ingest监听、防火墙变更或RTC live join。S.3未PASS。S3.md旧gate/limit段落有过时表述。preflight证据误记录公开仓库不需要的公网地址/账号/主机指纹，应在下次提交中最小化/脱敏当前文档；不声称清除历史，不重写历史，不将密码或私钥视为已泄露。

### 26.2 Next S.3 live gate

First prove RTC publication through the already working SSH tunnel without adding a public inbound rule: support explicitly loopback-bound live ingest, keep mTLS and certificate identity verification, never bind live mode to all interfaces for this test. Distinguish tunnel proof from public direct-ingest validation and performance; later direct test needs its own approved source restriction and fresh live budget. Use existing verified SSH identity and owner-controlled local S.2 credentials, transfer only the publisher's needed values via authenticated SSH into a mode-0600 non-repository VPS config, preserve subscriber token locally, never print secret values. No AppKey/private CA or teacher private key transfer. Before running confirm token validity and available free package and owner approval for one S.3 attempt within four participant-minutes/60 seconds per process, no paid purchase, no second AppId, no retry. Coordinate startup/cleanup, enforce actual hard deadline including termination grace, verify ingress/push payload hashes, RTC room success, actual decoded remote frames and CPU/RSS/network measurements; record limitations, distinguish SDK delivery and provider internals. Correct failure propagation in native ingest (positive prior count alone cannot turn malformed/truncated stream into success), retain explicit mode gating and no public listener; do not restart offline investigation. Preserve actual prior evidence, redact unnecessary connection identifiers in current docs, no history rewriting. Keep PR draft and return English report. No next task for Codex until available.

## 27. S.3 tunnel-only实证验收与 S.4 接续（2026-11-29）

**S.3单路SSH隧道中继概念验证PASS，公网直连与生产验收仍未完成。** [PR #5](https://github.com/RXY712200/UUUClass/pull/5) 固定head `dc7e472adfb03e9b2a79ca9412be5021d6f4a246`，draft/unmerged，相对3743bd1修改17个server-media文件。独立核对原始 [证据目录](https://github.com/RXY712200/UUUClass/tree/dc7e472adfb03e9b2a79ca9412be5021d6f4a246/modules/server-media/evidence/s3-live-20261129T073002) 内stdout、stderr、summary、relay.time、net-before/after、start/end；未独立执行或解码。Windows fixture sender经SSH tunnel及mTLS到VPS loopback 19443，relay READY、room state0、688发送/688推送、0 dropped/hash_mismatch/push_error，Windows receiver room state0、625 encoded frames/8,965,255 bytes；报告625 AU/45 IDR/SPS/PPS及FFmpeg后验解码625帧1080p，原始流hash A269DA1F07532CD4F838C24DCB259A7B145936052AC9FCFEEC4CC005B74D76E2 未独立重算，图片未独立读取。688和625差值不能归因为已证实的起止窗口差异或网络丢包，需同步窗口/逐帧归因。源码设计及计数支持中继不主动解码重编码，未证明云供应商内部不转码。没有实际WGC/实时播放/跨机器端到端延迟/120观看者/长期稳定性证据。

原始GNU time: user2.97s + sys0.76s / elapsed约53.02s = 7%单逻辑核平均，即双vCPU总容量约3.5%，不是整机7%；peak RSS58104KiB约56.74MiB为被测relay命令峰值，不是整机或含SSH的资源消耗。eth0接口差值RX10,526,193/TX11,487,816 bytes，按53.03秒约1.59/1.73Mbps，为接口全量非严格进程归因，loopback各10,006,396 bytes。15个独立进程线性外推仅relay RSS约851MiB，实际894MiB物理RAM仅剩约43MiB供系统与其他进程，因此不能直接放大到15；RSS含共享页，不能直接当总物理占用，须测PSS、MemAvailable及cgroup/进程组资源；CPU线性仅假设。初次编排Node路径失败，receiver曾启动后终止，relay未join；修正后一次实际媒体传输成功。计费必须包含前次可能入房receiver而非忽略；报告估计合计低于4 participant-min，未独立核对实际账单/逐角色精确时间。后续先无云preflight编排路径再执行，任何启动失败停止并报告，不自动重试。实测53秒正常退出，timeout 60s + kill-after5s不是严格60秒硬上限。Node DEP0123 IP作为SNI弃用警告需使用符合规范的IP SAN验证（不关闭证书验证）。保留已脱敏当前证据，不重写历史。

### 27.1 S.4 finite assignment — measured multi-publisher capacity (Harness)

Continue PR #5 from dc7e472; preserve S.1–S.3 source, evidence and native VPS environment. Goal: reuse one encoded input for multiple independent RTC publishers with bounded resource cost and isolation, compare teacher direct multi-publish versus one-ingest VPS distribution. Do not implement new encoder, second generic media framework or production UI. S.4 is staged offline/native characterization and separately authorized real tests, not an automatic expansion to 15 applications.

1. Inspect the exact Linux Server SDK supported multi-engine API (`createRTCEngineMulti` identified at S.1), its official constraints, thread safety, distinct AppId/room/credentials, error/callback/teardown isolation. Compare one process/multiple engines versus isolated process-per-AppId with shared immutable encoded buffers and bounded per-destination queues. Reuse existing S.2/S.3 framing, source and receiver; minimize adaptation. Do not claim the exported symbol proves multi-AppId support. Document provenance, actual APIs and limitations. Slow/failing destination must not stall or corrupt others; IDR recovery per destination, no unbounded queue/retry, validate hashes/sequence and independent joins/leaves. Avoid copying shared payload where SDK ownership permits; verify actual memory contract.
2. On the already authorized VPS perform finite offline/no-room characterization of 1,2,3,5 and larger logical output counts only within resource guardrails; actual native loader/engine-init where official semantics guarantee no cloud room usage and separate approval if initialization has external side effects. Distinguish mock sinks, loaded SDK, initialized engines, active live publishers and viewers. Capture baseline MemAvailable, RSS/PSS, CPU per-core vs system, disk/network, queue peaks, OOM/swap, actual wall time and cleanup. Set conservative fail-closed threshold before starting, preserve SSH; propose at least 200MiB available margin and stop on sustained pressure, do not force 15 processes on 894MiB. No swap changes, package purchases or persistent services. Consider multi-engine memory sharing but measure rather than assume.
3. Prepare secure ignored local configuration for UUUCLASS01 and UUUCLASS02, one test room and one publisher/subscriber per AppId (four distinct room-bound credentials as required by each application). Reuse valid 01 credentials; request owner prepare only 02 credentials after config path is ready. App display name != actual AppId. Verify official RTC multi-application terms, package allowances and permitted use; official per-AppId monthly 10k and ordinary free-package 1080p 1:1 are documented at https://docs.volcengine.com/docs/real-time-communication/resource-package?lang=zh ; this does not by itself establish permission to shard one classroom specifically to aggregate free quotas. Do not assume permission, bypass billing or create more applications. If policy is unresolved, offline work can proceed, obtain owner/provider clarification before multi-AppId live tests.
4. STOP before live room joins or security-group/public listener changes. Initial proposed two-AppId bounded experiment: same encoded stream, one publisher and one subscriber per app, max60s per role including cleanup, explicit fresh total budget (propose8 participant-minutes conservative margin), valid free package status and owner approval. Reuse SSH tunnel first for controlled capacity proof; public direct ingest requires distinct scoped authorization and test. Validate paths/process supervision offline first, no auto-retries even on launch failure; include every room join in budget. Actual 3/5 and higher counts require evidence-based resource gate and fresh scoped budget/authorization, not implied by two-AppId permission. Report end-to-end decoded frames per destination, independent counters, resource measurements and exact time/traffic. Compare direct vs relay without claiming representative performance from nonmatched tests. 120 real media viewers, 15 engines, quota enforcement and long runs remain later evidence.
5. Return a concise English report with exact head, actual evidence, chosen candidate architecture, limitations and next owner inputs. If owner inputs missing, end after offline readiness, no Goal or repeated polling. No other module edits, no release/merge. Codex remains unavailable; Harness may take separate A task after server work or genuine external blocker under §26, but not simultaneous conflicting edits.

### 27.2 S.4 workload and capacity amendment (owner-approved, before task execution)

This amendment supplements §27.1 and overrides its target scale wherever they conflict. Preserve all 15 existing applications. The preferred capacity target is 13 simultaneous AppIds, 14 is optional expansion if measured headroom permits, and 15 is retained as a spare/not a mandatory simultaneous target. Neither 13 nor 14 is an authorization to start that many live publishers. Actual safe capacity must follow measurements, not a predetermined number. Keep the 120-student product goal unchanged; evaluate the resulting students-per-app distribution and quota/accounting implications separately.

Existing S.3 synthetic fixture is 1920x1080 H.264 High/yuv420p, nominal 15 FPS, target 1.5 Mbps (reported ~1.7 Mbps MP4), 4 seconds repeated, GOP 15, no audio. It is not a representative recorded classroom session and target pacing is not measured delivered FPS. Extend the finite offline characterization to cover 1080p at 10 and 15 FPS, target 1/1.5/2 Mbps, using existing FFmpeg tooling. Include representative static code/text, scrolling/editing and screen transitions, and a higher-motion case; use nonprivate synthetic or authorized local screen recordings. Verify measured encoded bitrate, AU size distribution/IDR peaks and actual sending/receiving rate, not merely header metadata. Avoid a full Cartesian product of live tests: use a small representative selection after offline screening and explicit authorization. Measure PSS/RSS, system MemAvailable, CPU and traffic, queue delays and per-destination isolation; retain at least the proposed 200 MiB available-memory guardrail pending better measured justification. Include other OS/SSH/teaching transport headroom. Stop before unsafe pressure; no swap changes, no forced 13/14/15 live launch. Explore SDK multi-engine sharing first and compare isolated process architecture with matched workloads. Initial live test remains two AppIds with fresh scoped budget/credentials and provider-policy confirmation as in §27.1; scale only after evidence and separate authorization. No new application, purchase, public listener or retry by default. This is one finite S.4 task, not a new phase or a requirement to repeat S.3.

## 28. S.4 native research checkpoint and production-safe candidate (2026-11-29)

[PR #5](https://github.com/RXY712200/UUUClass/pull/5) fixed head `15ca4bdad51d127f18ed36c450847e88f9cc794b`, draft/unmerged; 21 changed files relative to dc7e472, all server-media. Independently reviewed S4.md, s4_engine_probe.cpp, s4_resource_probe.sh, baseline/13-engine output/time, process-summary and workloads evidence. Accept the measured engine-only/shared-runtime and synthetic workload research, NOT S.4 live capacity acceptance. No independent execution. All multi-engine probes use one AppId, one shared callback handler, internal create/destroy multi API, no rooms. 1/2/3/5/8/13 RSS 34976/36544/38440/41956/46632/55060 KiB; 13 initializes/destroys 13, errors0, exit0, 6.83s, 30% of one logical CPU including startup/teardown, not sustained CPU. 13 peak53.77MiB, 1 peak34.16MiB, difference19.61MiB. Baseline /proc MemAvailable527212KiB =514.86MiB (report's "~527 MiB" conflates kB and MiB). No live publisher capacity extrapolation. Memory script checks before/after, not continuous; no committed guard trace proving minimum throughout, process wait_status ignored, no hard supervisor for process loop and partial PSS sample cannot characterize crashing processes. Same-AppId process proxy even uses createRTCEngineMulti for --engines 1, not ordinary documented lifecycle; crashes at 3/5/8 reported, raw failed stderr/exit logs not committed here. Do not attribute crashes to AppId reuse without proof. Six 1080p fixtures actual1.15–2.43 Mbps, max IDR27798–62956 bytes (27.1–61.5 KiB), 10/15fps window47/66 frames in 5s including handshake, not steady-state delivery; fixture generation commands and raw timing not yet provided. 13 preferred/14 optional/15 spare and 120 student product target unchanged.

Public documentation checked: https://docs.volcengine.com/docs/real-time-communication/rtc-linux-api-details?lang=zh and https://docs.volcengine.com/docs/real-time-communication/rtc-linux-api-overview?lang=zh describe ordinary createRTCEngine/destroyRTCEngine; no verified public support for this pinned Linux Server internal multi lifecycle. https://docs.volcengine.com/docs/real-time-communication/create-and-manage-apps?lang=zh describes separate projects/business isolation, https://docs.volcengine.com/docs/real_time_communication/effectpackage-4?lang=zh per-app allowance, https://docs.volcengine.com/docs/real-time-communication/audio-video-call-billing?lang=zh subscription-based billing. None establishes permission to shard one classroom for pooling free packages. Obtain explicit provider clarification before live cross-app use; do not infer permission from lack of prohibition. Ordinary documented API is the default production candidate; internal API remains research-only unless vendor confirms support and lifecycle constraints. Owner has not yet authorized S.4 live, a new credential transfer, or public port.

### 28.1 S.4 finite continuation (Harness, no live authorization)

Continue existing PR #5 at 15ca4bd, do not repeat completed engine-only table or S.3. Build the smallest two-destination fanout candidate around the proven S.3 path, one ingress (SSH tunnel/mTLS loopback), one bounded immutable AU source, independent worker processes using documented createRTCEngine/destroyRTCEngine, per-worker bounded queues/IDR recovery/error/exit isolation, no duplicate encode and no need for multiple teacher network streams. Prefer existing OS/IPC facilities and S.3 wire/queue; avoid production overhaul, hidden API in production path, or arbitrary extra modules. Worker-level failure must not stop healthy output; exercise deterministic slow/stopped/crashing worker with offline sinks and exact per-destination hashes/order, bounded queue/cleanup. If official SDK initialization has external effects, do not call it without requisite scope; no cloud join in this task. Prepare a real two-distinct-AppId documented lifecycle experiment after owner provides actual 02 AppId, not another same-AppId internal proxy. Provide an ignored local configuration template/path for two applications and separate room/publisher/subscriber credentials, reuse existing 01 if valid, do not create/print/request more credentials than necessary, no actual secret transfer without approval. Repair supervisor to continuously sample MemAvailable, PSS/RSS, process count/CPU and exits including every crash, with 200MiB floor and bounded cleanup, external deadlines including termination grace, fail-closed on missing measurements; preserve raw sanitized failing logs and workload reproducibility. Fix documented unit discrepancies; no assertion of all-time memory margin from before/after. Correct S3 sender IP-SNI deprecation with valid identity checks if required for this continuation, no bypass. Do not force 13 live or rely on hidden API. Finish offline implementation/validation and return exact next inputs, bounded two-AppId run plan (proposed8 participant-minutes, 60s each including cleanup, no retry), report in English, stop before live; if provider permission remains blocked, report it clearly and then await separate A-stage assignment under §26. No new purchases, apps, public listener/firewall, release/merge. 

### 28.2 Owner-directed dynamic resource admission amendment (2026-11-29)

Replace fixed operational publisher counts and a universally fixed memory threshold with measured, configurable, adaptive admission and resource protection. The owner prefers dynamic behavior because actual classroom resource pressure cannot be completely represented by synthetic experiments. 13 AppIds remains a research/planning target, 14 optional expansion and 15 spare; none is a mandatory startup count or live authorization. No dynamic rule may expand the separately authorized AppId, participant-minute, network or cost scope.

For the current S.4 experiment retain the conservative 200 MiB MemAvailable floor as a provisional safety gate, NOT a universal production constant. Use actual MemTotal and MemAvailable (consistent units), process-group PSS/RSS where available, memory growth/peak and uncertainty, Linux PSI (when supported), CPU saturation, queue age/depth, output pacing, network and worker health. Record baseline OS/SSH/business service requirements; require projected post-admission available memory above a configurable reserve equal to the greater of a proportionate reserve and measured absolute headroom. Include incremental startup/IDR/transport bursts, do not extrapolate solely from idle-engine RSS. Unknown/invalid/stale telemetry fails closed for expansion. Admit incrementally, serialize concurrent admissions, verify post-start resources, use hysteresis, sustained healthy/pressure windows and cooldown to avoid thrashing; sudden critical shortage or hard-floor violation triggers immediate experiment stop/protection without waiting for a trend. Example policy for research, not immutable product defaults: expansion considered only with >35% available and projected reserve/other signals healthy for ~30s; 25–35% maintain; <25% block new admissions; <15% reclaim idle resources if safe; <10% critical emergency. The stricter absolute research floor takes precedence at every level. Tune windows/thresholds from evidence and keep externally configurable with validated safe bounds. CPU/network/queue latency or health can block expansion independently of memory. Never reclaim active classroom publishers merely to satisfy a percentage, and never silently disconnect students. First cancel pending expansion/reclaim idle workers and bounded obsolete frames, preserve healthy streams and business/control-plane state, notify the teacher and fail safely on unavoidable exhaustion; test recovery and prevent oscillation. Do not move students across AppIds or open new cloud rooms autonomously in S.4. Do not claim 120 users or 13 active publishers validated by an adaptive controller.

Integrate this amendment into the existing finite §28.1 offline fanout/supervision task, using small deterministic simulation/tests for growth, transient spike, sustained pressure, missing metrics, concurrent admissions, cooldown, failed worker and cleanup. Avoid implementing a large general-purpose scheduler or repeating completed native probes. Distinguish experimental guardrails from future production admission policy. If the previous task is already running, apply at its next safe task boundary rather than interrupting or duplicating it. No live RTC authorization added.

### 28.3 Memory-only admission and safe worker retirement (owner scope correction)

Overrides §28.2's multi-resource admission scope. The owner explicitly wants a simple memory-only runtime controller, not CPU/network/PSI/queue-health-based autoscaling. CPU/network/queue observations may remain experimental evidence and existing correctness bounds remain; they are not additional runtime resource admission signals. Do not deploy Kubernetes, earlyoom, systemd-oomd, a monitoring platform, a global OOM killer, or alter swap/system settings. Borrow established mechanisms from Linux MemAvailable (https://docs.kernel.org/filesystems/proc.html), Kubernetes soft/hard eviction and reclaim hysteresis (https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/), systemd-oomd sustained pressure (https://www.freedesktop.org/software/systemd/man/latest/oomd.conf.html), EarlyOOM graceful/forced termination (https://github.com/rfjakob/earlyoom), and LiveKit connection draining (https://docs.livekit.io/transport/self-hosting/distributed/); their defaults are not validated project thresholds.

Use only MemTotal/MemAvailable as runtime resource input, monotonic time and existing worker/subscriber lifecycle state for decisions. Configurable provisional production thresholds: start consideration above 35%, block starts immediately below 25%, reclaim idle instances after 10s continuously below 25%, emergency immediately below 15%. Retain the stricter 200MiB absolute floor throughout current S.4 experiments; no actual reduction without evidence/owner review. Projected post-start memory must stay above the active reserve including measured incremental startup peaks and margin. Use conservative estimates until measured. Initial sampling ~1s, healthy observation ~5s, only one pending start at once, observe at least ~5s after confirmed readiness before next start, use ~30s recovery after pressure before restarting. Values configurable/testable, not claimed optimal or guaranteed sufficient. Start only on actual classroom demand, within authorized capacity/credits; no speculative auto-start of all 13–15. Do not assign students to a pending new worker until ready and post-start memory check passes. If a start pushes memory below the admission safety reserve, stop/rollback that new uncommitted worker first, bounded graceful SDK leave/destroy then exact owned process termination if required. Missing/stale telemetry blocks expansion. No rapid restart loop, preserve current useful streams.

Retirement priority: cancel pending start; reclaim workers with confirmed zero assigned/active viewers after a short configurable idle period (initial suggestion 30s, do not interpret stale/unknown state as zero); mark occupied workers draining/no new assignments; end normally when no viewers remain. Keep teacher/control-plane and classroom identity/history intact. In emergency, if idle rollback insufficient, explicitly signal teacher; stop minimum necessary owned media worker (prefer least affected viewers when reliable; deterministic fallback), remeasure and preserve remaining streams. Never kill arbitrary system processes or silently remove student classroom identities. Video interruption is possible and must be reported. No promise of safe automatic cross-AppId migration: it requires fresh authorized app/room credentials, available receiving publisher/capacity and an acknowledged client switch; when memory permits, make-before-break, otherwise explicit temporary video interruption. Same-AppId publisher relocation to teacher or another host is a future fallback candidate requiring actual supported credential/session handover, network and resource validation; not part of S.4 offline implementation. Do not build migration infrastructure now. Never bypass quota or authorizations.

Integrate the simpler policy into existing §28.1 finite offline fanout task; deterministic tests for normal start, misestimated start/rollback, transient versus sustained pressure, idle reclamation, emergency, unknown subscriber state, manual stop/drain, no restart oscillation, missing telemetry and cleanup. Use existing worker supervisor and lifecycle facilities, minimal state, no additional framework. S.4 live remains gated. If task already running, apply at safe boundary; do not restart completed work. 

### 28.4 Deterministic AppId selection, quota accounting and explicit viewer presence (owner amendment)

Owner has not yet executed the prior S.4 continuation prompt. Combine §§28.1–28.4 as one finite task; §28.4 refines worker selection and retirement in §28.3, not a new phase. Memory remains the only runtime resource-pressure signal; usage/allowance and viewer state are existing admission/retirement business inputs, not additional resource-monitoring systems. Preserve 13 planning target/14 optional/15 spare and 120 students. All cross-AppId live operation remains gated on provider permission, actual package balance and explicit authorization; no quota evasion, new applications or purchases.

Maintain independent durable per-AppId conservative participant-time accounting, including publisher, subscribers, overlapping joins, uncertain disconnect intervals and failed/aborted joins; reconcile with provider-authoritative usage and billing rules when available, never treat stale/missing remote usage as verified free capacity. Normalize consumed/available allowance ratios if allowances differ, enforce hard approved budget, account for publisher overhead, avoid unnecessary idle publishers. Prefer already-running eligible workers with headroom and greater verified/conservatively estimated remaining allowance for new viewers; consider viewer capacity and continuity before balance. When starting a new worker choose eligible unused AppId with largest normalized remaining allowance (stable identifier tie-break). No random worker choice, no forced migration simply for equal quotas. Where all workers become idle, retire all after idle delay rather than keep unnecessary publishers. For a pending failed start roll back that worker first. For normal pressure choose confirmed-empty workers first, then workers with the fewest affected active viewers; among equally disruptive eligible candidates choose higher consumed allowance fraction (or smaller remaining usable budget), then stable deterministic tie-break. Re-evaluate after each retirement. Never assume remote accounting or usage can be overridden by local counters.

Add explicit viewer presence confirmation as a narrow offline/testable retirement policy, not surveillance or periodic attendance grading. When sustained memory pressure requires reclaiming an occupied/uncertain worker and there is time above the emergency floor, use existing student UI/transport in future integration: display nonblocking but visible Chinese prompt “服务器内存紧张，请确认是否继续观看教师屏幕” with 10-second countdown and “继续观看” button; optionally explicit “暂不观看” action. Send only to the candidate worker's viewers, not all 120 by default; use unique challenge IDs bound to classroom, worker, current session generation and monotonic deadline, one outstanding prompt per viewer, idempotent responses, no locks held while awaiting answers. Confirmed yes protects that viewer from ordinary retirement, explicit decline or deadline with no response permits releasing only that viewer's media subscription (not classroom enrollment, attendance record, exercise, draft or teaching identity). Lack of response is NOT proof of absence or inattention; disconnected/missing/unacknowledged prompt delivery is unknown, not a confirmed no. If product later elects timeout-release, ensure prompt delivery acknowledgement, visible explanation and explicit easy rejoin, no punitive attendance consequences. Actual passive viewers may fail to respond; record timeout as timeout only. Preserve confirmed viewers, close publisher only after all remaining subscriptions are confirmed released/zero and atomic recheck under lifecycle authority, not merely one viewer timeout. If still occupied, drain/no new assignments and try other candidates; no forced transfer for balancing. Do not introduce a new random attendance-check feature or behavior scoring: log only necessary challenge issue/delivery/response/timeout and media lifecycle events, minimize retained identifiable data and treat as operational evidence, not presence proof. No actual classroom/student UI changes in server-media branch; implement minimal abstract state-machine/offline tests and document future integration contract. If hard emergency floor crossed, do not wait ten seconds: cancel pending start, stop idle worker, then least-disruptive owned worker only if necessary, notify teacher, preserve teaching plane, remeasure; interruption possible and must be explicit. Reconnect/transfer only through authorized viable target and acknowledged media switch, no automatic migration infrastructure.

Add deterministic tests for unequal allowances, stable tie-breaks, stale billing, publisher overhead, repeated/replayed prompt, timeout/yes/explicit decline, undelivered prompt, late response, race with new assignment/reconnect, partial responses on a worker, all viewers released, emergency preemption, manual drain and no classroom identity loss. Use synthetic counters and fake clock, no paid/live tests. Avoid introducing general scheduler, new monitoring stack, or unrelated A-stage edits. Report exact evidence and remaining integration needs, stop before live authorization.

## 29. Independent Harness windows and current continuation checkpoint (2026-11-29)

Owner directs parallel independent Harness contexts rather than blocking all work on one long conversation or waiting for Codex quota. Existing server-media window already received §§28.1–28.4 instruction; owner reports task underway, with context pressure/possible pause. Remote PR #5 still at `15ca4bdad51d127f18ed36c450847e88f9cc794b` when checked; no later implementation/acceptance inferred from owner report. Preserve that window's local uncommitted work and existing VPS/test credentials. Do not duplicate or restart S.4 from another window. If its context requires replacement, first save exact local branch/HEAD, uncommitted diff/status, completed steps, commands/results, pending steps, artifacts and owner gates into a sanitized handoff, commit/push appropriate nonsecret work to its own branch, then resume in a replacement window from actual state; never transfer secrets in handoff.

Owner-approved new Harness window may work concurrently on a separate A checkout, with no dependence on server window conversation. Codex remains unavailable; no new Codex assignments. Current remote fixed candidates: A PR #1 `8622dcdcd74145a4a063ad1fa0a9aea11a290358` (CI failure documented §25.1); C.1 PR #3 `f1277e2cb5b5657870621f017cd02c36febb8d5a` pending integration; S PR #5 `15ca4bdad51d127f18ed36c450847e88f9cc794b` S.4 continuation already assigned; P PR #6 `4aedcaf1a5b00565fdd5285efa23829e5a1b6cdc` deferred. All draft/unmerged. P original branches preserved. S.2 single-app proof and S.3 single-app tunnel proof accepted within their existing bounds, S.4 only native/offline research accepted, two-AppId live gate remains. First stable server route per §19; 120 student limit; 13 AppIds planning/14 optional/15 spare; memory-only admission, deterministic quota-aware retirement and 10-second explicit media-presence challenge per §28.4. No new live authorization, port changes, purchases, merge/tag/release. Main roadmap remains coordinator-owned.

### 29.1 New independent Harness window — finish A-stage candidate (finite assignment)

You are the A-stage implementer replacing temporarily unavailable Codex, not the S.4 implementer or project coordinator. Use a separate local clone or isolated worktree with a distinct path and working directory from the existing server-media checkout. Do not switch/clean/reset the other window's checkout, copy its ignored configs, or share mutable build directories. Verify repository RXY712200/UUUClass, remote PR #1, branch phase-a/local-teaching and exact starting head 8622dcdcd74145a4a063ad1fa0a9aea11a290358. If changed remotely or local uncommitted work conflicts, stop and report without overwriting. No force push. Use existing branch/PR #1, not duplicate A implementation. The roadmap is on main; read the specified pinned roadmap via GitHub or git show without merging main just to read it.

Context budget: read project requirements in PROJECT_HANDOFF.md, roadmap §§1–3 (A scope), 7, 8.1–8.2, 10, 19, 21.1, 25.1 and 29.1, then A branch README/A_CORRECTIONS.md and actual production/test/workflow code. Latest requirements override old conflicting decisions. Do not read entire historical S/P/C investigation or restart initial A research. Relevant source and reproducible evidence take precedence over implementer reports. Retain mature dependencies/reuse and existing Chinese teaching UI. Review A as a complete local teaching product against actual current requirements, not merely the listed prior defects.

1. Confirm baseline CI failure at exact run 46199131891: npm ci/test, syntax, audit, desktop-smoke and desktop-recovery-smoke passed; desktop-editing-smoke.cjs:103 native webContents.capturePage produced UnknownVizError, subsequent packaging steps skipped. Inspect actual job log, source and Electron/Playwright environment. Determine root cause if reproducible; distinguish runner graphics/capture readiness from real blank preview or UI defect. Keep native pixel validation meaningful. Do not delete/skip/soften the failing assertion or replace it solely with DOM checks, mark CI green by masking errors, or repeatedly rerun without evidence. If a runner-specific capture limitation is proven, choose supported equivalent actual rendered-pixel evidence and document equivalence. Reproduce locally where possible.
2. Independently review the current A implementation end to end, including F13–F20, local 120 mixed admission/eviction and unknown resume, authority privacy/session fencing, roster/history, exercise publication/deadline/autosave/immutable submission, cross-exercise pending saves, source/provenance, full-document HTML/CSS sandbox, teacher CSS policy, external named CSS reference and nonempty CSS hide protection, default collapsed preview and native rendering, thumbnails/120 gallery, backup recovery, Chinese UI, installation/portable path. Check actual behavior and race/error boundaries, not just report/test names; use targeted adversarial regression cases where warranted. Fix attributable A-scope blockers and regressions, retain previously accepted behavior/evidence, distinguish deferred limitations and new scope. No unrelated redesign or arbitrary feature growth. A local logical capacity/portable demo is not physical 120-client network or stable installer proof. Do not implement RTC, VPS, S.4 memory/quota controller or actual media presence dialog; preserve future integration contract only. No edits in other modules/branches or main roadmap.
3. Run one coherent finite validation suite on final candidate: unit/security/session/thumbnail tests, actual Electron desktop workflows, editing/native pixels, recovery and local 120 gallery, audit, build and portable smoke; existing CI on pushed revision. Preserve failed attempts and final results with raw sanitized logs/screenshots, exact source hashes and commands. If CI not complete when report is ready, state exact run URL/status without polling indefinitely. No persistent Goal, repeated unbounded testing or unnecessary re-audit of unrelated modules. If genuine external blocker prevents completion, stop with precise reproduction and remaining action rather than burn context.
4. Update A correction report and relevant docs/evidence in PR #1. Commit/push normally to phase-a/local-teaching, preserve draft and prior evidence; no merge/tag/release. Return English report with starting/final SHA, changed files/scope, product-level review findings and fixes, raw test/CI links, unresolved issues and explicit acceptance limitations. Coordinator performs separate acceptance; do not self-declare production PASS. If near context exhaustion, save a bounded continuation checkpoint before stopping; no new task until coordinator reviews.

Concurrency boundary: new window works on A only; existing window works on S.4 only. Both may read the same public roadmap but neither updates main or other branch. C.1 integration after A independent acceptance; B/D/P tasks separately assigned. No separate application authorization implied.

### 29.2 Owner correction — A-stage code/function-only scope (2026-11-29)

This owner instruction overrides conflicting visual/graphics validation and page-review requirements in §29.1. Harness window 2 is responsible for implementation and source-based verification of the existing A teaching application's functional correctness, not visual design, screenshot-based assessment or subjective review of page appearance. The owner will personally inspect actual pages, rendered visuals and presentation quality later and request specific changes if needed. Do not infer visual quality from screenshot/image recognition. Do not redesign layout, styling, colors, menus or the existing teaching UI on the implementer's initiative. Preserve current UI and all previously implemented functionality. Functional UI wiring changes are permitted only where necessary to fix a demonstrable functional defect, with minimal scope and explanation.

Continue §29.1's separate checkout/branch, actual requirements and source reading, bounded review of authority/session/privacy/roster/exercise/save/submit/recovery/120 local logical capacity, HTML/CSS validation and preview isolation, functional editing controls and named CSS behavior, thumbnail generation and other A code functionality. Use source inspection, unit/integration assertions, programmatic DOM and application-state/IPC checks, actual Electron functional smoke where feasible, and machine-readable logs. These can validate functional rendering input, sandbox rules, expected DOM/computed styles, thumbnail creation and lifecycle without evaluating visual appearance. Do not ask Harness to view screenshots, judge visual quality, adjust pages from images, produce new visual evidence, or chase native-pixel/capturePage-only failures. Existing screenshot/native-pixel evidence stays in history; no need to regenerate it. Do not discard or silently weaken existing visual assertions to manufacture a green CI. Known exact-head CI failure UnknownVizError at native capturePage in desktop-editing-smoke.cjs:103 is explicitly deferred for owner-side visual verification; record it and separate the functional editing checks from optional/deferred visual-only capture checks if needed to run the remaining functional suite and packaging. Any workflow/test change must transparently label visual verification as deferred, preserve the original visual test/evidence in a runnable form, and report functional and visual outcomes separately. If another failure affects actual functional operation, fix it within A scope. No claim that visual rendering or full previous CI gate passed when not tested. Do not spend context on graphics-environment research for the deferred screenshot failure.

Deliver functional code corrections and verification (including real Electron interactions where relevant, no screenshot interpretation), exact test outputs/commands, changed files, residual functional issues and explicit owner visual-check handoff. Existing PR #1 remains draft, no release or other module changes. A functional candidate can be reviewed separately from later owner visual acceptance. If window 2 has already started §29.1, apply this narrower scope at the next safe boundary, preserve completed work, stop further visual tasks, and do not restart. S.4 window 1 assignment is unchanged.

## 30. S.4 offline candidate review and concrete execution-path gate (2026-11-29)

PR #5 fixed head `575ab1ef5bc00c749bc70fe8888bf10845e7c312`, draft/unmerged; 17 changed files relative to 15ca4bd, all server-media. Independently read S4_TWO_APP_RUN.md, s4-offline.txt, controller/fanout/Node process supervisor/shell supervisor and their tests, fake worker, sender TLS options. Reported 20 passing tests and VPS two-engine-probe supervisor smoke are retained; not independently rerun. Accept as useful offline primitives and test scaffolding, NOT completed native two-publisher implementation. No native RTC worker/fanout entrypoint or connection between policy primitives and real lifecycle in this diff. ProcessFanout hardcodes tests/fake-s4-worker.mjs, which echoes supplied hash rather than recomputing payload; tests use one-byte fixtures. Shell supervisor launches both commands immediately, before sampling, not sequential gated admission. No committed native supervisor samples.csv/exits.txt in this revision. No S.4 live approval or secret transfer. S.3 single tunnel proof remains accepted; A window unchanged under §29.2.

Concrete blockers (not new product scope):
- M1 memory: MemoryAdmission.lastValidAt unused; no sample timestamp/gap validation; ratios outside physical range accepted; reserve uses static policy.memTotalBytes (default zero). pressure reclaim immediately true, not sustained10s; pressureSince reset on healthy/maintain, canRestart checks time since pressure began rather than recovery, and is not called by StartGate. StartGate.begin does not enforce admission; confirmReady re-subtracts startup estimate after start and requires expansion threshold; readyAtMs never reset so next begin permanently denied even after canStartNext. Tests encode incorrect recovery behavior and do not actually begin a second worker.
- M2 selection/accounting: new-AppId filter permits missing verification/staleness flags and ignores nowMs; running worker selector lacks stale/verified/hard-budget/remaining-positive checks. Empty retirement tie uses workerId only instead of consumed fraction; draining empty worker excluded. QuotaLedger memory-only, no durable per-app persistence, interval dedup/active accrual/reconciliation or integrated hard budget; chargePublisher lacks validation. No retirement controller binding selections to atomic current occupancy/release. Preserve policy from §§28.3–28.4, no extra resource monitor.
- M3 presence: issue defaults delivered=true, no explicit delivery ACK lifecycle; respond accepts omitted generation, has no caller/viewer binding; resolveWorker aggregates all historical challenges by worker ID without current classroom/generation/round filter, so old responses can conflict with new sessions. Undelivered stays outstanding forever, challenge maps unbounded; exact deadline and reconnect/new assignment races not covered. Never release a confirmed viewer or classroom identity; offline abstract media contract only, no actual UI work.
- M4 fanout: shared mutable Buffer despite immutable claim; no recomputed hash/strict sequence validation, no payload/byte cap, drop-to-IDR recovery or destination-specific synchronization; queue.length excludes in-flight frame. drain schedules promise chain on every publish; settle/close may hang on sink that never resolves. stop/crash retain queued buffers. Need bounded latency and cleanup, reuse S.3 queue/wire rules instead of new media protocol.
- M5 process: fake ACK only; readiness timer marks ready without child handshake; JSON parse/child stdin errors and malformed/mismatched ACK not handled; duplicate sequence/worker ID, queue ACK shift races, no write/backpressure timeout, no bounded stop/exit wait, unbounded hashes log. Native shell starts both first; bash -c PID cleanup may miss descendants, deadline includes no guaranteed termination grace, trap lacks EXIT, wall-clock not monotonic, status samples may miss descendants/crashes. No binding of memory, quota and presence decisions to actual owned-worker operations. Sender IP-SNI change retains checkServerIdentity/rejectUnauthorized; no independent TLS negative-path run.

### 30.1 Finite correction and real executable offline path (Harness window 1)

Continue PR #5 from 575ab1e; no rewrite, no broad new research, no repeat of S.1–S.3 or engine-only capacity table. Primary objective: deliver a runnable one-ingress/two-isolated-publisher candidate (documented ordinary createRTCEngine/destroyRTCEngine, NOT hidden multi lifecycle), with the same executable worker path usable in offline no-room mode and gated live mode. Reuse S.3 native relay SDK publish/room/framing/hash/queue code and mature OS IPC, minimally adapt the existing S.4 controller rather than building a second framework. Provide concrete launch/config commands, exact ownership/process-group cleanup and explicit READY from worker. Native compile/link/load and offline test with actual 1080p H.264 fixture (including IDR recovery and bad hashes) through one mTLS loopback ingress, fanout and both real worker binaries in no-room mode. No RTC join or new credentials necessary for this offline proof; if native API init has external effects, use no-init/no-room test mode and report limitation. Fake sink/process tests remain supplementary, not evidence of real SDK publish. Correct M1–M5 attributable defects and test actual operation, not only helper returns; implement minimal durable quota accounting and presence/media lifecycle contract without new student UI or migration framework. Keep memory-only operational control, 200MiB temporary floor, sequential admission/rollback/10s sustained pressure/30s recovery, deterministic quota-aware selection and 10s delivered presence challenge; no active-user disconnection except explicitly reported emergency under existing rules. Production real SDK quota reconciliation and product media UI remain later gates; missing/unknown values fail closed. Record actual supervised process exit/kill/timeout, sample logs, bounded queues, input/output SHA256/sequence, exact source hashes and commands; retain failure evidence. One finite offline validation round plus targeted fixes, no Goal/polling. If existing constraints make a real runnable offline path impossible, report concrete blocker, don't label fake-only harness ready for live. No live RTC, no APP_02 credential transfer, no public listener/firewall change, purchases, other branch edits, merge/tag/release. Return English report and exact two-AppId configuration field names, proposed run command and preflight gate. Owner/provider permission, valid tokens, verified allowance, fresh 8 participant-minute/60s per-role authorization remain separate; 13 preferred/14 optional/15 spare unchanged.

## 31. Codex restored; parallel B-stage assignment (2026-11-29)

Owner reports Codex quota restored and requests new work. Supersedes the temporary Codex pause in §§25–30, without interrupting the existing Harness assignments. Verified remote draft/unmerged heads: A PR #1 `efea30e5d8784401156a8db6e2f33aae27bf61ae` (six changed files relative to 8622dcd; not yet independently accepted), C.1 PR #3 `f1277e2cb5b5657870621f017cd02c36febb8d5a`, S PR #5 `575ab1ef5bc00c749bc70fe8888bf10845e7c312` (Section 30.1 assigned), P PR #6 `4aedcaf1a5b00565fdd5285efa23829e5a1b6cdc` (deferred). Harness 2 remains A owner under §29.2, Harness 1 remains S owner under §30.1; do not take their mutable checkouts or branches. Codex receives independent B.1–B.3. C.1 product integration follows A review; B.4/S.6/D integration follows compatible component contracts and review. First release server-only (§19).

### 31.1 Codex finite assignment — B.1–B.3 native local screen media

Use a separate Windows clone/worktree from A/S/P workers. Create a dedicated branch `module/local-screen-media` from the pinned main containing this assignment, with a draft PR and changes restricted to `modules/local-screen-media/`. No edits to other modules, root application, shared workflows or main roadmap. If branch exists, inspect and preserve its work; do not overwrite/force push. Read PROJECT_HANDOFF.md, roadmap §§3 (B),7,19,31 and relevant existing media contracts/code. Donor references are fixed read-only P candidate 4aedcaf and S candidate 575ab1e, not merge targets. P evidence/media/MEASUREMENTS.md records real 640x360 VP8 synthetic playback but physical WGC failed 0x80070005 in automated session; it is not a verified native 1080p capture result. S.2/S.3 prove fixture H.264 delivery/decode, not real-time screen encoding or playback. Inspect P native sender/capture and client presentation code and S `docs/INGEST_PROTOCOL.md`, `src/s3_sender.mjs`, `src/s2_rtc_probe.cpp` before implementation; derive compatibility from actual code. Follow §19.2: compare actual reusable Windows Graphics Capture/DXGI, Microsoft official WGC samples, OBS capture/encoder code, FFmpeg/Media Foundation, existing Piik paths; pin provenance/versions/licenses and reuse suitable legal components rather than implement capture/codec algorithms from scratch. Do not import entire OBS or unneeded P2P stack; do not copy GPL/restricted SDK material absent rights.

Fixed scope:
1. B.1: establish a working Windows screen/window capture path for owner-selected sources; explicit start/stop, frame dimensions/stride/timestamps, resize/minimize/source disappearance and resource release. Reuse proven native facilities; if noninteractive session cannot capture a real desktop, preserve exact error and supply a bounded owner-run interactive command with clear source selection. Do not pretend synthetic source is real capture; no silent screenshot capture, audio, recording, camera or remote control.
2. B.2: encode once into H.264 Annex-B access units compatible with S.3 framing (SPS/PPS on IDR, monotonic timestamps, keyframe request, bounded payload/queue, low latency; no audio). Target 1920x1080, configurable 10/15 FPS and nominal 1/1.5/2 Mbps; evaluate 0.8 Mbps if useful, report actual measured rates, frame timing, IDR size and drops. Prefer hardware encoder using supported Windows hardware/API; probe availability and identify actual selected backend, use clearly labeled software fallback if necessary; preserve aspect ratio/text clarity, do not falsely claim hardware acceleration or performance on older teacher PCs. Produce a reusable local source contract consumable by existing sender without modifying S branch or generating two encoders. Synthetic fixtures only for repeatable correctness; actual captured screen test separately where authorized.
3. B.3: receive local encoded stream and decode/present in a real native or existing compatible playback surface using mature decoder; verify actual decoded frames and frame-presentation callback/metrics, start/stop, first IDR, loss/drop recovery, resize/restart, bounded buffering and failure cleanup. Do not substitute post-run file decode alone for live playback. Local test transport/IPC only, no cloud RTC joins, VPS, new network/firewall changes or campus scans. Reuse existing playback if compatible; choose smallest practical demonstrator, not production Electron integration. Provide interface for S receiver encoded callback and B.4 future Electron adapter; no A UI edits. Preserve existing A color/design baseline for future integration; no aesthetic redesign. Use automated numeric/functional rendering evidence, optional screenshots only if useful, not screenshot-driven tuning.
4. Validate finite native build, local end-to-end with real capture if available and synthetic separately, format/IDR/sequence/hash and decoder counts, actual FPS/bitrate/latency and CPU/RSS/GPU/backend where measured; do not claim glass-to-glass latency without synchronized measurement or all hardware coverage. Exercise abnormal source stop, invalid data, slow consumer, memory/queue bounds and process cleanup. Record commands, source hashes, raw sanitized logs, dependencies/licenses and exact remaining owner interactive actions. Keep scope B.1–B.3, no B.4 or full integration, no unrelated UI, no speculative redesign. Finish finite task, report real blockers rather than repeated research/testing. Commit/push normal dedicated branch and draft PR, English report with exact head, source/reuse choices, per-step status, actual evidence and limitations; no merge/tag/release. Coordinator independently reviews and assigns next task.

## 32. A functional gate and S.4 native path review (2026-11-29)

### 32.1 A teaching candidate

[PR #1](https://github.com/RXY712200/UUUClass/pull/1) fixed head `b9e2697eea972a2d0b822e28e9cd8a713800ee06`, draft/unmerged, ten files changed relative to 8622dcd. Independently checked the actual gateway match and main-frame IPC fixes, report, workflow and exact-head [CI run 46213703173](https://github.com/RXY712200/UUUClass/actions/runs/46213703173), job141192884012. Functional job success, 35/35 unit tests, syntax/audit, actual Electron local120 logical/gallery, recovery, functional editing, packaging and portable smoke pass; visual non-gating step actually failed UnknownVizError, verified in job log, not passed despite step conclusion success. This scope change was explicitly authorized in §29.2. Harness local Electron minimal app crashes before ready 0xc0000005 as reported; actual desktop checks on CI. No independent executable run or visual assessment. Accept functional regression gate for tested scope, not unconditional completion of original A requirements. The latest self-report identifies historical correction copying and diagnostics limitations. Actual UI history review loads HTML/CSS but not all named-CSS metadata and does not set correction source for historical copy; domain validateSource supports historical classroom/exercise/student submission. PROJECT_HANDOFF §3.4 requires viewing arbitrary submission/source/error information and copying arbitrary student code to correction exercise. This is an actionable functional completeness issue, not a visual defect. Do not infer that every HTML syntax warning is a rendering failure or implement automatic grading. No further graphics/screenshot investigation.

### 32.2 Harness 2 — final targeted A functional closure

Continue existing PR #1 from b9e2697, independent A checkout, retain §29.2 scope and Codex style baseline. Close the actual remaining §3.4 functional gap: use existing review/copy path for current AND historical immutable submissions; preserve full HTML/CSS mode/filename (including legacy rendering), correct classroom/exercise/student provenance, teacher-only attribution, anonymity to students, source immutability, existing publication/deadline rules. Reuse existing preview/authority; provide narrowly scoped meaningful review diagnostics for actual validation/render/load failure and relevant named CSS reference issues using existing parser/runtime, distinguish warnings from actual failure, no new parser/automatic grader or student script execution, no arbitrary redesign. If a diagnostic is unsupported by sandbox/runtime, state that limitation rather than invent errors. Use functional DOM/state and regression assertions; preserve existing visual check as non-gating/deferred. Check related authorization and historical provenance as needed, run one coherent functional suite and portable path; use Windows CI where local Electron unavailable, no repeat whole-project audit or pixel tests. Commit/push PR #1 and return English exact-head evidence; stop for coordinator review. After A functional closure, next intended work is C.1 product integration, not more isolated A research. Owner visual acceptance remains separate. No merge/release or other branch edits.

### 32.3 S.4 native candidate

[PR #5](https://github.com/RXY712200/UUUClass/pull/5) fixed head `6ebaca1bed1a0ce2b83947142029a516aa50b0ff`, eight changed files relative575ab1e, draft/unmerged. Reviewed actual s4_native_supervisor.cpp, s4_worker.cpp and s4-native-path.txt. Accept native no-room path proof within reported limits: 70 actual fixture AUs accepted and both workers ACK70 with recomputed SHA256; ordinary SDK live lifecycle compiled, no live execution. No independent rerun/hash recomputation. Bad-hash raw evidence local only. Contrary to report wording, actual supervisor returns success if accepted>0 and each worker has at least one ACK; worker returns success if pushed>0, so corruption after first valid frame can exit0. Need explicit negative exit/log evidence. No changes in prior controller/fanout/supervisor JS or shell in this diff: M1–M5 not resolved merely by restating them. Native path itself has no memory/allowance controller integration; starts both workers before TLS validation/listener, READY prefix not exact, live config alone triggers join (no exact opt-in), no room state handler, no deadline across processes, sequential blocking write/ACK causes head-of-line blocking, SIGPIPE risk, no per-worker bounded queue or IDR recovery, keyframe callback ignored, header HELLO allocation before max bound, no ingress digest verification or timestamp/flag/HELLO validation, early-return cleanup leaks, inherited pipe FDs and child cleanup/exit attribution need attention. Never launch current live path. Do not declare actual worker isolation/resource admission passed by happy-path dual ACK proof.

### 32.4 Harness 1 — focused native path safety gate before live

Continue exact head6ebaca1, preserve real native two-worker proof. No additional broad engine research or artificial repeated mocks. Fix the concrete native execution-path blockers in §32.3 and §30 M1–M5 with minimal changes: explicit live opt-in at both entrypoints and verified config/budget gate before any SDK room join; offline safe default; bounded/validated HELLO, sequence/timestamp/flags/hash before dispatch; actual independent bounded queues/IPC and nonblocking or isolated workers, drop-to-IDR and keyframe signal reuse; exact readiness/room-state/SDK error and ACK validation; deterministic failure status (bad hash after valid AU must fail, no false success), SIGPIPE/FD ownership/RAII/worker groups and bounded full-process cleanup including all failure paths. Bind existing memory-only admission to actual sequential worker start/rollback and continuous floor monitoring, correct existing controller defects rather than add new scheduler; keep quota/presence abstract policy and minimal durable accounting scope from §30, production integration/reconciliation later. Prioritize working executable over feature expansion. Native offline acceptance: one valid 1080p path with two exact outputs, malformed/oversize/hash after valid frame, deliberately stalled/crashed worker with healthy peer progress and IDR recovery, refused unauthorized live invocation without SDK initialization, memory admission/rollback and deadline/cleanup evidence, raw sanitized logs with exact exit codes and no surviving owned processes. No new live RTC, App02 secret transfer, public listener, purchases or other branch edits. Commit/push normal PR5, concise English report. No live until coordinator review and provider permission/verified allowances/owner scoped approval. B Codex task §31.1 unchanged.

## 33. S.4 native isolation checkpoint and narrowly scoped live-test readiness (2026-11-29)

[PR #5](https://github.com/RXY712200/UUUClass/pull/5) exact head `3f7b2c4f4e44a80ac9e8894ee026f8a1ef88c8fa`, draft/unmerged; seven files changed relative6ebaca1, all server-media. Independently read actual native supervisor/worker, controller changes, S4_TWO_APP_RUN.md and s4-native-path.txt. Accept reported native offline normal67/67/67 exit0, slow83/46/83 with36 drops/keyframe requests exit16, bad hash after first accepted AU exit16, high-floor and unauthorized supervisor refusal exit3, within reported evidence. Dedicated per-worker writer threads and supervisor pre-dispatch video hash/timestamp/flags checks are genuine improvements. No independent native execution, no committed full raw logs/continuous trace or crash test in this evidence, no live room or 13-publisher capacity proof. Retain S.3 PASS and S.4 research proofs; do not repeat them.

The exact source still contradicts several claims of complete live safety: (1) worker ignores --allow-live rather than recording/checking it, config MAX_SECONDS/BUDGET are checked but not enforced as elapsed time; supervisor starts both live publishers before validating TLS credentials or authenticating sender, waits for READY prefix not exact and worker sets room handler nullptr, never confirms room state or handles asynchronous engine error/keyframe callbacks; (2) supervisor deadline starts after worker startup/handshake and neither guarantees 60s including teardown nor independently monitors memory during setup/stall/cleanup; before/after checks lack projected startup reserve and sustained observation, floor can be lowered via --floor-kb; (3) HELLO size is used to resize vector before 16-byte validation, codec not fully checked; early returns after thread creation can invoke std::terminate instead of cleaning workers; SSL EOF/truncated data can still count as success after earlier valid frames, STOP and exact ACK/child exit need verification; (4) write_all uses blocking pipe despite poll, stop_worker joins writer before closing pipe/signaling child; no full process-group termination/FD close-on-exec or parent-death fallback, group set but kill uses PID, cleanup does not reliably record exit status or allow graceful EOF/leave before SIGTERM; (5) overflow sets keyframe request but doesn't discard dependent inter AUs until a fresh IDR, needs_keyframe doubles as request flag and exchange/ACK can clear recovery state; queue bounded by count only; (6) controller still permits missing verification flags, ignores sample freshness, cooldown counts pressure duration, empty retiree sort ignores quota, presence/ledger remain abstract/in-memory. The latter are production S.5/S.6 gates; they need not all block a fixed, manually authorized, two-AppId test with no dynamic student assignment. Do not label them finished. Current code is NOT authorized for live. 

### 33.1 Final bounded pre-live gate for fixed two-AppId proof (Harness 1)

Continue exact 3f7b2c4; preserve native tests. Narrow scope to the safe **fixed two-publisher experiment**, not production autoscaler or complete classroom policy. Use existing S.3 code/guards and existing native S.4 implementation. Correct only directly relevant blockers above (1)–(5): strict opt-in both binaries, both configs validated including distinct allowed AppIds and positive bounded scope before any SDK init; TLS/HELLO authenticated/validated before room join, exact worker READY after successful room state and encoder start; propagate SDK errors/keyframe requests; pre-allocation HELLO bound/codec verification, explicit valid STOP or clearly identified failure, exact ACK and actual exit success. Monotonic whole-process budget starts before startup; external independent watchdog covering all owned processes and cleanup, hard 60s including teardown (use shorter soft run), no leaked process on any early return, failed spawn, handshake or signal; bounded nonblocking IPC/ACK and kill/wait ordering, exact process group/FD handling. Graceful EOF/leave first then bounded escalation. Require floor >=200MiB for this experiment, monitor independently at ~1s from before startup through teardown, conservative projected reserve and sequential post-ready observation with rollback; no autonomous expansion or participant migration. Preserve healthy output when a worker stalls and use existing S.3 bounded queue/drop-to-IDR semantics with separate recovery/request state, byte/count cap; demonstrate actual fresh IDR recovery after an induced gap. Never count a forced-kill/truncated/bad-hash run as success.

One finite validation pass with actual native executable and real fixture, including a normal run, a deliberately stalled/crashed peer, oversize/malformed HELLO, truncated stream and unauthorized live invocation (including env=1 without flag), low-memory/invalid configuration refusal, deadline/cleanup with actual exit codes and sample traces. Commit sanitized raw logs, exact commands and source hashes; no screenshots needed. Do not start RTC or request additional credentials, transfer secrets, change firewall, buy services, repeat engine-only research, or attempt 13 apps. If blockers remain, report them explicitly and stop; no more automatic correction loops. Return exact run plan, actual ignored configuration template fields for both publisher and receiver (not secret values), and evidence that gates are enforced. Provider permission to use multiple applications in one classroom, actual allowance/token validity and separate owner authorization for one run (8 participant-minutes total, maximum60s per role including cleanup) remain external prerequisites. Once offline readiness accepted, proceed to that owner gate rather than further generic offline research. Production durable quota/presence/retirement and dynamic scaling integration belong to subsequent S.5/S.6 acceptance, not waived. A Harness 2 and B Codex tasks unchanged.

## 34. S.4 native offline closure; external live gate (2026-11-29)

PR #5 fixed head `54f3a3a91ee5827b348a1c1d7ca78b21d7f1335d`, draft/unmerged; six changed files relative3f7b2c4. Reviewed actual native supervisor/worker and current evidence/run docs. Accept reported offline normal71/71/71 STOP and exits0/0, slow85/41/85 with three reported IDR recovery admissions, corrupt hash and truncated stream exit16, malformed HELLO exit13, unauthorized live and same AppId refusal exit3. Both binaries now check flag and env; supervisor checks distinct allowed IDs and authenticates HELLO before live workers; worker checks room state and encoder start. Per-worker byte/count queues and drop-to-IDR improve native isolation. No independent rerun, no raw per-frame/sample/exit traces committed in this diff; recovery counter is incremented at enqueue, not actual decoded recovery. No live SDK execution. Close repeated broad offline research; preserve exact candidate and move to scoped live preparation, NOT production PASS or current live authorization.

Residual directly relevant run constraints: internal hard_deadline starts early but does not cap spawn/SSL reads/drain/teardown or worker blocked reads; MemoryWatch only sets flag and main checks it at selected boundaries; startup observes 300ms rather than 5s and lacks projected reserve; supervisor accepts READY prefix; worker sends KEYFRAME line after ACK but supervisor expects next ACK, SDK keyframe control may fail; stop_worker can send STOP/close FD while writer is in flight, and success counters read before final teardown; supervisor/worker config parsers differ. Same-AppId/unauthorized tests do not demonstrate all timeout/cleanup cases. Do not present 60s per-role hard bound as already proven. Existing S.4 JS quota/presence policy remains incomplete and deferred to S.5/S.6. Do not add another broad correction task.

### 34.1 Live preparation only — owner and Harness 1

Official resource package docs (https://docs.volcengine.com/docs/real-time-communication/resource-package?lang=zh and https://docs.volcengine.com/docs/real-time-communication/audio-video-call-billing?lang=zh, checked 2026-11-29) confirm 10,000 free minutes per AppId/month, month-end settlement and pay-as-you-go after eligible allowance. They do not explicitly authorize sharding one classroom to aggregate free packages; seek provider clarification, distinguish two-app technical test from long-term billing arrangement. Verify actual current usage, package eligibility, token validity, and owner consent before live. No new app/purchase, secret transfer, or room join at this stage.

Harness 1 prepare one concrete bounded orchestration command for fixed two-AppId test using existing SSH tunnel and S.2 receivers, no more generalized controller work. Use a tested external per-role/process-group deadline and independent memory guard (start before any room process, soft stop early enough to clean within hard60s, kill owned groups only, check no survivors, fail if unavailable), validate both publisher and subscriber configs consistently before any join, 5s post-ready observation and conservative startup estimate, exact READY and handle asynchronous KEYFRAME messages separately from ACK; prevent concurrent STOP writes and confirm final exit status. Make only these narrowly scoped run-path fixes if needed; one offline watchdog/cleanup/IPC preflight, no repeat full S.4 research. Explicitly account for every attempted join, two publishers/two receivers, aggregate authorization cap8 participant-minutes, actual provider billing may differ. Report exact ignored local paths/field names and concrete command, source SHA, raw sanitized preflight output and any remaining blockers. Wait at authorization gate, no automatic live retry or new task. Owner can prepare credentials locally (never paste tokens into chat/repo); permission and verified allowance must precede transfer/use. If preflight cannot guarantee bound, stop; do not run. A/B windows unchanged.
