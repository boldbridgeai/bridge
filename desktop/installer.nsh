# What Bridge AI adds to electron-builder's Windows installer (package.json, build.nsis.include).
#
# The one-click installer's "Installing, please wait" window is the SpiderBanner plugin's, drawn by a
# thread of the plugin's own that nothing waits for. When the installer quits, its window closes, that
# thread wakes to end, and NSIS unloads the plugin straight away (then deletes its temporary folder, a
# whole copy of the app, which takes seconds). If the thread hasn't run before the unload, it runs on
# in a plugin that's gone and the installer crashes (0xC0000005 in SpiderBanner.dll_unloaded), after
# Bridge AI is installed and opened: on GitHub's Windows machines about one install in ten, while the
# app starting keeps the computer busy. So the installer keeps hold of that thread, and once its window
# has closed it waits for the thread to end (5 seconds at most) before NSIS unloads the plugin.
# A silent install (an update: install.ps1's /S) shows no banner, and is left as it was.

!ifndef BUILD_UNINSTALLER
  !macro customHeader
    Var bannerThread

    Function .onGUIEnd
      ${if} $bannerThread != ""
        System::Call 'kernel32::WaitForSingleObject(p $bannerThread, i 5000)'
        System::Call 'kernel32::CloseHandle(p $bannerThread)'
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
      ${if} $1 <> 0
      ${andIf} $1 <> $2
        # (0x00100000: SYNCHRONIZE, all it takes to wait for it.)
        System::Call 'kernel32::OpenThread(i 0x00100000, i 0, i r1) p .r0'
        ${if} $0 <> 0
          StrCpy $bannerThread $0
        ${endIf}
      ${endIf}
    ${endIf}
  !macroend
!endif
