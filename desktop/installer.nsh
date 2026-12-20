# What Bridge AI adds to electron-builder's Windows installer (package.json, build.nsis.include).
#
# The one-click installer's "Installing, please wait" window is the SpiderBanner plugin's, drawn by a
# thread of the plugin's own that nothing waits for. When the installer quits, its window closes, NSIS
# has the plugin close the banner, unloads the plugin, and then deletes its temporary folder (a whole
# copy of the app, which takes seconds). The banner's thread doesn't end when its window goes: it was
# still running 5 s after the installer's window closed, every time. If it runs again once the plugin
# is unloaded, it runs on where the plugin was and the installer crashes (0xC0000005 in
# SpiderBanner.dll_unloaded at 0x1ba7, its message loop just after WaitMessage), after Bridge AI is
# installed and opened, leaving that copy in %TEMP%: 2 installs in 71 on GitHub's Windows machines.
# So once the installer's window has closed (.onGUIEnd, before NSIS unloads its plugins), the banner is
# closed, its thread woken to see that and end, and waited for. If it hasn't ended, the plugin is kept
# loaded until the installer's process ends (pinned), so the thread can't run on where it was; only
# then does its 9 KB file stay in %TEMP%. The copy of the app is deleted before the plugins are
# unloaded, so nothing that goes wrong then can leave it behind.
# A silent install (an update: install.ps1's /S) shows no banner, and is left as it was.
# With BRIDGE_INSTALLER_LOG set to a file, the installer says there what it found and did (Fresh
# install's Windows installer, over and over).

!ifndef BUILD_UNINSTALLER
  !macro bridgeInstallerLog TEXT
    Push $R9
    ReadEnvStr $R9 BRIDGE_INSTALLER_LOG
    ${if} $R9 != ""
      FileOpen $R9 $R9 a
      FileSeek $R9 0 END
      FileWrite $R9 "${TEXT}$\r$\n"
      FileClose $R9
    ${endIf}
    Pop $R9
  !macroend

  !macro customHeader
    Var bannerWindow
    Var bannerThreadId
    Var bannerThread

    Function .onGUIEnd
      # (Only when the banner was shown: its plugin is loaded.)
      System::Call 'kernel32::GetModuleHandleW(w "SpiderBanner.dll") p .r0'
      ${if} $0 <> 0
        System::Call 'user32::IsWindow(p $bannerWindow) i .r1'
        StrCpy $2 none
        ${if} $bannerThread <> 0
          System::Call 'kernel32::WaitForSingleObject(p $bannerThread, i 0) i .r2'
        ${endIf}
        !insertmacro bridgeInstallerLog "The installer's window closed. The banner's window is still there: $1. Its thread: $2 (0 ended, 258 running)."
        # Its window closed (the installer's has, so nothing shows), and its thread woken (WM_NULL) to
        # see that it's gone and end.
        SpiderBanner::Destroy
        ${if} $bannerThreadId <> 0
          System::Call 'user32::PostThreadMessageW(i $bannerThreadId, i 0, p 0, p 0)'
        ${endIf}
        StrCpy $2 none
        System::Call 'kernel32::GetTickCount() i .r3'
        ${if} $bannerThread <> 0
          System::Call 'kernel32::WaitForSingleObject(p $bannerThread, i 5000) i .r2'
          System::Call 'kernel32::CloseHandle(p $bannerThread)'
        ${endIf}
        System::Call 'kernel32::GetTickCount() i .r4'
        IntOp $4 $4 - $3
        StrCpy $5 no
        ${if} $2 != 0
          System::Call 'kernel32::GetModuleHandleExW(i 1, w "SpiderBanner.dll", *p .r6) i .r5'
        ${endIf}
        !insertmacro bridgeInstallerLog "Closed and woken: its thread $2 (0 ended) after $4 ms. The plugin pinned: $5."
      ${endIf}
      ${if} $PLUGINSDIR != ""
        RMDir /r "$PLUGINSDIR\7z-out"
        Delete "$PLUGINSDIR\app-*.7z"
      ${endIf}
    FunctionEnd
  !macroend

  # (After the app's files are in, before it's opened and the installer quits.)
  !macro customInstall
    ${ifNot} ${Silent}
      # The banner: the second dialog in the installer's window, as installSection.nsh finds it to
      # say "Installing", and only if a thread other than the window's own draws it.
      FindWindow $0 "#32770" "" $HWNDPARENT
      FindWindow $0 "#32770" "" $HWNDPARENT $0
      System::Call 'user32::GetWindowThreadProcessId(p r0, p 0) i .r1'
      System::Call 'user32::GetWindowThreadProcessId(p $HWNDPARENT, p 0) i .r2'
      StrCpy $3 0
      ${if} $1 <> 0
      ${andIf} $1 <> $2
        StrCpy $bannerWindow $0
        StrCpy $bannerThreadId $1
        # (0x00100000: SYNCHRONIZE, all it takes to wait for it.)
        System::Call 'kernel32::OpenThread(i 0x00100000, i 0, i r1) p .r3'
        StrCpy $bannerThread $3
      ${endIf}
      !insertmacro bridgeInstallerLog "Installed. The banner: window $0, thread $1 (the installer window's is $2), opened as $3."
    ${endIf}
  !macroend
!endif
