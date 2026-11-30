# Volcengine RTC runtime: primary sources, conclusion and gate

Scope: can UUUCLASS distribute the Windows RTC receive runtime (our SDK-linked
`rtc-receiver.exe` and/or the vendor DLLs) to end users? This note records the
primary sources actually read, the conclusion, and what packaging therefore
enforces. It is a rights determination for packaging, not a legal opinion.

## 1. Primary sources read

1. **视频云服务专用条款 — 实时音视频**, Volcengine, last updated 2025-10-23,
   <https://docs.volcengine.com/docs/real-time-communication/video-cloud-service-terms?lang=zh>
   (the same agreement the roadmap points at as
   `docs/volcengine.com/docs/real-time-communication/video-cloud-service-terms`).
   The relevant clauses, quoted verbatim:

   > **3.1** …您知悉并同意，为了双方合作的安全，本服务及开发工具不允许应用在非经火山引擎授权的产品、应用或网站上，也不允许更改、调用或恶意访问火山引擎提供的接口程序代码。

   > **3.2** 除另有约定，火山引擎特此授予您一项非排他的、**不可转让或再许可的**、有时间限制的、可撤销的、仅在本服务支持的国家/地区…的普通许可：
   > （1）为开发、构建和部署您产品目的，在获得火山引擎密钥期间，与火山引擎服务连接过程中，**在火山引擎同意的范围和数量内安装使用**火山引擎提供的SDK或License等；
   > （2）在服务期限内将火山引擎提供的示例代码按照您需求修改并合并到您产品中。

2. **Sidebar agreements on the same product**: 「veRTC（SDK）协议」 and
   「veRTC（应用）协议」 are listed next to the service terms as separate
   agreements. They are the place where a specific SDK redistribution grant
   would appear; they were **not** readable from the public docs page in this
   task and no redistribution grant was found in the public material. This is a
   genuine gap, not an approval.

3. **Local asset provenance** (read-only): `modules/local-screen-media/evidence/b47/sdk-provenance.json`
   pins the Windows SDK **3.60.107.2100** (archive SHA-256
   `3c90a7cb…63463d7`); `modules/server-media/docs/RIGHTS.md` records that the
   downloaded archives contain binaries, headers, libraries and model data but
   **no LICENSE / COPYING / NOTICE / redistribution statement**;
   `modules/server-media/evidence/windows-bin-layout.txt` lists the 12 vendor
   DLLs, including `VolcEngineRTC.dll` (49,897,800 B) and `RTCFFmpeg.dll`.

## 2. Conclusion (packaging decision)

- The public term is an **install-and-use licence for the customer's own
  product, non-transferable and non-sublicensable, scoped and quantity-limited
  by agreement**. It does not contain an express redistribution grant, and the
  SDK archive itself carries no redistribution text.
- Therefore a **public installer must not contain the Volcengine runtime**
  (`rtc-receiver.exe` or the vendor DLLs). We do not claim otherwise, and no
  approval is invented.
- The supported lawful path today is a **private operator deployment**: the
  operator (school/owner) holds the Volcengine account and agreement, obtains
  the SDK itself, and provisions one runtime pack for **its own** machines.
  Packaging produces and validates that pack once; there is no per-student SDK
  setup, no teacher secret and no downloader.
- **Public bundling would require written permission** (for example through the
  veRTC SDK agreement or a commercial arrangement). If the owner obtains it, the
  same pack can be recorded as `public-approved` and pass the public final gate.
- Codec obligations: our FFmpeg is the owned LGPL build with corresponding
  source; H.264 **patent** questions are separate and unresolved. The vendor's
  own codec components (`RTCFFmpeg.dll`, `bytertc_*_extension.dll`,
  `openh264-4.dll`) are vendor-provided, are never redistributed by us, and are
  covered by the vendor's terms, not ours.

## 3. What packaging enforces

| Build mode | Vendor runtime in payload | Required record | Result |
|---|---|---|---|
| `candidate` (default) | must be absent | — | claim `local-encode-decode`; teaching-only |
| `public` + `UUUCLASS_FINAL_BUILD=1` | required | `public-approved` | claim `complete-rtc` |
| `public` + final, no approval | — | missing | **gate fails** (`final public build requires a public-approved vendor record`) |
| `operator` | required | `operator-private` (operator + agreement reference) | private pack, claim `complete-rtc-operator` |
| `operator` without payload | — | — | **gate fails** |

`packaging/windows/vendor-approval.json` is the only switch. It is never
committed, and packaging refuses to infer approval from the presence of a binary.

## 4. Owner / vendor inquiry (prepared, not sent)

Send through the owner's existing Volcengine commercial channel or console
ticket — do not contact the vendor from an executor session.

> 主题：非商业教学软件（开源自托管）中集成实时音视频 Windows SDK 的授权确认
>
> 我们是学校课堂使用的免费教学软件 UUUCLASS（Windows 教师端/学生端，局域网 + 学校自有服务），希望确认以下三点：
> 1. 是否允许将 VolcengineRTC Windows x64 SDK 的**运行时 DLL**（VolcEngineRTC.dll、RTCFFmpeg.dll、bytertc_*_extension.dll 等）随本软件安装包**分发给最终用户**（免费、非商业）？
> 2. 若不允许，学校/机构以**自有火山引擎账号**在自有设备上预置 SDK 运行时（由我们提供同一份内部安装包，仅在本校设备分发）是否属于 3.2(1) 的"安装使用"范围？
> 3. 我们自行编译的、仅在运行时依赖上述 SDK 的接收端辅助程序（不含 SDK DLL、也不包含可反编译的 SDK 代码）是否可以随软件分发？
>
> 如需单独签署 SDK 分发协议或提供书面授权，请告知具体流程与条款。附：当前使用 SDK 版本 3.60.107.2100；软件不含任何火山引擎账号、AppKey 或 Token。

Ask for: written permission scope (public redistribution vs private
deployment), any required notice/attribution text, and the applicable agreement
name/version. Record the answer in `vendor-approval.json` with the agreement
reference when it arrives.
