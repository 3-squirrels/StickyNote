@echo off
chcp 65001 >nul
echo ================================
echo   桌面便签工具 - 打包脚本
echo ================================
echo.

set VENV_PY=venv\Scripts\python.exe

if not exist "%VENV_PY%" (
    echo [1/5] 创建虚拟环境...
    py -3.12 -m venv venv
    if errorlevel 1 (
        echo 虚拟环境创建失败！请确保已安装 Python 3.12+
        pause
        exit /b 1
    )
)

echo [2/5] 安装依赖库...
"%VENV_PY%" -m pip install pystray Pillow pyinstaller --quiet
if errorlevel 1 (
    echo 依赖安装失败！
    pause
    exit /b 1
)
echo.

echo [3/5] 生成应用图标...
"%VENV_PY%" create_icon.py
if errorlevel 1 (
    echo 图标生成失败！
    pause
    exit /b 1
)
echo.

echo [4/5] 打包 EXE...
"%VENV_PY%" -m PyInstaller --noconfirm --onefile --windowed --icon=icon.ico --name StickyNotes --collect-all pystray --collect-all PIL sticky_notes.py
if errorlevel 1 (
    echo 打包失败！
    pause
    exit /b 1
)
echo.

echo [5/5] 完成！
echo EXE 文件位于: dist\StickyNotes.exe
echo.
pause
