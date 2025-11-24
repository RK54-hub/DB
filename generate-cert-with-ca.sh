#!/usr/bin/env bash
set -e
# Generate a local CA and a CA-signed server certificate using san.cnf (must be in same folder).
# Usage (Git Bash): ./generate-cert-with-ca.sh

DIR="$(cd "$(dirname "$0")" && pwd)"
SAN_CFG="$DIR/san.cnf"
CA_KEY="$DIR/ca.key"
CA_CERT="$DIR/ca.crt"
SERVER_KEY="$DIR/server.key"
SERVER_CSR="$DIR/server.csr"
SERVER_CERT="$DIR/server.cert"

if [ ! -f "$SAN_CFG" ]; then
  echo "san.cnf not found in $DIR. Create san.cnf with your SANs (IPs/DNS) and retry."
  exit 1
fi

echo "Generating local CA (ca.key, ca.crt)..."
openssl genrsa -out "$CA_KEY" 4096
openssl req -x509 -new -nodes -key "$CA_KEY" -sha256 -days 3650 -out "$CA_CERT" -subj "/C=IN/ST=Tamil Nadu/L=Trichy/O=RK Live Tracking/OU=Development/CN=RK Local CA"

echo "Generating server key (server.key) and CSR..."
openssl genrsa -out "$SERVER_KEY" 2048
openssl req -new -key "$SERVER_KEY" -out "$SERVER_CSR" -config "$SAN_CFG"

echo "Signing server CSR with local CA to produce server.cert (with SANs)..."
openssl x509 -req -in "$SERVER_CSR" -CA "$CA_CERT" -CAkey "$CA_KEY" -CAcreateserial -out "$SERVER_CERT" -days 825 -sha256 -extfile "$SAN_CFG" -extensions v3_req

rm -f "$SERVER_CSR"

cat <<EOF

DONE
Files created in: $DIR
 - CA certificate (import this into your browser/OS trust store): $CA_CERT
 - Server key: $SERVER_KEY
 - Server certificate (signed by CA): $SERVER_CERT

Next steps:
1) Import '$CA_CERT' into your browser or OS Trusted Root Certification Authorities.
   - Chrome/Edge: Settings → Privacy and security → Security → Manage certificates → Import (Trusted Root)
   - Firefox: Preferences → Privacy & Security → View Certificates → Authorities → Import
   - Windows (Admin): run the PowerShell script import-ca-windows.ps1 (below)
2) Restart your browser.
3) Restart the Node server: node server.js
4) Visit https://127.0.0.1:443 (or https://localhost:443). The certificate warning should be gone for SAN-listed names/IPs.

Note: This CA is for local development only. Do NOT use in production.
EOF