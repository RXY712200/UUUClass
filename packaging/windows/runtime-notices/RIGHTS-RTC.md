# Volcengine RTC runtime: primary sources, status and gate

Scope: what packaging may do with the Windows RTC runtime (our SDK-linked
`rtc-receiver.exe` and the vendor DLLs), and how that is separated from the
generic public software. This is a packaging decision record, not a legal
opinion and not a claim of approval.

## 1. Primary sources read

1. **视频云服务专用条款 — 实时音视频**, Volcengine, updated 2025-10-23,
   <https://docs.volcengine.com/docs/real-time-communication/video-cloud-service-terms?lang=zh>
   - §3.1: the service and development tools must not be used in products/apps
     "非经火山引擎授权" (not authorised by Volcengine).
   - §3.2: a non-exclusive, **不可转让或再许可 (non-transferable / non-sublicensable)**,
     time-limited, revocable licence **within the scope and quantity agreed with
     Volcengine**, to install and use the SDK/License for developing, building and
     deploying the customer's own product while holding a Volcengine key, and to
     merge sample code into that product during the service term.
   This is a scoped customer product licence. It is **not** an express blanket
   prohibition on all customer application bundling, and it is **not** proof that
   private redistribution is authorised.
2. **veRTC（SDK）协议 / veRTC（应用）协议** are listed as separate agreements on the
   same product; they were not readable from the public docs page here. Any
   redistribution question is governed by those or the signed agreement.
3. **SDK developer compliance guidance**
   <https://docs.volcengine.com/docs/real-time-communication/vertc-sdk-developer-compliance?lang=zh>
   requires relevant end-user privacy disclosure/consent before SDK
   initialisation. This is a provider requirement for the **operational** runtime
   and belongs to the owner/product integration review, not to packaging.
4. **Local evidence**: SDK **3.60.107.2100** archive (SHA-256 `3c90a7cb…63463d7`)
   contains binaries/headers/libs/model data and **no LICENSE, NOTICE, COPYING or
   redistribution statement** (`modules/server-media/docs/RIGHTS.md`,
   `modules/local-screen-media/evidence/b47/sdk-provenance.json`,
   `modules/server-media/evidence/windows-bin-layout.txt`).

## 2. Status

| Question | Status |
|---|---|
| May the generic public installer bundle the vendor runtime? | **Unconfirmed.** No written permission is recorded; the public generic installer does not bundle it. |
| Is public SDK bundling a release gate for the generic software? | **No.** Owner decision §216: public bundling is not mandatory and must not block the generic release. |
| Is a private deployment under an operator's own agreement available? | **Yes, conditioned on that operator's actual agreement.** Packaging provides the mechanism; the operator supplies the entitlement record. This is not legal clearance from this repository. |
| Does the generic installer need the vendor runtime? | **No.** Generic teaching + local screen mode work without it; RTC receive stays unavailable until an operator runtime is provisioned. |

## 3. Two technical mechanisms (no invented approval)

`packaging/windows/vendor-approval.json` is a **local, never-committed** record.
It must name the agreement/scope it relies on; a bare "approved" flag is refused.
It is optional for the generic software and required only for a build that
carries the vendor runtime.

- **Operator-provided runtime** (`mode: "operator-private"` + operator +
  agreementReference + scope): an operator that holds the Volcengine account
  provisions one private pack for its own machines
  (`runtime-pack.cjs`). This is the supported operational path today. The pack is
  private: never uploaded, never attached to a public release.
- **Approved public bundle** (`mode: "public-approved"` + agreementReference +
  scope): only if a later explicit owner decision chooses to bundle the vendor
  binaries under a written agreement. This is a technical option, not a goal and
  not a release requirement.

Both are mechanisms conditional on the applicable agreement; neither is asserted
as legal clearance by this repository.

## 4. What packaging enforces

| Build | Vendor runtime | Record | Result |
|---|---|---|---|
| `candidate` (default) | rejected if present | — | generic dev build, `local-encode-decode` |
| `public` + `UUUCLASS_FINAL_BUILD=1` | not required; if present, must match a public record | optional | generic software complete with lawful local media; vendor assets only with a matching `public-approved` record |
| `operator` | required (complete receiver + DLLs) | required, matching the pack | private operational runtime, `complete-rtc-operator` |
| any build with a pack whose manifest distribution/operator/agreement do not match the record | — | mismatch | **rejected** |

The pack's `runtime-rtc-manifest.json` records the distribution, operator and
agreement reference; the preflight cross-checks them against the record, so a
private pack cannot be presented as public by attaching an unrelated record.

## 5. Vendor inquiry (optional draft — no longer an owner action)

Owner decision §216 withdraws the mandatory vendor inquiry: the owner does not
need permission to distribute **its own** private infrastructure, configuration
or account, and public SDK bundling is not a product goal. The draft below is
kept only as an optional template if the owner later chooses public bundling; it
must not be sent without owner authorisation.

> 主题：非商业教学软件（私有部署）中集成实时音视频 Windows SDK 的授权确认
>
> 1. 若我方希望将 SDK 运行时 DLL 随**公开下载**的教学软件分发给不特定用户，需签署何种协议、具备哪些资质？
> 2. 学校/机构以**自有火山引擎账号**在自有设备上预置 SDK 运行时（同一内部安装包仅在本校设备分发），是否属于 3.2(1) 的"安装使用"范围？
> 3. 我方自行编译、仅在运行时依赖上述 SDK 的接收端辅助程序（不含 SDK DLL），能否随软件分发？
>
> 当前 SDK 版本 3.60.107.2100；软件不含任何火山引擎账号、AppKey 或 Token。

## 6. Codec obligations

Our FFmpeg stays the owned LGPL build with shipped corresponding source
(`SOURCE-OFFER.md`); H.264 **patent** questions are separate and unresolved. The
vendor's own codec components (`RTCFFmpeg.dll`, `bytertc_*_extension.dll`,
`openh264-4.dll`) are never redistributed by us.
