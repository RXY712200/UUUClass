var
  ComponentStage, ComponentPrepared, ComponentVersion, ComponentCache: String;
  ComponentApplied, ComponentFinished, ComponentCancelled: Boolean;
  ComponentProgress: TOutputMarqueeProgressWizardPage;
  ComponentCancelButton: TNewButton;
  ComponentOperationBase, ComponentCancelFile, ComponentLogDirectory: String;

function ComponentTicks: LongWord;
  external 'GetTickCount@kernel32.dll stdcall';
function ComponentOpenProcess(Access: LongWord; InheritHandle: Integer; PID: LongWord): LongWord;
  external 'OpenProcess@kernel32.dll stdcall';
function ComponentWait(Handle, Milliseconds: LongWord): LongWord;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function ComponentTerminate(Handle, Code: LongWord): Integer;
  external 'TerminateProcess@kernel32.dll stdcall';
function ComponentClose(Handle: LongWord): Integer;
  external 'CloseHandle@kernel32.dll stdcall';

procedure ComponentCancelClick(Sender: TObject);
begin
  if ComponentCancelFile <> '' then
  begin
    ComponentCancelled := True;
    SaveStringToFile(ComponentCancelFile, 'cancel', False);
    ComponentCancelButton.Enabled := False;
    ComponentCancelButton.Caption := '正在取消…';
  end;
end;

procedure EnsureComponentProgress;
begin
  if ComponentProgress = nil then
  begin
    ComponentProgress := CreateOutputMarqueeProgressPage('正在准备安装', '下载、校验及安装所需组件');
    ComponentCancelButton := TNewButton.Create(WizardForm);
    ComponentCancelButton.Parent := ComponentProgress.Surface;
    ComponentCancelButton.Top := ScaleY(90);
    ComponentCancelButton.Width := ScaleX(130);
    ComponentCancelButton.Height := WizardForm.CancelButton.Height;
    ComponentCancelButton.Caption := '取消下载';
    ComponentCancelButton.OnClick := @ComponentCancelClick;
    ComponentCancelButton.Enabled := False;
  end;
end;

function GetComponentStage(Param: String): String;
begin
  Result := ComponentStage;
end;

function ComponentCommand(const Command, Extra: String): Boolean;
var
  Code: Integer;
  PID, Handle, Started, Position, Total: LongWord;
  Args, Root, Channel, StatusFile, LabelText, Detail: String;
begin
  Result := False;
  if ComponentLogDirectory = '' then
    ComponentLogDirectory := ExpandConstant('{localappdata}\UUUCLASS\InstallerLogs\{#Role}');
  if not ForceDirectories(ComponentLogDirectory) then Exit;
  ComponentOperationBase := ComponentLogDirectory + '\' + GetDateTimeString('yyyymmdd-hhnnss', '-', ':') + '-' + IntToStr(ComponentTicks) + '-' + Command;
  StatusFile := ComponentOperationBase + '.status.ini';
  ComponentCancelFile := ComponentOperationBase + '.cancel';
  Root := ExpandConstant('{app}');
  Channel := ExpandConstant('{tmp}\bootstrap\channel.json');
  Args := '"' + ExpandConstant('{tmp}\bootstrap\packaging\windows\component-cli.cjs') +
    '" --command ' + Command + ' --root "' + Root + '" --role {#Role} --channel "' + Channel + '" ' + Extra +
    ' --progress "' + StatusFile + '" --cancel "' + ComponentCancelFile + '" --diagnostic "' + ComponentOperationBase + '.log"';
  EnsureComponentProgress;
  ComponentProgress.Show;
  ComponentProgress.Animate;
  ComponentProgress.SetText('正在启动安装组件工具…', '日志：' + ComponentOperationBase + '.log');
  ComponentCancelled := False;
  ComponentCancelButton.Caption := '取消下载';
  ComponentCancelButton.Enabled := Command = 'prepare';
  Handle := 0;
  Started := ComponentTicks;
  try
    if not Exec(ExpandConstant('{tmp}\bootstrap\node.exe'), Args,
      ExpandConstant('{tmp}\bootstrap'), SW_HIDE, ewNoWait, Code) then
    begin
      SaveStringToFile(ComponentOperationBase + '.log', 'Cannot start component process: ' + IntToStr(Code), True);
      Exit;
    end;
    while True do
    begin
      LabelText := GetIniString('status', 'label', '正在启动安装组件工具…', StatusFile);
      Detail := GetIniString('status', 'detail', '日志：' + ComponentOperationBase + '.log', StatusFile);
      ComponentProgress.SetText(LabelText, Detail);
      Position := GetIniInt('status', 'position', 0, 0, 2147483647, StatusFile);
      Total := GetIniInt('status', 'total', 0, 0, 2147483647, StatusFile);
      if Total > 0 then ComponentProgress.SetProgress(Position, 1000)
      else ComponentProgress.SetProgress(0, 0);
      if GetIniInt('status', 'done', 0, 0, 2147483647, StatusFile) = 1 then
      begin
        Result := GetIniInt('status', 'code', 1, 0, 2147483647, StatusFile) = 0;
        Break;
      end;
      PID := GetIniInt('status', 'pid', 0, 0, 2147483647, StatusFile);
      if (Handle = 0) and (PID <> 0) then Handle := ComponentOpenProcess($100001, 0, PID);
      if (Handle <> 0) and (ComponentWait(Handle, 0) = 0) then Break;
      if ((PID = 0) and (ComponentTicks - Started > 30000)) or
         (ComponentTicks - Started > 630000) then
      begin
        SaveStringToFile(ComponentCancelFile, 'timeout', False);
        if Handle <> 0 then
        begin
          ComponentTerminate(Handle, 124);
          ComponentWait(Handle, 3000);
        end;
        SaveStringToFile(ComponentOperationBase + '.log', 'Component operation deadline exceeded.', True);
        Break;
      end;
      Sleep(100);
    end;
  finally
    if Handle <> 0 then ComponentClose(Handle);
    ComponentProgress.Hide;
    ComponentCancelFile := '';
  end;
  Log('Component ' + Command + ': ' + ComponentOperationBase + '.log');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  CurrentVersion, ResultFile, Extra: String;
begin
  Result := '';
  if CheckForMutexes('Global\UUUCLASS-classroom-{#Role}') then
  begin
    Result := '课堂正在使用中。请先结束或离开课堂，再安装或修复。';
    Exit;
  end;
  if not VCRuntimeSufficient then
  begin
    ExtractTemporaryFile('VC_redist.x64.exe');
    if not Exec(ExpandConstant('{tmp}\VC_redist.x64.exe'), '/install /quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, Code) or
       ((Code <> 0) and (Code <> 3010)) then
    begin
      Result := '无法准备 Microsoft Visual C++ 运行库，请稍后重试。';
      Exit;
    end;
    VCRuntimeSufficient := True;
    NeedsRestart := Code = 3010;
  end;
  EnsureComponentProgress;
  ComponentProgress.Show;
  ComponentProgress.Animate;
  ComponentProgress.SetText('正在准备安装组件工具…', '请稍候，正在解包本机下载与校验工具');
  try
    ExtractTemporaryFiles('{tmp}\bootstrap\*');
  finally
    ComponentProgress.Hide;
  end;
  CurrentVersion := '0.0.0';
  if GetVersionNumbersString(ExpandConstant('{app}\UUUClass.Native.dll'), CurrentVersion) then
  begin
    { Product versions have four Win32 parts; the engine uses three-part versions. }
    if Copy(CurrentVersion, Length(CurrentVersion) - 1, 2) = '.0' then
      Delete(CurrentVersion, Length(CurrentVersion) - 1, 2);
  end
  else CurrentVersion := '0.0.0';
  ComponentCache := ExpandConstant('{param:COMPONENTCACHE|{localappdata}\UUUCLASS\component-cache\{#Role}}');
  ComponentLogDirectory := ExpandConstant('{localappdata}\UUUCLASS\InstallerLogs\{#Role}');
  ForceDirectories(ComponentLogDirectory);
  ResultFile := ComponentLogDirectory + '\plan-' + IntToStr(ComponentTicks) + '.json';
  WizardForm.StatusLabel.Caption := '正在查询发行、校验组件并下载需要的文件…';
  Extra := '--cache "' + ComponentCache + '" --current ' + CurrentVersion + ' --result "' + ResultFile + '"';
  if ExpandConstant('{param:COMPONENTCACHE|}') <> '' then Extra := Extra + ' --selected true';
  if not ComponentCommand('prepare', Extra) then
  begin
    if ComponentCancelled then
      Result := '已取消组件下载，现有应用保持不变。可重新运行安装器。日志：' + ComponentOperationBase + '.log'
    else Result := '未能获取完整、可信的组件。网络或发行尚未就绪；现有版本保持不变。可重新运行安装器重试。详情：' + ComponentOperationBase + '.log';
    Exit;
  end;
  ComponentStage := GetIniString('plan', 'stage', '', ResultFile + '.ini');
  ComponentPrepared := GetIniString('plan', 'prepared', '', ResultFile + '.ini');
  ComponentVersion := GetIniString('plan', 'version', '', ResultFile + '.ini');
  if (ComponentStage = '') or (ComponentPrepared = '') or (ComponentVersion = '') then
    Result := '组件准备结果不完整，安装未开始。';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  RegistryKey, FailedComponentLog: String;
begin
  if CurStep = ssInstall then
  begin
    if CheckForMutexes('Global\UUUCLASS-classroom-{#Role}') then
      RaiseException('课堂状态已变化，本次安装已取消。');
    if not ComponentCommand('apply', '--prepared "' + ComponentPrepared + '"') then
    begin
      FailedComponentLog := ComponentOperationBase + '.log';
      ComponentCommand('recover', '');
      RaiseException('组件替换失败；已尝试恢复原有文件。请关闭正在运行的程序后重试。日志：' + FailedComponentLog);
    end;
    ComponentApplied := True;
  end;
  if CurStep = ssPostInstall then
  begin
    if not ComponentCommand('commit', '') then
      RaiseException('安装后文件校验失败；安装未确认为成功。日志：' + ComponentOperationBase + '.log');
    ComponentFinished := True;
    RegistryKey := ExpandConstant('Software\Microsoft\Windows\CurrentVersion\Uninstall\{#AppId}_is1');
#if TestMode == "1"
    RegWriteStringValue(HKCU, RegistryKey, 'DisplayVersion', ComponentVersion);
#else
    RegWriteStringValue(HKLM, RegistryKey, 'DisplayVersion', ComponentVersion);
#endif
    WizardForm.FinishedLabel.Caption := '{#ProductName} ' + ComponentVersion + ' 已安装并校验。';
  end;
end;

procedure DeinitializeSetup;
begin
  if ComponentApplied and not ComponentFinished then
    ComponentCommand('recover', '');
end;
