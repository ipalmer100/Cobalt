@echo off
setlocal

rem ---------------------------------------------------------------------
rem  Run Cobalt without the .exe.
rem
rem  Some managed Windows machines refuse to run a freshly-built, unsigned
rem  executable at all -- Defender's "block executable files unless they
rem  meet a prevalence, age, or trusted list criterion" rule is the usual
rem  one, and a binary compiled ten minutes ago meets none of those.
rem
rem  This starts exactly the same application through Python instead. Same
rem  server, same UI, same port -- the only difference is that no new
rem  executable is involved, so allow-listing has nothing to object to.
rem
rem  This is a stopgap, not a way around a security control: tell whoever
rem  manages your machine that you are running it, and get the .exe signed
rem  or allow-listed for anything beyond your own use.
rem ---------------------------------------------------------------------

cd /d "%~dp0.."

echo ============================================================
echo  Cobalt - starting from source
echo ============================================================
echo.

if not exist "packaging\.build-venv\Scripts\python.exe" goto :no_venv
if not exist "frontend\dist\index.html" goto :no_frontend

rem frontend\dist is a build artifact, not source. A git pull rewrites the
rem TypeScript and leaves the built interface exactly as it was, while the
rem backend updates itself -- it is installed editable into the venv, so it
rem is read from the source tree on every start. The two halves therefore
rem drift apart silently, and the result looks completely normal: this
rem week's server behind last month's screen, with a new feature that is
rem "missing" because the part of it you can see was never rebuilt.
call :frontend_is_stale
if errorlevel 1 goto :stale_frontend

:frontend_ok
echo Starting Cobalt. Your browser will open in a moment.
echo Close this window to stop it.
echo.
packaging\.build-venv\Scripts\python.exe -m cobalt.desktop
goto :end

:no_venv
echo The build environment is missing.
echo.
echo Run the build first - it creates the environment this needs:
echo.
echo     packaging\build_windows_exe.bat
echo.
echo If the build itself is what is being blocked, install the app into
echo your own Python instead and run it from there:
echo.
echo     python -m pip install -e backend
echo     python -m cobalt.desktop
echo.
exit /b 1

:no_frontend
echo The frontend has not been built, so there would be no interface to
echo show. Build it once:
echo.
echo     cd frontend
echo     npm install
echo     npm run build
echo     cd ..
echo.
echo Or just run packaging\build_windows_exe.bat, which does this too.
echo.
exit /b 1

:stale_frontend
echo The interface is older than the code it was built from.
echo.
echo   Something under frontend\src has changed since frontend\dist was
echo   last built - a git pull, usually. Cobalt will still start, but the
echo   screen you get is the previous build: the backend reads itself from
echo   the source tree, the interface does not.
echo.
choice /c yn /n /m "Rebuild the interface now? [Y/N] "
if errorlevel 2 goto :frontend_ok
where npm >nul 2>nul
if errorlevel 1 goto :no_npm
echo.
echo === Rebuilding the interface ===
pushd frontend
call npm install
if errorlevel 1 goto :rebuild_failed
call npm run build
if errorlevel 1 goto :rebuild_failed
popd
echo.
echo   Rebuilt.
echo.
goto :frontend_ok

:rebuild_failed
popd
echo.
echo   The rebuild failed - the reason is in the npm output above. Most
echo   often it is no internet access, or a proxy blocking npm.
echo.
echo   Starting with the interface that was already built, so you can
echo   still work. It is the older one.
echo.
goto :frontend_ok

:no_npm
echo.
echo   npm is not on PATH, so the interface cannot be rebuilt here.
echo   Starting with the one that is already built. It is the older one.
echo.
goto :frontend_ok

rem Exits 1 when anything the interface is built from is newer than the
rem build itself. A subroutine, reached by `call`, which returns to the
rem line after it. If the check cannot run at all it reports "not stale":
rem a launcher that refuses to start because it could not read a timestamp
rem would be worse than the problem it is warning about.
:frontend_is_stale
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try {" ^
  "$built = (Get-Item 'frontend\dist\index.html').LastWriteTimeUtc;" ^
  "$newest = Get-ChildItem -File -Recurse -ErrorAction SilentlyContinue -Path 'frontend\src','frontend\index.html','frontend\package.json' | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1;" ^
  "if ($newest -and $newest.LastWriteTimeUtc -gt $built) { exit 1 };" ^
  "exit 0" ^
  "} catch { exit 0 }"
goto :eof

:end
endlocal
