; Remove Leo's launch-at-login entries when the app is uninstalled (setLoginItemSettings writes them outside the install folder).
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Leo"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Leo"
!macroend
