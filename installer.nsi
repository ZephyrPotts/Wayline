Unicode true
Target amd64-unicode
!include "MUI2.nsh"
!define APP "Wayline"
!define VER "3.2"
!define PUB "Zephyr"
!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Wayline"
Name "${APP} ${VER}"
OutFile "Wayline-${VER}-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Wayline"
InstallDirRegKey HKCU "Software\Wayline" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Wayline ${VER} · Made by Zephyr · Free for everyone"
VIProductVersion "3.2.0.0"
VIAddVersionKey "ProductName" "Wayline"
VIAddVersionKey "CompanyName" "Zephyr"
VIAddVersionKey "FileDescription" "Wayline Setup"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "Made by Zephyr"
!define MUI_ICON "wayline.ico"
!define MUI_UNICON "wayline.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Wayline ${VER}"
!define MUI_WELCOMEPAGE_TEXT "Wayline sends test locations from this PC to your own iPhone app over USB.$\r$\n$\r$\nIt installs just for you, with no admin rights needed, and adds shortcuts to the Start menu and Desktop.$\r$\n$\r$\nCompletely free for all users. Made by Zephyr."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Wayline.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Wayline"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  ; close a running copy so files can be replaced on update
  nsExec::Exec 'taskkill /IM Wayline.exe /F'
  RMDir /r "$INSTDIR\_internal"
  SetOutPath "$INSTDIR"
  File /r "dist\Wayline\*"
  File "wayline.ico"
  WriteUninstaller "$INSTDIR\Uninstall Wayline.exe"
  CreateShortcut "$SMPROGRAMS\Wayline.lnk" "$INSTDIR\Wayline.exe" "" "$INSTDIR\wayline.ico"
  CreateShortcut "$DESKTOP\Wayline.lnk" "$INSTDIR\Wayline.exe" "" "$INSTDIR\wayline.ico"
  WriteRegStr HKCU "Software\Wayline" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "Wayline"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "${PUB}"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\wayline.ico"
  WriteRegStr HKCU "${UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall Wayline.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Wayline.exe /F'
  Delete "$SMPROGRAMS\Wayline.lnk"
  Delete "$DESKTOP\Wayline.lnk"
  RMDir /r "$INSTDIR\_internal"
  Delete "$INSTDIR\Wayline.exe"
  Delete "$INSTDIR\wayline.ico"
  Delete "$INSTDIR\Uninstall Wayline.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\Wayline"
SectionEnd
