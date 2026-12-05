#ifndef Online
  #define Online "0"
#endif
#ifndef BootstrapDir
  #define BootstrapDir "..\..\online-bootstrap"
#endif
; UUUCLASS role setup (Inno Setup 6). One user-facing Setup.exe per role.
;
; Human-facing naming rule: everything an ordinary user can see uses
; "UUU课堂（教师端）" or "UUU课堂（学生端）" — installer title, completion-page launch
; option, Start-menu and desktop shortcuts, Windows Installed Apps entry, the
; uninstaller and the client window title. Internal file names (UUUClass.Native.exe,
; the staged Node core) stay unchanged because updates and references depend on them.
;
; WebView2 Evergreen Runtime policy (PROJECT_ROADMAP §280–§285):
;   * detected before any file is written, for the machine (HKLM, both views) and
;     the launching user (HKCU); never bundled, downloaded or installed by UUUCLASS;
;   * invalid values such as 0 / 0.0.0 / 0.0.0.0 are rejected;
;   * when absent/damaged a Chinese dialog offers "前往微软官网下载" (opens the
;     official page, copies the address as a fallback and keeps the window open),
;     and "退出安装"; the user installs from Microsoft and reruns this Setup.
;
; VC++ x64 runtime: a sufficient installed v14 runtime is reused; the bundled
; Microsoft redistributable runs only when missing/older and is never uninstalled
; by the UUUCLASS uninstaller.
;
; Installation location: a clean production install defaults to the 64-bit
; Program Files under UUUCLASS\Teacher (or \Student) and can be changed in the
; wizard. A genuine same-role upgrade keeps the previously chosen directory.
; The unelevated fixture build (TestMode=1) uses its own AppId, product name and
; user-level directory so it can never pollute or inherit the production install.

#ifndef Role
  #define Role "teacher"
#endif
#ifndef AppVersion
  #define AppVersion "0.2.0"
#endif

#if Role == "student"
  #define DisplayName "UUU课堂（学生端）"
  #define RoleDir "Student"
  #define DefaultAppId "{{7F3D2B10-5A62-4C8E-8D31-9B0E4C1A0B02}"
  #define BaseOutput "UUU课堂-学生端-Setup-x64"
  #define PublishDirDefault "..\..\publish\student"
#else
  #define DisplayName "UUU课堂（教师端）"
  #define RoleDir "Teacher"
  #define DefaultAppId "{{9E5C4E49-6C4B-4F2C-9E31-4A0C7D2B0B01}"
  #define BaseOutput "UUU课堂-教师端-Setup-x64"
  #define PublishDirDefault "..\..\publish\teacher"
#endif

#ifndef TestMode
  #define TestMode "0"
#endif
#ifndef PublishDir
  #define PublishDir PublishDirDefault
#endif

#if TestMode == "1"
  ; Isolated fixture identity: separate AppId, name, directory and file name.
  #ifndef Role
  #define Role "teacher"
#endif
#ifndef AppVersion
  #define AppVersion "0.2.0"
#endif

#if Role == "student"
    #define AppId "{{11111111-2222-3333-4444-555555550002}"
  #else
    #define AppId "{{11111111-2222-3333-4444-555555550001}"
  #endif
  #define ProductName DisplayName + "（测试）"
  #define OutputBase BaseOutput + "-test"
  #define DefaultInstallDir "{localappdata}\Programs\UUUCLASS-Test\" + RoleDir
#else
  #define AppId DefaultAppId
  #define ProductName DisplayName
  #define OutputBase BaseOutput
  #define DefaultInstallDir "{autopf}\UUUCLASS\" + RoleDir
#endif

#define WebView2Url "https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section"
#define MinVCRuntime "14.29.30133"

[Setup]
AppId={#AppId}
AppName={#ProductName}
AppVersion={#AppVersion}
AppVerName={#ProductName} {#AppVersion}
AppPublisher=UUUCLASS
DefaultDirName={#DefaultInstallDir}
DefaultGroupName=UUU课堂
DisableProgramGroupPage=yes
OutputDir=..\..\dist
#if Online == "1"
OutputBaseFilename=UUUCLASS-Online-{#Role}-x64
#if TestMode == "1"
SetupMutex=UUUCLASS-components-test-{#Role}
#else
SetupMutex=UUUCLASS-components-{#Role}
#endif
#else
OutputBaseFilename={#OutputBase}
#endif
SetupIconFile=..\..\UUUClass.Native\app.ico
UninstallDisplayIcon={app}\UUUClass.Native.exe
UninstallDisplayName={#ProductName}
#if Online == "1"
Compression=lzma2/normal
SolidCompression=no
#else
Compression=lzma2/normal
SolidCompression=no
#endif
SetupLogging=yes
WizardStyle=modern
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
#if TestMode == "1"
PrivilegesRequired=lowest
#else
PrivilegesRequired=admin
#endif
UsePreviousAppDir=yes
#if Online == "1"
; Old clients do not expose the new classroom fence. Never force-close them;
; sharing locks fail safely and the user can close the app normally and retry.
CloseApplications=no
#else
CloseApplications=yes
#endif
RestartApplications=no
AllowNoIcons=yes
VersionInfoVersion={#AppVersion}.0
VersionInfoProductName={#ProductName}
VersionInfoDescription={#ProductName} 安装程序

[Languages]
Name: "chinese"; MessagesFile: "ChineseSimplified.isl"

[CustomMessages]
chinese.WebView2Title=需要 Microsoft Edge WebView2 Runtime
chinese.WebView2Body=当前电脑未检测到 UUUCLASS 所需的 Microsoft Edge WebView2 Runtime。请点击下方按钮前往微软官方网站下载并安装。完成后，请重新运行本次 UUUCLASS 安装程序。%n%nUUUCLASS 不会自动下载或安装该运行库。
chinese.VCRuntimeStatus=正在安装 Microsoft Visual C++ 运行库…
chinese.LaunchProgram=运行 {#ProductName}

[Files]
#if Online == "1"
Source: "..\prereq\VC_redist.x64.exe"; DestDir: "{tmp}"; Flags: dontcopy noencryption
Source: "{#BootstrapDir}\channel.json"; DestDir: "{tmp}\bootstrap"; Flags: dontcopy noencryption
Source: "{#BootstrapDir}\node.exe"; DestDir: "{tmp}\bootstrap"; Flags: dontcopy noencryption
Source: "{#BootstrapDir}\node_modules\*"; DestDir: "{tmp}\bootstrap\node_modules"; Flags: dontcopy noencryption recursesubdirs createallsubdirs
Source: "{#BootstrapDir}\packaging\*"; DestDir: "{tmp}\bootstrap\packaging"; Flags: dontcopy noencryption recursesubdirs createallsubdirs
Source: "{code:GetComponentStage}\*"; DestDir: "{app}"; Flags: external ignoreversion recursesubdirs createallsubdirs
#else
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\prereq\VC_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedsVCRuntime
#endif

[Icons]
Name: "{group}\{#ProductName}"; Filename: "{app}\UUUClass.Native.exe"; IconFilename: "{app}\UUUClass.Native.exe"
Name: "{autodesktop}\{#ProductName}"; Filename: "{app}\UUUClass.Native.exe"; IconFilename: "{app}\UUUClass.Native.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Run]
; Interactive installation: a checked-by-default, optional launch action on the
; completion page. It starts the installed role executable as the original
; (unelevated) user; cancelling the check starts nothing.
Filename: "{app}\UUUClass.Native.exe"; Description: "{cm:LaunchProgram}"; Flags: nowait postinstall runasoriginaluser; Check: InteractiveLaunch
; Silent upgrade handoff: the client passed /LAUNCHAFTER=1, so the same role is
; relaunched once after the silent install. No checkbox and never both entries.
Filename: "{app}\UUUClass.Native.exe"; Flags: nowait postinstall runasoriginaluser; Check: SilentLaunchAfterInstall
Filename: "{tmp}\VC_redist.x64.exe"; Parameters: "/install /quiet /norestart"; StatusMsg: "{cm:VCRuntimeStatus}"; Flags: waituntilterminated runhidden; Check: NeedsVCRuntime

[Code]
const
  WebView2Url = '{#WebView2Url}';
  MinVCRuntime = '{#MinVCRuntime}';
  EdgeClientKey = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  EdgeClientKeyWow = 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  VCRuntimeKey = 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64';
  EM_SETSEL = $00B1;
  WM_COPY = $0301;

var
  VCRuntimeSufficient: Boolean;
  VCRuntimeDetail: String;
  WebView2Detail: String;
  UrlEdit: TNewEdit;
  UrlStatus: TNewStaticText;
  WebView2Opened: Boolean;
  FirstVisiblePageLogged: Boolean;

procedure InstallerMark(const Phase: String);
begin
  Log('UUUCLASS-TIME ' + GetDateTimeString('yyyy-mm-dd hh:nn:ss.zzz', '-', ':') + ' ' + Phase);
end;

procedure InitializeWizard;
begin
  InstallerMark('InitializeWizard entry');
  InstallerMark('InitializeWizard exit');
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if not FirstVisiblePageLogged then
  begin
    InstallerMark('first-page id=' + IntToStr(CurPageID) + ' visible=' + IntToStr(Ord(WizardForm.Visible)));
    FirstVisiblePageLogged := WizardForm.Visible;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = wpReady then InstallerMark('Install click');
end;

function IsValidRuntimeVersion(const Value: String): Boolean;
var
  trimmed: String;
  i, dots: Integer;
  digitSeen, nonzero: Boolean;
begin
  trimmed := Trim(Value);
  dots := 0;
  digitSeen := False;
  nonzero := False;
  Result := False;
  for i := 1 to Length(trimmed) do
  begin
    if (trimmed[i] >= '0') and (trimmed[i] <= '9') then
    begin
      digitSeen := True;
      if trimmed[i] <> '0' then nonzero := True;
    end
    else if (trimmed[i] = '.') and digitSeen then
    begin
      dots := dots + 1;
      digitSeen := False;
    end
    else Exit;
  end;
  Result := digitSeen and nonzero and (dots = 3);
end;

function QueryPv(RootKey: Integer; const SubKey: String; var Version: String): Boolean;
var
  value: String;
begin
  Result := False;
  if RegQueryStringValue(RootKey, SubKey, 'pv', value) and IsValidRuntimeVersion(value) then
  begin
    Version := Trim(value);
    Result := True;
  end;
end;

function QueryWebView2(var Version: String; var Source: String): Boolean;
begin
  Result := False;
#if TestMode == "1"
  if GetEnv('UUUCLASS_TEST_WEBVIEW2_FORCE') <> '' then
  begin
    Version := Trim(GetEnv('UUUCLASS_TEST_WEBVIEW2_FORCE'));
    Source := 'test override';
    Result := IsValidRuntimeVersion(Version);
    Exit;
  end;
#endif
  if QueryPv(HKLM32, EdgeClientKey, Version) then
  begin
    Source := 'HKLM machine runtime';
    Result := True;
    Exit;
  end;
  if QueryPv(HKLM64, EdgeClientKey, Version) then
  begin
    Source := 'HKLM machine runtime (64-bit view)';
    Result := True;
    Exit;
  end;
  if QueryPv(HKLM64, EdgeClientKeyWow, Version) then
  begin
    Source := 'HKLM machine runtime (Wow6432Node)';
    Result := True;
    Exit;
  end;
  if QueryPv(HKCU, EdgeClientKey, Version) then
  begin
    Source := 'launching user HKCU';
    Result := True;
    Exit;
  end;
  Source := 'not found';
end;

function ParseVersionPart(const Value: String; Index: Integer): Integer;
var
  parts: TStringList;
begin
  parts := TStringList.Create;
  try
    parts.Delimiter := '.';
    parts.DelimitedText := Value;
    Result := 0;
    if (Index >= 0) and (Index < parts.Count) then
      Result := StrToIntDef(parts[Index], 0);
  finally
    parts.Free;
  end;
end;

function VersionAtLeast(const Have: String; const Need: String): Boolean;
var
  cleanHave: String;
begin
  cleanHave := Have;
  if (Length(cleanHave) > 0) and ((cleanHave[1] = 'v') or (cleanHave[1] = 'V')) then
    Delete(cleanHave, 1, 1);
  Result :=
    (ParseVersionPart(cleanHave, 0) > ParseVersionPart(Need, 0)) or
    ((ParseVersionPart(cleanHave, 0) = ParseVersionPart(Need, 0)) and
     ((ParseVersionPart(cleanHave, 1) > ParseVersionPart(Need, 1)) or
      ((ParseVersionPart(cleanHave, 1) = ParseVersionPart(Need, 1)) and
       ((ParseVersionPart(cleanHave, 2) > ParseVersionPart(Need, 2)) or
        ((ParseVersionPart(cleanHave, 2) = ParseVersionPart(Need, 2)) and
         (ParseVersionPart(cleanHave, 3) >= ParseVersionPart(Need, 3)))))));
end;

procedure EvaluateVCRuntime(const NeedVersion: String);
var
  version: String;
  numeric: Cardinal;
  installed: Boolean;
begin
  version := '';
  installed := False;
  if RegQueryDWordValue(HKLM64, VCRuntimeKey, 'Installed', numeric) then
    installed := (numeric = 1);
  if RegQueryStringValue(HKLM64, VCRuntimeKey, 'Version', version) then
    version := Trim(version);
  if (version = '') and RegQueryDWordValue(HKLM64, VCRuntimeKey, 'Bld', numeric) then
    version := '14.' + IntToStr(numeric);
  VCRuntimeSufficient := installed and (version <> '') and VersionAtLeast(version, NeedVersion);
  if VCRuntimeSufficient then
    VCRuntimeDetail := 'reusing installed runtime ' + version
  else if installed then
    VCRuntimeDetail := 'installed runtime ' + version + ' is older than ' + NeedVersion
  else
    VCRuntimeDetail := 'no compatible runtime installed';
  Log('VC++ runtime: ' + VCRuntimeDetail);
end;

function NeedsVCRuntime: Boolean;
begin
  Result := not VCRuntimeSufficient;
end;

procedure CopyUrlNow;
begin
  if UrlEdit <> nil then
  begin
    SendMessage(UrlEdit.Handle, EM_SETSEL, 0, -1);
    PostMessage(UrlEdit.Handle, WM_COPY, 0, 0);
  end;
end;

procedure CopyUrlToClipboard(Sender: TObject);
begin
  CopyUrlNow;
  if UrlStatus <> nil then
    UrlStatus.Caption := '官方地址已复制到剪贴板，可粘贴到浏览器地址栏。';
end;

procedure OpenMicrosoftPage(Sender: TObject);
var
  errorCode: Integer;
  opened: Boolean;
begin
  opened := ShellExec('open', WebView2Url, '', '', SW_SHOWNORMAL, ewNoWait, errorCode);
  if not opened then
    opened := ShellExec('', 'rundll32.exe', 'url.dll,FileProtocolHandler ' + WebView2Url, '',
      SW_SHOWNORMAL, ewNoWait, errorCode);
  { The address is copied as a safety net and the dialog stays open: a silent
    failure of the shell browser association must never leave the user with a
    closed window and no browser. }
  CopyUrlNow;
  if opened then
  begin
    WebView2Opened := True;
    if UrlStatus <> nil then
      UrlStatus.Caption := '已请求浏览器打开微软官方页面。若浏览器没有自动出现，地址已复制，可粘贴到浏览器访问；安装完成后请重新运行本安装程序。';
  end
  else if UrlStatus <> nil then
    UrlStatus.Caption := '无法自动打开浏览器（错误 ' + IntToStr(errorCode) + '）。官方地址已复制，请粘贴到浏览器地址栏访问。';
end;

procedure CloseWebView2Dialog(Sender: TObject);
begin
  TSetupForm(TWinControl(Sender).Parent).Close;
end;

function ShowMissingWebView2Dialog: Boolean;
var
  form: TSetupForm;
  heading: TNewStaticText;
  body: TNewStaticText;
  copyButton, openButton, exitButton: TNewButton;
begin
  form := CreateCustomForm(600, 410, True, True);
  try
    form.Caption := '{#ProductName} 安装';
    form.BorderStyle := bsDialog;
    form.Position := poScreenCenter;

    heading := TNewStaticText.Create(form);
    heading.Parent := form;
    heading.Left := ScaleX(20);
    heading.Top := ScaleY(18);
    heading.Width := ScaleX(540);
    heading.Font.Size := 12;
    heading.Font.Style := [fsBold];
    heading.Caption := ExpandConstant('{cm:WebView2Title}');

    body := TNewStaticText.Create(form);
    body.Parent := form;
    body.Left := ScaleX(20);
    body.Top := ScaleY(56);
    body.Width := ScaleX(540);
    body.Height := ScaleY(120);
    body.WordWrap := True;
    body.Caption := ExpandConstant('{cm:WebView2Body}');

    UrlEdit := TNewEdit.Create(form);
    UrlEdit.Parent := form;
    UrlEdit.Left := ScaleX(20);
    UrlEdit.Top := ScaleY(205);
    UrlEdit.Width := ScaleX(540);
    UrlEdit.Text := WebView2Url;
    UrlEdit.ReadOnly := True;

    UrlStatus := TNewStaticText.Create(form);
    UrlStatus.Parent := form;
    UrlStatus.Left := ScaleX(20);
    UrlStatus.Top := ScaleY(300);
    UrlStatus.Width := ScaleX(540);
    UrlStatus.WordWrap := True;
    UrlStatus.Caption := '若浏览器没有自动打开，请点击“复制地址”，把地址粘贴到浏览器地址栏访问。';

    copyButton := TNewButton.Create(form);
    copyButton.Parent := form;
    copyButton.Left := ScaleX(20);
    copyButton.Top := ScaleY(250);
    copyButton.Width := ScaleX(110);
    copyButton.Caption := '复制地址';
    copyButton.OnClick := @CopyUrlToClipboard;

    openButton := TNewButton.Create(form);
    openButton.Parent := form;
    openButton.Left := ScaleX(190);
    openButton.Top := ScaleY(250);
    openButton.Width := ScaleX(170);
    openButton.Caption := '前往微软官网下载';
    openButton.Default := True;
    openButton.OnClick := @OpenMicrosoftPage;

    exitButton := TNewButton.Create(form);
    exitButton.Parent := form;
    exitButton.Left := ScaleX(400);
    exitButton.Top := ScaleY(250);
    exitButton.Width := ScaleX(160);
    exitButton.Caption := '退出安装';
    exitButton.Cancel := True;
    exitButton.OnClick := @CloseWebView2Dialog;

    form.ShowModal();
    Result := WebView2Opened;
  finally
    form.Free;
    UrlEdit := nil;
    UrlStatus := nil;
  end;
end;

function InteractiveLaunch: Boolean;
begin
  Result := not WizardSilent;
end;

function SilentLaunchAfterInstall: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:LAUNCHAFTER|0}') = '1');
end;

function InitializeSetup: Boolean;
var
  version: String;
  source: String;
  output: String;
  needVersion: String;
begin
  InstallerMark('InitializeSetup entry');
  needVersion := MinVCRuntime;
#if TestMode == "1"
  if ExpandConstant('{param:VCMIN|}') <> '' then
    needVersion := ExpandConstant('{param:VCMIN|}');
#endif
  InstallerMark('VC runtime check begin');
  EvaluateVCRuntime(needVersion);
  InstallerMark('VC runtime check end');
#if TestMode == "1"
  if ExpandConstant('{param:TESTVC|0}') = '1' then
  begin
    output := 'vc=' + VCRuntimeDetail + #13#10 + 'sufficient=' + IntToStr(Ord(VCRuntimeSufficient));
    SaveStringToFile(GetEnv('TEMP') + '\uuuclass-vc-check.txt', output, False);
    Log('TESTVC: ' + output);
    Result := False;
    Exit;
  end;

  if ExpandConstant('{param:TESTWV|0}') = '1' then
  begin
    source := 'not found';
    version := '';
    output := 'valid=' + IntToStr(Ord(QueryWebView2(version, source))) +
      ' version=' + version + ' source=' + source;
    SaveStringToFile(GetEnv('TEMP') + '\uuuclass-webview2-check.txt', output, False);
    Log('TESTWV: ' + output);
    Result := False;
    Exit;
  end;

  if ExpandConstant('{param:TESTPREFLIGHT|0}') = '1' then
  begin
    WebView2Opened := False;
    ShowMissingWebView2Dialog();
    Result := False;
    Exit;
  end;

#endif
  InstallerMark('WebView2 check begin');
  Result := QueryWebView2(version, source);
  InstallerMark('WebView2 check end');
  WebView2Detail := version + ' via ' + source;
  Log('WebView2 runtime: ' + WebView2Detail);
#if TestMode == "1"
  if GetEnv('UUUCLASS_TEST_WEBVIEW2_MISSING') = '1' then
    Result := False;
#endif
  if not Result then
  begin
    Log('WebView2 runtime missing or rejected; prompting for the official Microsoft page');
    WebView2Opened := False;
    ShowMissingWebView2Dialog();
    Result := False;
  end;
end;

#if Online == "1"
#include "online-code.iss"
#endif
