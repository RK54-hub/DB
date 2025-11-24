#!/bin/bash

# Create OpenSSL configuration
cat > openssl.cnf << EOF
[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
C = IN
ST = Tamil Nadu
L = Trichy
O = RK Live Tracking System
OU = Development
CN = RK Live Tracking

[v3_req]
basicConstraints = CA:FALSE
keyUsage = nonRepudiation, digitalSignature, keyEncipherment
subjectAltName = @alt_names

[alt_names]
DNS.1 = localhost
DNS.2 = *.localhost
IP.1 = 127.0.0.1
IP.2 = 172.31.160.1
EOF

# Generate private key and certificate
openssl req -x509 \
    -newkey rsa:2048 \
    -nodes \
    -keyout server.key \
    -out server.cert \
    -config openssl.cnf \
    -days 365 \
    -sha256

# Clean up config
rm openssl.cnf

echo "Generated server.key and server.cert with IP 172.31.160.1 included"
echo "Import server.cert into your browser's trusted certificates"
