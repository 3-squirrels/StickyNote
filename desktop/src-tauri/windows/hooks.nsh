!macro NSIS_HOOK_POSTINSTALL
  Push $0
  ClearErrors
  ReadRegStr $0 HKCU "Software\com.threesquirrels.stickynote.studio" "AutoStart"
  ${If} ${Errors}
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "StickyNote Studio" '"$INSTDIR\${MAINBINARYNAME}.exe"'
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "StickyNote Studio"
    WriteRegStr HKCU "Software\com.threesquirrels.stickynote.studio" "AutoStart" "1"
  ${ElseIf} $0 != "0"
    ClearErrors
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "StickyNote Studio"
    ${IfNot} ${Errors}
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "StickyNote Studio" '"$INSTDIR\${MAINBINARYNAME}.exe"'
    ${EndIf}
  ${EndIf}
  ClearErrors
  Pop $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode != 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "StickyNote Studio"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "StickyNote Studio"
    DeleteRegKey HKCU "Software\com.threesquirrels.stickynote.studio"
  ${EndIf}
  ClearErrors
!macroend
