@echo off
setlocal
cd /d "%~dp0helper" || exit /b 1
"%~dp0helper\Netstat.Helper.exe" %*
exit /b %errorlevel%
