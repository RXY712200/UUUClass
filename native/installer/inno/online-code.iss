var
  ComponentStage, ComponentPrepared, ComponentVersion, ComponentCache: String;
  ComponentApplied, ComponentFinished: Boolean;

function GetComponentStage(Param: String): String;
begin
  Result := ComponentStage;
end;

function ComponentCommand(const Command, Extra: String): Boolean;
var
  Code: Integer;
  Args, Root, Channel: String;
begin
  Root := ExpandConstant('{app}');
  Channel := ExpandConstant('{tmp}\bootstrap\channel.json');
  Args := '"' + ExpandConstant('{tmp}\bootstrap\packaging\windows\component-cli.cjs') +
    '" --command ' + Command + ' --root "' + Root + '" --role {#Role} --channel "' + Channel + '" ' + Extra;
  Result := Exec(ExpandConstant('{tmp}\bootstrap\node.exe'), Args, '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := Result and (Code = 0);
  Log('Component ' + Command + ' exit: ' + IntToStr(Code));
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
  ExtractTemporaryFiles('{tmp}\bootstrap\*');
  CurrentVersion := '0.0.0';
  if GetVersionNumbersString(ExpandConstant('{app}\UUUClass.Native.dll'), CurrentVersion) then
  begin
    { Product versions have four Win32 parts; the engine uses three-part versions. }
    if Copy(CurrentVersion, Length(CurrentVersion) - 1, 2) = '.0' then
      Delete(CurrentVersion, Length(CurrentVersion) - 1, 2);
  end
  else CurrentVersion := '0.0.0';
  ComponentCache := ExpandConstant('{param:COMPONENTCACHE|{localappdata}\UUUCLASS\component-cache\{#Role}}');
  ResultFile := ExpandConstant('{tmp}\component-plan.json');
  WizardForm.StatusLabel.Caption := '正在查询发行、校验组件并下载需要的文件…';
  Extra := '--cache "' + ComponentCache + '" --current ' + CurrentVersion + ' --result "' + ResultFile + '"';
  if ExpandConstant('{param:COMPONENTCACHE|}') <> '' then Extra := Extra + ' --selected true';
  if not ComponentCommand('prepare', Extra) then
  begin
    Result := '未能获取完整、可信的组件。网络或发行尚未就绪；现有版本保持不变。可重新运行安装器重试。详情：' + ResultFile + '.error.txt';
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
  RegistryKey: String;
begin
  if CurStep = ssInstall then
  begin
    if CheckForMutexes('Global\UUUCLASS-classroom-{#Role}') then
      RaiseException('课堂状态已变化，本次安装已取消。');
    if not ComponentCommand('apply', '--prepared "' + ComponentPrepared + '"') then
      RaiseException('组件替换失败；已尝试恢复原有文件。请关闭正在运行的程序后重试。');
    ComponentApplied := True;
  end;
  if CurStep = ssPostInstall then
  begin
    if not ComponentCommand('commit', '') then
      RaiseException('安装后文件校验失败；安装未确认为成功。');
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
