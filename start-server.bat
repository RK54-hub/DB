@echo off
echo Starting HTTPS server with unprivileged ports...
set HTTPS_PORT=8443
set HTTP_PORT=8080
node server.js
pause
