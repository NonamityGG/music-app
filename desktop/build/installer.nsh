!macro customUnInstall
  # The installer template has already stopped the running application and
  # hasn't removed its files yet. Recover the prior cursor scheme even if
  # the previous app session was force-closed.
  ${ifNot} ${isUpdated}
    IfFileExists "$INSTDIR\resources\host\RezonansHost.exe" 0 +2
    ExecWait '"$INSTDIR\resources\host\RezonansHost.exe" --restore-cursors'
  ${endIf}
!macroend
