; Before Ash goes, files must not be left opening in an app that isn't there.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    nsExec::Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --unregister'
    Pop $0
  ${EndIf}
!macroend
