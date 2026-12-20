@echo off
setlocal
cd /d "%~dp0"
echo Preparing Python 3.12
py -3.12 -m venv .venv || goto fail
echo Installing dependencies
.venv\Scripts\python -m pip install pywebview==6.2.1 pyinstaller==6.22.3 pymobiledevice3==11.78.1 || goto fail
echo Building Wayline
.venv\Scripts\python -m PyInstaller --noconfirm --onefile --windowed --icon wayline.ico --name "Wayline" --add-data "ui;ui" --collect-all webview --copy-metadata pymobiledevice3 --collect-data pygnuutils app.py || goto fail
powershell -NoProfile -Command "Copy-Item -LiteralPath 'dist\Wayline.exe' -Destination ([Environment]::GetFolderPath('Desktop')) -ErrorAction Stop" || goto fail
echo Wayline.exe copied to your Desktop.
pause
exit /b 0
:fail
echo Build failed. See the error above.
pause
exit /b 1
