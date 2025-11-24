const fs = require('fs');
const path = require('path');
const https = require('https');

console.log('Checking server status...');

// Check status file
const statusPath = path.join(__dirname, 'server.status.json');
try {
    const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    console.log('\nServer is running:');
    console.log(`- HTTPS port: ${status.httpsPort}`);
    console.log(`- HTTP port: ${status.httpPort}`);
    console.log(`- Available at: ${status.addresses.join(', ')}`);
    console.log(`- Started: ${status.timestamp}`);
} catch (e) {
    console.log('\nServer is NOT running (no status file found)');
    console.log('To start the server, run: start-server.bat');
}
