const fs = require('fs');
const path = require('path');
const https = require('https');
const { exec } = require('child_process');

console.log('Checking server status...\n');

// Check if node is running
exec('tasklist /fi "imagename eq node.exe"', (error, stdout) => {
    console.log('Node processes:', stdout || 'None found');
    
    // Check status file
    const statusPath = path.join(__dirname, 'server.status.json');
    try {
        const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
        console.log('\nServer appears to be running:');
        console.log(`- HTTPS port: ${status.httpsPort}`);
        console.log(`- HTTP port: ${status.httpPort}`);
        
        // Test connection
        const req = https.request({
            hostname: 'localhost',
            port: status.httpsPort,
            path: '/',
            method: 'HEAD',
            rejectUnauthorized: false,
            timeout: 2000
        }, (res) => {
            console.log(`\nConnection test successful (${res.statusCode})`);
        });
        req.on('error', (e) => {
            console.log('\nConnection failed:', e.message);
            console.log('\nTo start the server:\n1. Double-click start.bat\n2. Or run: HTTPS_PORT=8443 node server.js');
        });
        req.end();
    } catch (e) {
        console.log('\nServer is not running (no status file found)');
        console.log('To start the server:\n1. Double-click start.bat\n2. Or run: HTTPS_PORT=8443 node server.js');
    }
});
