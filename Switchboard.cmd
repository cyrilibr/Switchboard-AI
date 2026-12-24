@echo off
rem Runs the start script for this one window only. No system setting is changed.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" %*
if errorlevel 1 pause
