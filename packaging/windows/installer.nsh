; Optional NSIS customization. Keep the default per-user install and data.
!macro customInstall
  DetailPrint "UUUCLASS 安装完成。"
!macroend
!macro customUnInstall
  ; Upgrade must preserve the active updater and separately provisioned runtime.
  ; Explicit uninstall clears only role-owned transient files, never saved work.
  ${ifNot} ${isUpdated}
    RMDir /r "$APPDATA\${APP_PACKAGE_NAME}\temp"
    RMDir /r "$APPDATA\${APP_PACKAGE_NAME}\logs"
    ; App-owned installer store and bounded diagnostic logs are not user data.
    RMDir /r "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
    Delete "$TEMP\uuuclass-update.log"
    Delete "$TEMP\uuuclass-update.log.1"
    Delete "$TEMP\uuuclass-update.log.2"
    Delete "$TEMP\uuuclass-update.log.3"
    Delete "$TEMP\uuuclass-install.log"
    Delete "$TEMP\uuuclass-install.log.1"
    Delete "$TEMP\uuuclass-install.log.2"
    Delete "$TEMP\uuuclass-install.log.3"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "是否同时删除本角色的本机设置、课堂历史和草稿？默认保留；外部保存的文档不受影响。" /SD IDNO IDNO keepRoleData
      RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
    keepRoleData:
  ${endif}
!macroend
