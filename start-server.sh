#!/bin/bash
# Start with unprivileged ports by default
export HTTPS_PORT=8443
export HTTP_PORT=8080
node server.js
