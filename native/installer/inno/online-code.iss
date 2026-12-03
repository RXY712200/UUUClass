var
  ComponentStage, ComponentPrepared, ComponentVersion, ComponentCache: String;
  ComponentApplied, ComponentFinished, ComponentCancelled: Boolean;
  ComponentActive, ComponentPreparing, ComponentPageShown, ComponentShuttingDown: Boolean;
  ComponentProgress: TOutputProgressWizardPage;
  ComponentUnknown: TNewProgressBar;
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

function ComponentUI: Boolean;
begin
  Result := not (Pos('/VERYSILENT', Uppercase(GetCmdTail)) > 0) and not ComponentShuttingDown;
end;

procedure ComponentCancelClick(Sender: TObject);
begin
  if (ComponentCancelFile <> '') and ComponentCancelButton.Enabled then
  begin
    ComponentCancelled := True;
    SaveStringToFile(ComponentCancelFile, 'cancel', False);
    ComponentCancelButton.Enabled := False;
    ComponentCancelButton.Caption := '正在取消…';
  end;
end;

procedure ShowComponentProgress;
begin
  if not ComponentUI then Exit;
  if ComponentProgress = nil then
  begin
    InstallerMark('progress page create begin');
    ComponentProgress := CreateOutputProgressPage('正在准备安装', '下载、校验及安装所需组件');
    InstallerMark('progress page create end');
    ComponentUnknown := TNewProgressBar.Create(WizardForm);
    ComponentUnknown.Parent := ComponentProgress.Surface;
    ComponentUnknown.Top := ScaleY(42);
    ComponentUnknown.Width := ComponentProgress.SurfaceWidth;
    ComponentUnknown.Height := ScaleY(21);
    ComponentUnknown.Style := npbstMarquee;
    ComponentCancelButton := TNewButton.Create(WizardForm);
    ComponentCancelButton.Parent := ComponentProgress.Surface;
    ComponentCancelButton.Top := ScaleY(90);
    ComponentCancelButton.Width := ScaleX(130);
    ComponentCancelButton.Height := WizardForm.CancelButton.Height;
    ComponentCancelButton.Caption := '取消下载';
    ComponentCancelButton.OnClick := @ComponentCancelClick;
    ComponentCancelButton.Enabled := False;
    InstallerMark('progress controls create end');
  end;
  if not ComponentPageShown then
  begin
    InstallerMark('progress Show begin');
    ComponentProgress.Show;
    InstallerMark('progress Show end');
    ComponentPageShown := True;
  end;
end;

procedure HideComponentProgress;
begin
  if ComponentPageShown then
  begin
    ComponentPageShown := False;
    ComponentProgress.Hide;
  end;
end;

procedure UpdateComponentProgress(const LabelText, Detail: String; Position, Total: LongWord);
begin
  if not ComponentUI then Exit;
  if Position > 1000 then Position := 1000;
  ComponentProgress.SetText(LabelText, Detail);
  ComponentUnknown.Visible := Total = 0;
  if Total > 0 then ComponentProgress.SetProgress(Position, 1000)
  else ComponentProgress.SetProgress(0, 0);
end;

function GetComponentStage(Param: String): String;
begin
  if ComponentStage = '' then
    Result := ExpandConstant('{tmp}\component-pending')
  else Result := ComponentStage;
end;

procedure ComponentExceptionCleanup(const Command, StatusFile: String; var Handle: LongWord);
var
  Started, PID, Budget: LongWord;
begin
  if Command = 'prepare' then
  begin
    SaveStringToFile(ComponentCancelFile, 'cancel', False);
    Budget := 15000;
  end
  else Budget := 630000;
  Started := ComponentTicks;
  while ComponentTicks - Started < Budget do
  begin
    if GetIniInt('status', 'done', 0, 0, 1, StatusFile) = 1 then Exit;
    PID := GetIniInt('status', 'pid', 0, 0, 2147483647, StatusFile);
    if (Handle = 0) and (PID <> 0) then Handle := ComponentOpenProcess($100001, 0, PID);
    if (Handle <> 0) and (ComponentWait(Handle, 0) = 0) then Exit;
    Sleep(100);
  end;
  if Handle <> 0 then
  begin
    ComponentTerminate(Handle, 124);
    ComponentWait(Handle, 3000);
  end;
end;

function ComponentCommand(const Command, Extra: String): Boolean;
var
  Code: Integer;
  PID, Handle, Started, Position, Total: LongWord;
  OwnPage, ChildStarted: Boolean;
  Args, Root, Channel, StatusFile, LabelText, Detail, Phase, LastPhase: String;
begin
  Result := False;
  if ComponentActive then
  begin
    Log('Duplicate component operation refused');
    Exit;
  end;
  ComponentActive := True;
  Handle := 0;
  ChildStarted := False;
  OwnPage := not ComponentPageShown;
  try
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
    ShowComponentProgress;
    UpdateComponentProgress('正在启动安装组件工具…', '日志：' + ComponentOperationBase + '.log', 0, 0);
    ComponentCancelled := False;
    if ComponentUI then
    begin
      ComponentCancelButton.Caption := '取消下载';
      ComponentCancelButton.Enabled := Command = 'prepare';
    end;
    Started := ComponentTicks;
    LastPhase := '';
    try
      InstallerMark('child launch ' + Command);
      if not Exec(ExpandConstant('{tmp}\bootstrap\node.exe'), Args,
        ExpandConstant('{tmp}\bootstrap'), SW_HIDE, ewNoWait, Code) then
      begin
        SaveStringToFile(ComponentOperationBase + '.log', 'Cannot start component process: ' + IntToStr(Code), True);
        Exit;
      end;
      ChildStarted := True;
      while True do
      begin
        LabelText := GetIniString('status', 'label', '正在启动安装组件工具…', StatusFile);
        Detail := GetIniString('status', 'detail', '日志：' + ComponentOperationBase + '.log', StatusFile);
        Phase := GetIniString('status', 'phase', 'starting', StatusFile);
        if Phase <> LastPhase then
        begin
          InstallerMark(Command + ' phase=' + Phase);
          LastPhase := Phase;
        end;
        Position := GetIniInt('status', 'position', 0, 0, 2147483647, StatusFile);
        Total := GetIniInt('status', 'total', 0, 0, 2147483647, StatusFile);
        UpdateComponentProgress(LabelText, Detail, Position, Total);
        if GetIniInt('status', 'done', 0, 0, 1, StatusFile) = 1 then
        begin
          Result := (GetIniInt('status', 'code', 1, 0, 2147483647, StatusFile) = 0) and not ComponentCancelled;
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
    except
      SaveStringToFile(ComponentOperationBase + '.log', 'Installer UI exception: ' + GetExceptionMessage + #13#10, True);
      if ChildStarted then ComponentExceptionCleanup(Command, StatusFile, Handle);
      RaiseException(GetExceptionMessage);
    end;
  finally
    if Handle <> 0 then ComponentClose(Handle);
    if OwnPage then HideComponentProgress;
    ComponentActive := False;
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
  if ComponentPreparing then
  begin
    Result := '组件准备已在进行。';
    Exit;
  end;
  if CheckForMutexes('Global\UUUCLASS-classroom-{#Role}') then
  begin
    Result := '课堂正在使用中。请先结束或离开课堂，再安装或修复。';
    Exit;
  end;
  ComponentPreparing := True;
  ShowComponentProgress;
  try
    InstallerMark('initial progress refresh begin');
    UpdateComponentProgress('正在准备安装…', '正在检查本机所需组件', 0, 0);
    InstallerMark('initial progress refresh end');
    if not VCRuntimeSufficient then
    begin
      InstallerMark('VC prerequisite prepare begin');
      UpdateComponentProgress('正在准备 Microsoft Visual C++ 运行库…', '请稍候', 0, 0);
      ExtractTemporaryFile('VC_redist.x64.exe');
      if not Exec(ExpandConstant('{tmp}\VC_redist.x64.exe'), '/install /quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, Code) or
         ((Code <> 0) and (Code <> 3010)) then
      begin
        Result := '无法准备 Microsoft Visual C++ 运行库，请稍后重试。';
        Exit;
      end;
      VCRuntimeSufficient := True;
      NeedsRestart := Code = 3010;
      InstallerMark('VC prerequisite prepare end');
    end;
    InstallerMark('bootstrap extraction begin');
    UpdateComponentProgress('正在准备安装组件工具…', '正在解包发行配置', 0, 0);
    ExtractTemporaryFiles('{tmp}\bootstrap\channel.json');
    UpdateComponentProgress('正在准备安装组件工具…', '正在解包 Node 运行程序', 0, 0);
    ExtractTemporaryFiles('{tmp}\bootstrap\node.exe');
    InstallerMark('bootstrap Node extraction end');
    UpdateComponentProgress('正在准备安装组件工具…', '正在解包下载与校验依赖', 0, 0);
    ExtractTemporaryFiles('{tmp}\bootstrap\node_modules\*');
    UpdateComponentProgress('正在准备安装组件工具…', '正在解包组件工具', 0, 0);
    ExtractTemporaryFiles('{tmp}\bootstrap\packaging\*');
    InstallerMark('bootstrap extraction end');
    CurrentVersion := '0.0.0';
    if GetVersionNumbersString(ExpandConstant('{app}\UUUClass.Native.dll'), CurrentVersion) then
    begin
      if Copy(CurrentVersion, Length(CurrentVersion) - 1, 2) = '.0' then
        Delete(CurrentVersion, Length(CurrentVersion) - 1, 2);
    end
    else CurrentVersion := '0.0.0';
    ComponentCache := ExpandConstant('{param:COMPONENTCACHE|{localappdata}\UUUCLASS\component-cache\{#Role}}');
    ComponentLogDirectory := ExpandConstant('{localappdata}\UUUCLASS\InstallerLogs\{#Role}');
    ForceDirectories(ComponentLogDirectory);
    ResultFile := ComponentLogDirectory + '\plan-' + IntToStr(ComponentTicks) + '.json';
    Extra := '--cache "' + ComponentCache + '" --current ' + CurrentVersion + ' --result "' + ResultFile + '"';
    if ExpandConstant('{param:COMPONENTCACHE|}') <> '' then Extra := Extra + ' --selected true';
    if not ComponentCommand('prepare', Extra) then
    begin
      if ComponentCancelled then
        Result := '已取消组件下载，现有应用保持不变。可重新运行安装器。日志：' + ComponentOperationBase + '.log'
      else Result := '未能获取完整、可信的组件。现有版本保持不变。可重新运行安装器重试。详情：' + ComponentOperationBase + '.log';
      Exit;
    end;
    ComponentStage := GetIniString('plan', 'stage', '', ResultFile + '.ini');
    ComponentPrepared := GetIniString('plan', 'prepared', '', ResultFile + '.ini');
    ComponentVersion := GetIniString('plan', 'version', '', ResultFile + '.ini');
    if (ComponentStage = '') or (ComponentPrepared = '') or (ComponentVersion = '') then
      Result := '组件准备结果不完整，安装未开始。';
  finally
    HideComponentProgress;
    ComponentPreparing := False;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  RegistryKey, FailedComponentLog: String;
begin
  if CurStep = ssInstall then
  begin
    InstallerMark('apply begin');
    if CheckForMutexes('Global\UUUCLASS-classroom-{#Role}') then
      RaiseException('课堂状态已变化，本次安装已取消。');
    if not ComponentCommand('apply', '--prepared "' + ComponentPrepared + '"') then
    begin
      FailedComponentLog := ComponentOperationBase + '.log';
      ComponentCommand('recover', '');
      RaiseException('组件替换失败；已尝试恢复原有文件。请关闭正在运行的程序后重试。日志：' + FailedComponentLog);
    end;
    ComponentApplied := True;
    InstallerMark('apply end');
  end;
  if CurStep = ssPostInstall then
  begin
    InstallerMark('commit begin');
    if not ComponentCommand('commit', '') then
      RaiseException('安装后文件校验失败；安装未确认为成功。日志：' + ComponentOperationBase + '.log');
    ComponentFinished := True;
    InstallerMark('commit end');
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
  ComponentShuttingDown := True;
  if ComponentApplied and not ComponentFinished then ComponentCommand('recover', '');
end;
