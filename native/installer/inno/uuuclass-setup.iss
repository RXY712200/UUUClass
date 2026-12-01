; UUUCLASS role setup (Inno Setup 6). One user-facing Setup.exe per role.
;
; Design: conventional Inno wizard with standard early UAC
; (PrivilegesRequired=admin), a real installation-directory page and a complete
; uninstaller. The WebView2 check runs before any file write.
;
; WebView2 Evergreen Runtime policy (PROJECT_ROADMAP §280/§281/§282):
;   * detected for the machine (HKLM, both registry views) and for the launching
;     user (HKCU); never bundled, downloaded or installed by UUUCLASS;
;   * invalid values such as 0 / 0.0.0 / 0.0.0.0 are rejected;
;   * when absent or damaged a native Chinese dialog offers "前往微软官网下载"
;     (opens the official Microsoft page, with a copyable URL fallback) and
;     "退出安装"; the user installs from Microsoft and reruns this same Setup.
;
; VC++ x64 runtime policy: a sufficient installed v14 runtime is reused; the
; bundled Microsoft redistributable is executed only when missing/older and is
; never removed by the UUUCLASS uninstaller.

#ifndef Role
  #define Role "teacher"
#endif
#ifndef ProductName
  #define ProductName "UUUCLASS Teacher"
#endif
#ifndef AppId
  #define AppId "{{9E5C4E49-6C4B-4F2C-9E31-4A0C7D2B0B01}"
#endif
#ifndef InstallDirName
  #define InstallDirName "UUUCLASS Teacher"
#endif
#ifndef PublishDir
  #define PublishDir "..\..\publish\teacher"
#endif
#ifndef OutputBase
  #define OutputBase "UUUCLASS-Native-Setup-teacher-x64"
#endif
#ifndef TestMode
  #define TestMode "0"
#endif

#define WebView2Url "https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section"
#define MinVCRuntime "14.29.30133"

[Setup]
AppId={#AppId}
AppName={#ProductName}
AppVersion=0.2.0
AppVerName={#ProductName} 0.2.0
AppPublisher=UUUCLASS
DefaultDirName={autopf}\{#InstallDirName}
DefaultGroupName=UUUCLASS
DisableProgramGroupPage=yes
OutputDir=..\..\dist
OutputBaseFilename={#OutputBase}
SetupIconFile=..\..\UUUClass.Native\app.ico
UninstallDisplayIcon={app}\UUUClass.Native.exe
UninstallDisplayName={#ProductName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
#if TestMode == "1"
; Fixture build: identical installer code, unelevated, so the preflight dialog and
; runtime probes can be exercised and screenshotted where elevation is unavailable.
PrivilegesRequired=lowest
#else
PrivilegesRequired=admin
#endif
UsePreviousAppDir=yes
CloseApplications=yes
RestartApplications=no
AllowNoIcons=yes
VersionInfoVersion=0.2.0.0
VersionInfoProductName={#ProductName}
VersionInfoDescription={#ProductName} 安装程序

[Languages]
Name: "chinese"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
chinese.WebView2Title=需要 Microsoft Edge WebView2 Runtime
chinese.WebView2Body=当前电脑未检测到 UUUCLASS 所需的 Microsoft Edge WebView2 Runtime。请点击下方按钮前往微软官方网站下载并安装。完成后，请重新运行本次 UUUCLASS 安装程序。%n%nUUUCLASS 不会自动下载或安装该运行库。
chinese.VCRuntimeStatus=正在安装 Microsoft Visual C++ 运行库…

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\prereq\VC_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedsVCRuntime

[Icons]
Name: "{group}\{#ProductName}"; Filename: "{app}\UUUClass.Native.exe"; IconFilename: "{app}\UUUClass.Native.exe"
Name: "{autodesktop}\{#ProductName}"; Filename: "{app}\UUUClass.Native.exe"; IconFilename: "{app}\UUUClass.Native.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Run]
Filename: "{tmp}\VC_redist.x64.exe"; Parameters: "/install /quiet /norestart"; StatusMsg: "{cm:VCRuntimeStatus}"; Flags: waituntilterminated runhidden; Check: NeedsVCRuntime
Filename: "{app}\UUUClass.Native.exe"; Description: "{cm:LaunchProgram,{#StringChange(ProductName, '&', '&&')}}"; Flags: nowait postinstall runasoriginaluser; Check: ShouldLaunchAfterInstall

[UninstallDelete]
Type: dirifempty; Name: "{app}"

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

function IsValidRuntimeVersion(const Value: String): Boolean;
var
  trimmed: String;
begin
  trimmed := Trim(Value);
  Result := (trimmed <> '') and (trimmed <> '0') and (trimmed <> '0.0.0') and
            (trimmed <> '0.0.0.0');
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
  if GetEnv('UUUCLASS_TEST_WEBVIEW2_FORCE') <> '' then
  begin
    Version := Trim(GetEnv('UUUCLASS_TEST_WEBVIEW2_FORCE'));
    Source := 'test override';
    Result := IsValidRuntimeVersion(Version);
    Exit;
  end;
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
  { The address is copied as a safety net, and the dialog stays open: a silent
    failure of the shell association must never leave the user with a closed
    window and no browser. }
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
  form := CreateCustomForm();
  try
    form.ClientWidth := ScaleX(600);
    form.ClientHeight := ScaleY(410);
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

function InitializeSetup: Boolean;
var
  version: String;
  source: String;
  output: String;
  needVersion: String;
begin
  needVersion := MinVCRuntime;
  if ExpandConstant('{param:VCMIN|}') <> '' then
    needVersion := ExpandConstant('{param:VCMIN|}');
  EvaluateVCRuntime(needVersion);
  if ExpandConstant('{param:TESTWV|0}') = '1' then
  begin
    source := 'not found';
    version := '';
    output := 'valid=' + IntToStr(Ord(QueryWebView2(version, source))) +
      ' version=' + version + ' source=' + source;
    SaveStringToFile(GetEnv('TEMP') + '\\uuuclass-webview2-check.txt', output, False);
    Log('TESTWV: ' + output);
    Result := False;
    Exit;
  end;
  if ExpandConstant('{param:TESTVC|0}') = '1' then
  begin
    output := 'vc=' + VCRuntimeDetail + #13#10 + 'sufficient=' + IntToStr(Ord(VCRuntimeSufficient));
    SaveStringToFile(GetEnv('TEMP') + '\uuuclass-vc-check.txt', output, False);
    Log('TESTVC: ' + output);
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

  Result := QueryWebView2(version, source);
  WebView2Detail := version + ' via ' + source;
  Log('WebView2 runtime: ' + WebView2Detail);
  if (not Result) or (GetEnv('UUUCLASS_TEST_WEBVIEW2_MISSING') = '1') then
  begin
    Log('WebView2 runtime missing or rejected; prompting for the official Microsoft page');
    WebView2Opened := False;
    ShowMissingWebView2Dialog();
    Result := False;
  end;
end;

function ShouldLaunchAfterInstall: Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\UUUClass.Native.exe')) and
            (ExpandConstant('{param:LAUNCHAFTER|0}') = '1');
end;
