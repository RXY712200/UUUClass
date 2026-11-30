# 发布与分发准备（AtomGit + QUIVELD）

Status: 最终私有候选的发布准备与检查清单，不是公开发布批准。当前没有最终
版本号、签名私钥、经授权的安装包、AtomGit 发布或 QUIVELD 指针。任何
`<...>` 都是待所有者确认的值；不得虚构，也不得把测试版本或 fixture 当作
公开 Stable。

## 1. 两个发布阶段必须区分

1. **私有初始正式候选**：从最终统一固定 revision 构建教师/学生 x64 安装包，
   仅用于所有者授权的隔离安装、更新和物理 3–5 台电脑验收。此阶段不对外
   发布，不推进公开版本指针。
2. **公开 Stable**：只有在同一固定候选完成完整安装/更新、角色/数据保留、
   真实服务端/RTC（适用时）和物理验收，并取得所有者明确的发布、签名、权利
   和许可决定后，才发布 AtomGit 四附件并推进 QUIVELD。初始正式候选不等于
   公开 Stable，也不等于完整 Round4 验收。

## 2. 固定分发契约

- **单一来源**：AtomGit `https://atomgit.com/Phoenix3084/UUUClass`，tag
  `v{version}`，每个版本四个不可变附件（教师/学生各一个安装包和一个
  manifest）：
  - `UUUCLASS-{version}-teacher-x64.exe`
  - `UUUCLASS-{version}-student-x64.exe`
  - `UUUCLASS-{version}-teacher-x64.manifest.json`
  - `UUUCLASS-{version}-student-x64.manifest.json`
- **QUIVELD 指针**：
  `https://quiveld.com/assets/updates/uuuclass/version.txt`，UTF-8 文本、
  `MAJOR.MINOR.PATCH`、最多一个换行；`0.0.0` 表示没有公开版本。它是唯一
  最新版本选择器，不查询 AtomGit “latest release”。
- **信任**：构建时嵌入 Ed25519 公钥；先校验 manifest 签名、角色、架构、
  版本、声明的大小和 SHA-512，再下载安装器；下载完成后再次校验实际安装器
  的大小和 SHA-512，二者一致后才允许执行。安装器 URL 必须等于稳定的
  角色/版本附件。HTTPS 重定向仅限契约允许的 AtomGit/文件 CDN 主机。
- 具体更新窗口、下载/校验/安装和失败进入应用的实现，见 D3
  [packaging/windows/README.md](../packaging/windows/README.md) 与
  [DEPLOYMENT.md](../packaging/windows/DEPLOYMENT.md)；本文不复制其代码细节。

## 3. 发布前正确顺序

以下顺序是硬约束：**完整安装/更新和物理验证必须先于公开发布/指针推进**。

1. 从最终统一固定 source revision 构建教师、学生 x64 私有候选安装包；记录
   版本、角色、source SHA、大小/SHA-512 和构建日志。使用 test-only 版本时
   必须明确标记，不能作为最终版本决定。
2. 在隔离路径、隔离安装目录和隔离用户数据上执行实际安装、启动、角色识别、
   数据保留、失败退出和完整包更新验证；不得覆盖所有者现有应用或真实数据。
3. 使用同一私有候选完成所有者授权的真实服务端/媒体、真实加入、教师/学生
   课堂、教师断线/重连/新课堂、统计/历史和普通退出验证，以及 3–5 台物理
   电脑验收。首个完整正式产品要求服务器媒体/RTC 门禁，不能把本地-only
   演示当作完整正式产品验收。
4. 修复并重新构建后，重新执行第 1–3 步中受影响的部分；不得用旧候选或
   fixture 结果替代。
5. 所有者确认最终版本、公开版本、项目许可/EULA、供应商 SDK/编解码器权利、
   Authenticode/签名决定和发布密钥 custody。
6. 用批准的私钥对最终安装包计算大小/SHA-512，离线签名两个角色 manifest；
   将四个附件上传到 AtomGit tag；验证匿名下载、重定向、大小、哈希、签名、
   角色/版本。
7. 只有四个附件全部验证通过，才把 QUIVELD 指针推进到同一版本；先发布/后
   安装验证的顺序禁止。修复发布更高版本，绝不重签或替换已发布版本。

## 4. 当前可确认的事实

- 15 个 AppId 和 15 个 AppKey 的填写、单账号 AK/SK 范围是所有者报告；内容/
  唯一性、IAM 权限、账户额度、供应商 entitlement 和真实宿主尚未由独立
  运行验证。不得在文档中展示这些值或声称已经可付费播放。
- D2 的服务端部署工具和配置模板已经准备，但真实 VPS/供应商/token/RTC
  操作未授权，不能用 synthetic Scheduler/SQLite 或 SDK-free 测试证明真实
  发布可用。
- D3 已准备 Windows 打包、完整包更新、媒体运行时候选集和权利门禁；但最终
  安装包尚未从统一固定 head 构建，实际安装/更新/签名未完成。供应商
  `rtc-receiver.exe`/SDK 再分发仍未批准，不能把本地编码/解码或 fixture
  宣称为完整 RTC。
- 当前项目版本 `0.1.0` 只是源码/测试版本，不是最终发布版本；最终版本、
  公钥、私钥、AtomGit 账号状态、真实主机和 QUIVELD 内容均未确定。

## 5. 产物和权利边界

- 教师/学生安装包为按用户安装、角色独立应用，升级保留数据；最终安装/
  卸载/升级行为以 D3 的固定候选验证为准。
- 必须保留 Electron/Chromium、JS 依赖、项目通知、D3 的 FFmpeg LGPL
  corresponding source/source offer 和第三方文本；不得删除 notices。
- 供应商 RTC SDK/`rtc-receiver.exe`、frp 二进制、系统 GPL FFmpeg、私有
  `.uuuconfig`、AppKey/token、测试证书、签名私钥和课堂记录不得混入公开发布。
- 供应商权利以 D2/D3 的实际权利文件和所有者授权为准；官方服务条款/SDK
  文档是证据，不等于无限再分发授权。项目范围许可/EULA、编解码器专利/
  版税、Authenticode 和最终发布密钥仍待所有者决定。

## 6. 仍未完成/需外部输入的发布门禁

- 最终统一候选与统一固定 revision、最终版本号。
- 所有者授权的真实 VPS/Linux 部署、15 槽实际服务端检查、供应商额度/
  权限和真实 RTC；首个完整正式产品必须完成这些服务器媒体门禁。
- D3 最终运行时载荷、完整 RTC 接收权利/供应商批准、最终打包和实际安装/
  更新/回滚边界。
- 物理 3–5 台电脑验收、教师/学生真实课堂验收。
- 最终项目许可/EULA、签名密钥、Authenticode、AtomGit 上传、QUIVELD
  推进和公开 Stable 发布授权。

本文件只准备可复用的发布契约和顺序；不构建、不签名、不上传、不发布，也不
替代独立资产/权利/物理验收。
