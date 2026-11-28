# UUUCLASS — 当前开发路线与并行集成契约

日期：2026-11-28（北京时间）
状态：当前项目规划基线；不是产品发布或验收报告。
历史需求来源：[PROJECT_HANDOFF.md](https://github.com/RXY712200/UUUClass/blob/4bee7f51bdc142b611a7c9714a5b038719e68a78/PROJECT_HANDOFF.md)。

## 1. 生效规则与需求变更

本文件仅在明确冲突处覆盖原交接文件，其他已确认需求继续有效。后续明确的所有者决策优先。不得把旧交接文件中服务器候选、阶段顺序、姓名要求恢复为现行要求。

- Windows 教师端与学生端均可安装独立软件；标准安装向导，运行时无需用户安装开发环境。
- 一位教师、最多 106 名学生（107 个参与者）。教师是唯一屏幕发布者；没有声音、麦克风、摄像头、录像、远控或监考。
- 教师一键创建、结束课堂；自动发现优先，手动 IP 加入为保底。学号为字符串身份标识，姓名不强制。支持名单文件导入、多段学号范围生成、前导零。正常每个会话绑定一个学号，异常可见；不做考试级身份认证。成员在线、媒体播放、签到、交卷状态相互独立。支持多次随堂签到、名单与交卷对照。
- HTML/CSS 编辑与实际网页预览、题库、模板、出题、发布、权威计时、自动保存、提前交卷、到期或教师主动收卷、不可变提交、106 项作品墙、实际渲染与原始代码批阅、匿名纠错练习、历史本地持久化，均为第一版要求。保留原交接中的可靠性、隔离及隐私要求。
- **取消所有独立服务器部署路线**：无云服务器、独立物理服务器、免费 VPS 或第三方必需基础设施。教师电脑可运行本地课堂权威服务和媒体协调服务；这不属于被取消的独立服务器。
- **校园网直接分发与学生协助 P2P 分发均须交付**，不得以其中一种代替另一种。直接分发可使用单播或经验证的组播；P2P 的学生端自行评估转发能力及提出上游偏好，优先适合节点，随后使用条件较差但仍可安全转发的节点。不得强迫无法连接、无物理容量或不愿转发的节点。所有优先节点不足时扩大安全候选、在容量内分配、允许教师直连并明确失败。
- P2P 与校园网是分发拓扑而非互斥物理网络；P2P 不能凭空穿越 AP 隔离、ACL 或不可达网络。无可用路径时必须诚实报错；不关闭防火墙或 TLS 检查。
- 项目整体许可证仍未决定。优先合法复用成熟实现，保留所有第三方许可、署名与修改记录。

## 2. 角色及并行开发

| 角色 | 职责 |
|---|---|
| 所有者 | 目标、需求、优先级、最终授权 |
| ChatGPT | 总体架构、具体源码与函数级设计、统一接口、风险判断、独立审查与 PASS/FAIL |
| Codex | 教学主程序工程实施；不负责另造媒体系统 |
| DeepSeek Harness | 独立 P2P 媒体模块工程实施；不负责另造教学应用 |

执行者接到明确施工指令后持续完成授权步骤。架构负责人先确定上游版本、调用链、改造位置、接口与验收标准，避免把系统设计转交给实施者。实施者仍须发现并修复本范围遗漏，不得仅以指令列出的缺陷为全部验收范围。日常沟通中文，工程实施指令与报告英文。源码及可复现证据优先于报告。普通缺陷在原步骤内修复。

## 3. 固定阶段大纲（阶段顺序不等于执行串行）

### A — 教学业务功能（Codex）

- A.1 开源教学项目搜索、源码/许可审查、选择性复用。
- A.2 HTML/CSS 编辑与安全离线实时预览。
- A.3 出题、题库、模板、答题、计时、保存、可靠交卷与状态恢复。
- A.4 106 项作品墙、实际渲染、原始代码批阅与纠错来源保留。
- A.5 学号名单、成员、签到、差异检查及可用历史记录。
- A.6 师生端本地整合、真实桌面运行、离线、安全、持久化、异常与 106 逻辑会话验证。

A 阶段不得因网络或媒体开发而延迟。其本地替身不代表真实跨电脑通信。
PR #1 的已审查固定版本 1d0bbfb1a2af3baf71a3d6ed7095e850a1c986e7 为 FAIL；保留成果，在原分支整改。主要问题：复用不足、IPC 全操作隐私过滤、身份重绑/重启恢复、异步保存竞态、无效同步写盘、签到生命周期、作品墙刷新、纠错来源、题库选择、长学号精度、历史 UI、106 作品渲染与真实 Electron 运行。此清单非穷尽。
2026-11-28 上传规划前观察到分支已推进至 a87970355cc5172aa2e3c8ec8042c3f1f71caafb；该新头尚未独立验收。

### B — 本地屏幕功能

- B.1 复用 Windows 原生屏幕采集与资源释放。
- B.2 一次编码；比较 H.264/VP8、1080p、10/15 FPS、0.8/1/1.5/2 Mbps（实验起点，不是已通过指标）。
- B.3 本地接收、解码、播放与恢复帧。
- B.4 Electron 中开始/停止广播、选择来源、观看及答题界面接入。

B.1–B.3 可由并行 P 模块成果覆盖，经独立验收后复用，禁止重复实现。B.4 由后续集成工作完成。

### C — 双模式通信与分发

按最新细化顺序：
- C.1 课堂业务通信：教师权威状态、可靠请求/确认、鉴权、重连、版本及幂等。
- C.2 自动发现与手动 IP 加入；失败诊断。
- C.3 校园网直接分发，教师是唯一媒体源，不选择学生中继；单播/组播及回退需实际验证。
- C.4 客户端转发能力自主评估及候选偏好。
- C.5 P2P 多级分发、动态重选、故障恢复、模式选择。
- C.6 双模式 106 观看者及业务通信容量、资源、故障隔离验证。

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
- P.5 扩展至 106 观看者，真实协议媒体与故障测试。
- P.6 独立模块接口、独立 Windows 演示、构建与交付证据。

### Git 与文件所有权

| 分支 | 所有权 |
|---|---|
| main | 仓库级规划、已授权集成成果 |
| phase-a/local-teaching | Codex 的 Electron 主程序、教学业务；现有 Draft PR #1 |
| module/p2p-media | DeepSeek 独立模块；计划另建 Draft PR |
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
| internal/server/protocol/constants.go、src/shared/protocol.ts | 当前人数限制均为 20；扩展 106/107 时同步所有衍生边界、消息大小、配置与验证；不得将单节点 fanout 同步扩大到 106 |
| src/client/native/{native-viewer-peer,media-bridge,media-ingress}.ts | 复用原生播放桥接；隔离展示视图 |
| scripts/{app-browser-fanout-gate,app-native-host-gate,app-local-gate,app-media-gate,media-lifecycle-gate}.ts | 扩展现有验证，复用原生 relay 与路由 fixtures |

Piik 的 teacher-hosted 控制器协调路由并保证原子容量预留；客户端自行判断并提出候选偏好，不等同于教师手工固定树。学生优先 PREFERRED，其次 FALLBACK，UNAVAILABLE 不可强制。优先转发的节点耗尽再尝试其他安全节点和教师直连；重试与切换须有界。每个观看者最多一个已提交上游，根可达、无环；暂时的切换重叠不得超出物理限额。质量未知且满足硬限制可归为 FALLBACK。原生单表示测试默认禁用可导致额外编码的 relay derivation。不复用 internal/media/inputroute/relay.go 作为视频转发（它属于输入传输）。禁止 SFU 外部依赖、公共隧道及必需公共 ICE 服务。不可仅隐藏音频与远控界面，须关闭实际调用/协商路径。

### 校园网直接分发及课堂通信（技术预案，未授权复制 GPL 源码）

- [MatrixClass 固定源码](https://github.com/MatrixClass/MatrixClass/tree/26bc370167c767fab344272525252c9268dcf65a)：GPL-3.0。internal/transport/multicast.go 的 BroadcastMulticast、startMulticastReceiver、processIncomingMulticastPacket、sendNACK、serveNACK、sendFallbackToSessions；discovery.go 的 StartBeaconBroadcaster、ListenDiscoveryFiltered；internal/media/capture_windows.go 的 CaptureScreenScaled。参考组播、重传与单发回退设计；项目许可未决，暂不复制其代码。
- [GiaoScreenSharing 固定源码](https://github.com/wangke0809/GiaoScreenSharing/tree/f4f8ac15d5f1641d05ee6534e910bfd2e1e0cb4d)：Apache-2.0，UDP 组播、差分 JPEG；仅作为组播实验对照，非已选生产编码。
- [Veyon PR #1187](https://github.com/veyon/veyon/pull/1187)：未合并，作者报告 56 台有线设备树状转发；中继退出导致子树断开，故不直接采用。
- Piik 的 buildCandidatePlans 可作为教师直连模式候选限制的改造点；实际 106 直连容量和组播兼容性待验证。
- 课堂可靠消息通信优先候选 [Socket.IO](https://github.com/socketio/socket.io)：Server、io.use、connection、emitWithAck、timeout、connectionStateRecovery、disconnect；业务可靠性仍靠持久化 ACK、操作 ID、版本与幂等，不把库的重连当必达保证。
- 自动发现优先候选 [bonjour-service](https://github.com/onlxltd/bonjour-service)：publish、find、unpublishAll、destroy；发现不是认证；手动 IP 保底。
- 安装及测试候选 electron-builder/NSIS、Playwright；版本及适用性待核实。

Electron/CodeMirror 教学基础仍须阶段 A 验收。所有上游尚未在本项目独立构建或压测成功；局部源码阅读并不证明最终技术可行。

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
| viewer.join | 教师 endpoint、opaque classroom ID、media authorization |
| viewer.leave | 退出媒体会话 |
| media.getStatus | 实际连接及播放状态 |
| relay.getStatus | 能力分类、当前上游、下游数量、余量及状态 |
| relay.setPolicy | 转发能力策略及偏好设置 |
| diagnostics.getSnapshot | 诊断、资源及拓扑快照 |

异步事件覆盖 host readiness、viewer connection state、first decoded frame、interruption/recovery、relay capability change、upstream change、recoverable/fatal errors。具体事件命名由 contracts 定义。请求 ID 用于关联确认。媒体授权独立于学号；不传名单、签到、答案、历史或教师业务秘密。最终接口必须可独立启动、测试、关闭，主程序通过适配器而不是直接访问 Go/C++ 内部对象。校园网直接模式未来与 P2P 共享媒体生命周期接口，其额外模式参数在正式集成前确定；当前契约不假装已实现直接模式。

## 7. 验收、集成及证据

- A 与 P 分别独立验收；不能用另一模块进度替代自身缺失。验收范围以产品全部相关需求及实际代码为准。固定 SHA、diff、测试/CI、实际日志、复现命令与原始数据，不仅检查报告。
- P 容量测试 1/10/30/60/100/106 观看者，区分拓扑模拟、真实媒体订阅、物理设备；fanout 先试 2/3，保留真实物理容量。覆盖优先/备用/全部备用/无可用、并发请求、过期偏好、重复、循环拒绝、容量耗尽、节点断线和子树恢复、重新加入、停播、非法报告、授权、丢包/延时、释放资源。记录首帧、CPU/内存、教师及中继流量、恢复时长、画面文字可读性。不得宣称 106 真机已通过。
- C/D 分别验证两种拓扑；校园网真实可达性、组播支持、无线吞吐与延迟须实测。不得用 loopback、第三方报告或模拟替代实地证据。
- A 与 P 的执行者只提交和推送各自授权分支、各自 Draft PR、报告和证据。优先 GitHub 固定链接，生成的大型二进制优先构建产物，不进历史。不得提交真实学生信息和凭据。
- A/P 通过后由 ChatGPT 设计集成分支与契约测试；检查两分支实际差异与依赖，协调适配器、统一安装和生命周期；合并 main、tag、Release 需对应授权。任何尚未验证或阻塞项显式记录，普通修复留在既定步骤。
- 当前不需要继续搜索或申请独立服务器。本文件不是运行结果；P 分支在本文件写入前尚未出现在远端，不能宣称已实施。阶段 B/C/D 尚未完成。
