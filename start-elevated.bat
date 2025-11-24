@echo off
REM Start server with elevation and request HTTPS port 443
setlocal
set HTTPS_PORT=443
set HTTP_PORT=80

REM Use PowerShell to elevate and run node with the environment set
powershell -Command "Start-Process cmd -ArgumentList '/c set HTTPS_PORT=%HTTPS_PORT%&& set HTTP_PORT=%HTTP_PORT%&& node server.js' -Verb runAs"
endlocal
