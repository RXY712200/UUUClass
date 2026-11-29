; Optional NSIS customization. Keep the default per-user install and data.
!macro customInstall
  DetailPrint "UUUCLASS 安装完成。"
!macroend
!macro customUnInstall
  ; User data is retained by default; no recursive delete.
!macroend
