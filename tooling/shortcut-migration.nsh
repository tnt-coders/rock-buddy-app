# When the executable changes, electron-builder recreates both shortcuts.
# Remember links the user removed before uninstalling the previous version.
!macro customInit
  Var /GLOBAL skipDesktopLink
  Var /GLOBAL skipStartLink
  ${If} ${FileExists} "$INSTDIR\rock-buddy.exe"
    !insertmacro setLinkVars
    ${IfNot} ${FileExists} "$oldDesktopLink"
    ${AndIfNot} ${FileExists} "$newDesktopLink"
      StrCpy $skipDesktopLink "true"
    ${EndIf}
    ${IfNot} ${FileExists} "$oldStartMenuLink"
    ${AndIfNot} ${FileExists} "$newStartMenuLink"
      StrCpy $skipStartLink "true"
    ${EndIf}
  ${EndIf}
!macroend

!macro customInstall
  ${If} $skipDesktopLink == "true"
    Delete "$newDesktopLink"
  ${EndIf}
  ${If} $skipStartLink == "true"
    Delete "$newStartMenuLink"
    # Restart directly when no Start menu shortcut is available.
    StrCpy $launchLink "$appExe"
  ${EndIf}
!macroend
