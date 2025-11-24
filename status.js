const fs = require('fs');
const path = require('path');
const https = require('https');

function checkServer() {
    console.log('Checking server status...\n');
    
    // Check status file
    const statusFile = path.join(__dirname, 'server.status.json');
    try {
        const status = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
        // tolerate older/newer keys
        const httpsPort = status.boundHttpsPort || status.httpsPort || status.requestedHttpsPort || 443;
        const httpPort = status.boundHttpPort || status.httpPort || status.requestedHttpPort || 80;
        const addrs = Array.isArray(status.addresses) ? status.addresses : (status.addresses ? [status.addresses] : []);
        console.log('Server is running:');
        console.log(`HTTPS (bound): ${httpsPort}`);
        console.log(`HTTP (bound): ${httpPort}`);
        console.log(`IPs: ${addrs.join(', ')}\n`);
        
        // Display TLS diagnostics if present
        if (typeof status.missing_sans !== 'undefined') {
            console.warn('TLS diagnostics:');
            console.warn('  missing SANs:', (status.missing_sans && status.missing_sans.length) ? status.missing_sans.join(', ') : 'none');
            console.warn('  openssl available:', !!status.openssl_available);
            // check for san_manual.cnf
            const manual = path.join(__dirname, 'san_manual.cnf');
            if (!status.openssl_available && fs.existsSync(manual)) {
                console.log(`A ready-to-edit SAN config exists at: ${manual}`);
                console.log('Run on a machine with OpenSSL:');
                console.log(`  openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout server.key -out server.cert -config "${manual}" -extensions v3_req`);
            }
            console.log('');
        }

        // Test connection
        const req = https.request({
            hostname: 'localhost',
            port: httpsPort,
            path: '/',
            method: 'HEAD',
            rejectUnauthorized: false,
            timeout: 2000
        }, (res) => {
            console.log(`✓ Connection test successful (${res.statusCode})`);
        });
        req.on('error', () => console.log('✗ Connection test failed'));
        req.end();
        
    } catch (e) {
        console.log('Server is not running.\nTo start the server:\n1. Double-click start.bat\n2. Or run: node server.js');
    }
}

checkServer();
