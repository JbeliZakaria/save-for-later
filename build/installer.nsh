; Custom installer pages for Save for Later.
;
; electron-builder's assisted installer gives us welcome / install-mode /
; install-directory / progress / finish for free. This adds the desktop
; shortcut choice, and creates the shortcut ourselves at install time so the
; checkbox actually controls it.

!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
  Var DesktopShortcutCheckbox
  Var CreateDesktopShortcut
!endif

; First page: a normal welcome screen.
!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

; After the install-folder page: ask about the desktop shortcut.
!macro customPageAfterChangeDir
  Page custom DesktopShortcutPageCreate DesktopShortcutPageLeave
!macroend

; The page only exists in the installer pass, so keep its functions out of the
; uninstaller pass (NSIS errors on unreferenced install functions).
!ifndef BUILD_UNINSTALLER
Function DesktopShortcutPageCreate
  ; Header texts are set with WM_SETTEXT (0x000C) directly: this script is
  ; included before MUI2 defines its MUI_HEADER_TEXT macro.
  GetDlgItem $0 $HWNDPARENT 1037
  SendMessage $0 0x000C 0 "STR:Choose shortcuts"
  GetDlgItem $0 $HWNDPARENT 1038
  SendMessage $0 0x000C 0 "STR:Choose where Save for Later should appear."

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateCheckbox} 0 0u 100% 12u "Create a shortcut on my desktop"
  Pop $DesktopShortcutCheckbox
  ${NSD_SetState} $DesktopShortcutCheckbox ${BST_CHECKED}

  ${NSD_CreateLabel} 0 16u 100% 24u "A Start Menu shortcut is always created so the app can be found and uninstalled."
  Pop $0

  nsDialogs::Show
FunctionEnd

Function DesktopShortcutPageLeave
  ${NSD_GetState} $DesktopShortcutCheckbox $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $CreateDesktopShortcut "1"
  ${Else}
    StrCpy $CreateDesktopShortcut "0"
  ${EndIf}
FunctionEnd
!endif

; Runs after files are copied. Create or remove the desktop shortcut to match
; the choice, so an unchecked box also cleans up a shortcut from an old install.
!macro customInstall
  ; Empty means the page never ran (silent install, or an upgrade), which uses
  ; the page's default: create the shortcut.
  ${If} $CreateDesktopShortcut == "0"
    Delete "$DESKTOP\Save for Later.lnk"
  ${Else}
    CreateShortCut "$DESKTOP\Save for Later.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$DESKTOP\Save for Later.lnk"
!macroend
