const fs = require('fs');
const path = require('path');
const https = require('https');

// Check status file
const statusPath = path.join(__dirname, 'server.status.json');
let status = null;
try {
  status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  console.log('Server status file found:');
  console.log(JSON.stringify(status, null, 2));
} catch (e) {
  console.log('No server status file found - server may not be running');
}

// Try quick connection test
const ports = [443, 8443, status?.httpsPort].filter(Boolean);
ports.forEach(port => {
  const req = https.request({
    hostname: 'localhost',
    port: port,
    path: '/',
    method: 'HEAD',
    rejectUnauthorized: false,
    timeout: 2000
  }, (res) => {
    console.log(`Server responded on port ${port} with status ${res.statusCode}`);
    res.resume();
  });
  req.on('error', () => {});
  req.end();
});

// New: check DB for live location if status provides a dbPath
async function checkDatabaseForLiveLocation(statusObj) {
  if (!statusObj || !statusObj.dbPath) return;
  const dbPath = path.isAbsolute(statusObj.dbPath) ? statusObj.dbPath : path.join(__dirname, statusObj.dbPath);
  if (!fs.existsSync(dbPath)) {
    console.log(`DB file not found at ${dbPath}`);
    return;
  }

  const lower = dbPath.toLowerCase();
  if (lower.endsWith('.json')) {
    try {
      const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      // Try common shapes: array of entries or object with "locations"
      let entries = Array.isArray(data) ? data : data.locations || data.entries || [];
      if (!Array.isArray(entries)) entries = [];
      const latest = entries.slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0];
      if (latest) {
        console.log('Live location from JSON DB:', latest);
      } else {
        console.log('No location entries found in JSON DB');
      }
    } catch (err) {
      console.log('Failed to read JSON DB:', err.message);
    }
    return;
  }

  // Attempt SQLite
  let sqlite3;
  try {
    sqlite3 = require('sqlite3').verbose();
  } catch (e) {
    console.log('sqlite3 module not available. Install it (npm i sqlite3) to enable DB queries.');
    return;
  }

  const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READONLY, (err) => {
    if (err) {
      console.log('Failed to open SQLite DB:', err.message);
      return;
    }
    // Try likely table names and columns. Query tries "stroad" then "locations".
    const tryQueries = [
      `SELECT * FROM stroad ORDER BY timestamp DESC LIMIT 1`,
      `SELECT * FROM locations ORDER BY timestamp DESC LIMIT 1`,
      `SELECT * FROM location ORDER BY timestamp DESC LIMIT 1`
    ];
    (function tryNext(i) {
      if (i >= tryQueries.length) {
        console.log('No suitable table/rows found in SQLite DB (tried stroad/locations/location).');
        db.close();
        return;
      }
      db.get(tryQueries[i], (err, row) => {
        if (err || !row) {
          // try next query
          tryNext(i + 1);
        } else {
          console.log('Live location from SQLite DB:', row);
          db.close();
        }
      });
    })(0);
  });
}

checkDatabaseForLiveLocation(status);
