const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os'); // Add os module
const crypto = require('crypto');
const child_process = require('child_process');

const HTTP_PORT = process.env.HTTP_PORT || 80;
const HTTPS_PORT = process.env.HTTPS_PORT || 443;
const REQUESTED_HTTPS_PORT = Number(HTTPS_PORT); // added: record the port the user requested
const KEY = path.join(__dirname, 'server.key');
const CERT = path.join(__dirname, 'server.cert');
const CA_CERT = path.join(__dirname, 'ca.crt'); // added: optional local CA
const PFX = path.join(__dirname, 'server.pfx'); // new: accept a PFX bundle as an alternative

// Basic MIME types
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Safe path joining to prevent directory traversal
function safeJoin(base, target) {
  const normalizedPath = path.normalize('/' + target).replace(/^(\.\.(\/|\\|$))+/, '');
  return path.join(base, normalizedPath);
}

// Verify SSL files exist (updated: try to auto-generate if missing or use PFX)
function _getLocalIPsForCert() {
  const ifs = os.networkInterfaces();
  const out = new Set(['127.0.0.1', 'localhost']);
  Object.keys(ifs || {}).forEach(k => {
    (ifs[k] || []).forEach(i => {
      if (!i.internal && i.family === 'IPv4') out.add(i.address);
    });
  });
  return Array.from(out);
}

function tryGenerateCertWithSANs() {
  try {
    child_process.execSync('openssl version', { stdio: 'ignore' });
  } catch (e) {
    return { ok: false, reason: 'openssl-not-found' };
  }

  const ips = _getLocalIPsForCert();
  const cnfPath = path.join(__dirname, 'san_auto.cnf');
  const altLines = [];
  let dnsIndex = 1, ipIndex = 1;
  ips.forEach(v => {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) {
      altLines.push(`IP.${ipIndex} = ${v}`); ipIndex++;
    } else {
      altLines.push(`DNS.${dnsIndex} = ${v}`); dnsIndex++;
    }
  });

  const cnf = `
[ req ]
default_bits       = 2048
distinguished_name = req_distinguished_name
req_extensions     = v3_req
prompt = no

[ req_distinguished_name ]
CN = localhost

[ v3_req ]
subjectAltName = @alt_names

[ alt_names ]
${altLines.join('\n')}
`.trim();

  try {
    fs.writeFileSync(cnfPath, cnf, 'utf8');
    const cmd = `openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout "${KEY}" -out "${CERT}" -config "${cnfPath}" -extensions v3_req`;
    child_process.execSync(cmd, { stdio: 'inherit' });
    try { fs.unlinkSync(cnfPath); } catch (e) {}
    return { ok: true };
  } catch (e) {
    try { if (fs.existsSync(cnfPath)) fs.unlinkSync(cnfPath); } catch (e2) {}
    return { ok: false, reason: e && e.message ? e.message : 'generate-failed' };
  }
}

// If key/cert missing, attempt to generate a self-signed cert with SANs (requires openssl)
if (!fs.existsSync(KEY) || !fs.existsSync(CERT)) {
  console.warn('SSL files missing. Attempting to generate a self-signed certificate with detected SANs (requires OpenSSL)...');
  const gen = tryGenerateCertWithSANs();
  if (!gen.ok) {
    if (gen.reason === 'openssl-not-found') {
      console.error('OpenSSL not found on PATH. Install openssl or generate server.key/server.cert manually before starting the server.');
    } else {
      console.error('Failed to auto-generate certificate:', gen.reason);
    }
    console.error('Generate manually (example):');
    console.error('  openssl req -nodes -new -x509 -keyout server.key -out server.cert -subj "/CN=localhost"');
    process.exit(1);
  } else {
    console.log('Auto-generated server.key and server.cert.');
  }
}

// NEW: write a Windows PowerShell helper to generate a self-signed cert and export server.pfx
function writeWindowsPowershellHelper(ips, outName = 'generate-cert-win.ps1', pfxOut = 'server.pfx', pfxPassword = 'localdev') {
  try {
    const uniq = Array.from(new Set(['localhost', '127.0.0.1', ...ips]));
    // Build DNS list for -DnsName (PowerShell will accept these; for complex SAN including IPs more advanced text extension may be needed)
    const dnsList = uniq.map(s => `"${s}"`).join(', ');
    const script = `# PowerShell script to create a self-signed certificate and export to ${pfxOut}
# Run as Administrator:
#   powershell -ExecutionPolicy Bypass -File .\\${outName}

$dns = @(${dnsList})
$cert = New-SelfSignedCertificate -Subject "CN=localhost" -DnsName $dns -NotAfter (Get-Date).AddYears(1) -CertStoreLocation "Cert:\\LocalMachine\\My"
$pwd = ConvertTo-SecureString -String "${pfxPassword}" -Force -AsPlainText
Export-PfxCertificate -Cert ("Cert:\\LocalMachine\\My\\" + $cert.Thumbprint) -FilePath "${pfxOut}" -Password $pwd
Write-Output "Generated ${pfxOut} (password: ${pfxPassword}). Copy ${pfxOut} to the server folder and restart the Node server."
`;
    const outPath = path.join(__dirname, outName);
    fs.writeFileSync(outPath, script, 'utf8');
    return outPath;
  } catch (e) {
    return null;
  }
}

// If neither key/cert nor pfx exist, attempt generation (try OpenSSL first, fallback to writing helper for Windows)
if (!fs.existsSync(PFX) && (!fs.existsSync(KEY) || !fs.existsSync(CERT))) {
  console.warn('No PFX or key/cert pair found. Attempting to generate a self-signed certificate (OpenSSL preferred)...');
  const gen = tryGenerateCertWithSANs();
  if (!gen.ok) {
    // OpenSSL not available or failed
    const detected = _getLocalIPsForCert();
    if (process.platform === 'win32') {
      const ps = writeWindowsPowershellHelper(detected);
      if (ps) {
        console.warn('OpenSSL not found or generation failed. A PowerShell helper has been written to generate a PFX on Windows:');
        console.warn(`  ${ps}`);
        console.warn('Run PowerShell as Administrator:');
        console.warn(`  powershell -ExecutionPolicy Bypass -File .\\${path.basename(ps)}`);
        console.warn('After running, copy the generated server.pfx into this folder and restart the server.');
        console.warn('Default PFX password used in script: "localdev". You can change it inside the script before running.');
      } else {
        console.warn('Could not write Windows helper script. Create server.key/server.cert or server.pfx with SANs manually.');
      }
    } else {
      // Non-Windows: write san_manual.cnf already handled elsewhere; just print guidance
      console.error('OpenSSL not found on PATH. Install OpenSSL or generate server.key/server.cert (with SANs) manually before starting the server.');
      console.error('Example (when you have OpenSSL):');
      console.error('  openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout server.key -out server.cert -config san.cnf -extensions v3_req');
    }
    // do not exit here — we'll fall through and let later code attempt to load PFX or key/cert (if user created them)
  } else {
    console.log('Auto-generated server.key and server.cert via OpenSSL.');
  }
}

// Add secure HTTPS options (use PFX if present, otherwise key/cert)
let secureOptions;
if (fs.existsSync(PFX)) {
  secureOptions = {
    pfx: fs.readFileSync(PFX),
    passphrase: process.env.PFX_PASSPHRASE || 'localdev',
    ...(fs.existsSync(CA_CERT) ? { ca: fs.readFileSync(CA_CERT) } : {}),
    honorCipherOrder: true,
    secureOptions: crypto.constants.SSL_OP_NO_TLSv1 | crypto.constants.SSL_OP_NO_TLSv1_1,
    ciphers: [
      "ECDHE-ECDSA-AES128-GCM-SHA256",
      "ECDHE-RSA-AES128-GCM-SHA256",
      "ECDHE-ECDSA-AES256-GCM-SHA384",
      "ECDHE-RSA-AES256-GCM-SHA384"
    ].join(':'),
    minVersion: 'TLSv1.2',
    requestCert: false
  };
  console.log('Using server.pfx for HTTPS (passphrase from env PFX_PASSPHRASE or default "localdev").');
} else {
  if (!fs.existsSync(KEY) || !fs.existsSync(CERT)) {
    console.error('No usable certificate found (server.pfx or server.key/server.cert). Please generate one and restart the server.');
    process.exit(1);
  }
  secureOptions = {
    key: fs.readFileSync(KEY),
    cert: fs.readFileSync(CERT),
    ...(fs.existsSync(CA_CERT) ? { ca: fs.readFileSync(CA_CERT) } : {}),
    honorCipherOrder: true,
    secureOptions: crypto.constants.SSL_OP_NO_TLSv1 | crypto.constants.SSL_OP_NO_TLSv1_1,
    ciphers: [
      "ECDHE-ECDSA-AES128-GCM-SHA256",
      "ECDHE-RSA-AES128-GCM-SHA256",
      "ECDHE-ECDSA-AES256-GCM-SHA384",
      "ECDHE-RSA-AES256-GCM-SHA384"
    ].join(':'),
    minVersion: 'TLSv1.2',
    requestCert: false
  };
}

// Informative message if local CA isn't present
if (!fs.existsSync(CA_CERT)) {
  console.warn('Local CA (ca.crt) not found — browsers will consider the certificate untrusted.');
  console.warn('To create a local CA and a CA-signed server certificate, run: ./generate-cert-with-ca.sh (in this project folder)');
  console.warn('Then import ca.crt into your browser/OS trust store and restart the server.');
}

// Add security headers middleware
function addSecurityHeaders(res) {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; object-src 'none'");
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
}

// Add rate limiting
const rateLimit = new Map();
function checkRateLimit(ip) {
    const now = Date.now();
    const limit = 100; // requests per minute
    const resetTime = 60 * 1000; // 1 minute
    
    if (!rateLimit.has(ip)) {
        rateLimit.set(ip, { count: 1, firstRequest: now });
        return true;
    }
    
    const client = rateLimit.get(ip);
    if (now - client.firstRequest > resetTime) {
        client.count = 1;
        client.firstRequest = now;
        return true;
    }
    
    client.count++;
    return client.count <= limit;
}

// Enhance security options
secureOptions = {
    ...secureOptions,
    minVersion: 'TLSv1.3',  // Force TLS 1.3
    cipherSuites: [         // Strong ciphers only
        'TLS_AES_256_GCM_SHA384',
        'TLS_AES_128_GCM_SHA256'
    ],
    honorCipherOrder: true,
    sessionTimeout: 600,    // 10 minutes
    ticketKeys: crypto.randomBytes(48), // Rotate session tickets
    handshakeTimeout: 10000 // 10 second handshake timeout
};

// Handle file serving
function serveFile(req, res) {
  const clientIP = req.socket.remoteAddress;
  
  // Basic DoS protection
  if (!checkRateLimit(clientIP)) {
      res.writeHead(429);
      res.end('Too Many Requests');
      return;
  }
  
  // Validate request
  if (req.headers['content-length'] > 1e6) { // 1MB limit
      res.writeHead(413);
      res.end('Payload Too Large');
      return;
  }
  
  if (!/^[a-zA-Z0-9\-._~/]+$/.test(req.url.replace(/\?.*$/, ''))) {
      res.writeHead(400);
      res.end('Invalid Request');
      return;
  }

  try {
    addSecurityHeaders(res);
    const urlPath = decodeURIComponent(new URL(req.url, 'https://localhost').pathname);
    let filePath = urlPath === '/' ? '/index.html' : urlPath;
    filePath = safeJoin(__dirname, filePath);

    // Prevent serving files outside root
    if (!filePath.startsWith(__dirname)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }

      // Handle HEAD requests
      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Content-Length': stats.size
        });
        res.end();
        return;
      }

      // Serve file
      const stream = fs.createReadStream(filePath);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
      });
      stream.pipe(res);
    });
  } catch (e) {
    console.error('Error serving:', e);
    res.writeHead(500);
    res.end('Server Error');
  }
}

// Add function to get IP addresses
function getServerAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  
  Object.keys(interfaces).forEach((ifname) => {
    interfaces[ifname].forEach((iface) => {
      // Skip internal and non-IPv4 addresses
      if (!iface.internal && iface.family === 'IPv4') {
        addresses.push(iface.address);
      }
    });
  });
  
  return addresses;
}

// New: check whether certificate text contains a given IP (uses openssl if present)
function certContainsValue(value) {
  try {
    // Try to extract textual cert data using openssl (works if openssl is on PATH)
    const out = child_process.execSync(`openssl x509 -noout -text -in "${CERT}"`, { encoding: 'utf8', stdio: ['pipe','pipe','ignore'] });
    return out.indexOf(value) !== -1;
  } catch (e) {
    // fallback: try to search raw PEM for the value (rarely useful for SANs)
    try {
      const pem = fs.readFileSync(CERT, 'utf8');
      return pem.indexOf(value) !== -1;
    } catch (e2) {
      return false;
    }
  }
}

// Add function to perform quick self-tests against localhost/127.0.0.1 and detected IPs
function runSelfTests(port) {
  const addresses = ['localhost', '127.0.0.1', ...getServerAddresses()];
  const optionsBase = {
    method: 'GET',
    rejectUnauthorized: false, // allow self-signed for the test
    timeout: 5000
  };

  addresses.forEach(addr => {
    const url = `https://${addr}:${port}/`;
    const opts = Object.assign({}, optionsBase, { host: addr, port, path: '/' });
    const req = https.request(opts, (res) => {
      console.log(`Self-test OK: https://${addr}:${port} -> status ${res.statusCode}`);
      res.on('data', () => {}); // drain
      res.on('end', () => {});
    });
    req.on('error', (err) => {
      console.warn(`Self-test ERROR: https://${addr}:${port} -> ${err.message}`);
      // provide quick hints for common errors
      if (err.code === 'ECONNREFUSED') {
        console.warn('  -> Connection refused: server may not be listening on this interface/port.');
      } else if (err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH') {
        console.warn('  -> Host/Network unreachable: check network interfaces and routing.');
      } else if (err.code === 'EPROTO' || err.message.includes('certificate')) {
        console.warn('  -> TLS/certificate issue: browser may show ERR_CERT_AUTHORITY_INVALID. Import CA or use mkcert.');
      }
    });
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.end();
  });
}

// Removed static server creation/listen above and replace with dynamic creation + retry logic
function createServers() {
	// create new server instances so retries are clean
	const httpsServerLocal = https.createServer(secureOptions, serveFile);
	const httpServerLocal = http.createServer((req, res) => {
		let host = req.headers.host || 'localhost';
		host = host.replace(/:\d+$/, '');
		const redirectUrl = `https://${host}${req.url}`;
		res.writeHead(301, { Location: redirectUrl });
		res.end();
	});
	return { httpsServerLocal, httpServerLocal };
}

async function tryStart(initialHttpsPort, initialHttpPort) {
	const tried = new Set();
	let httpsPort = Number(initialHttpsPort);
	let httpPort = Number(initialHttpPort);
	const maxRetries = 5;

	for (let attempt = 0; attempt < maxRetries; attempt++) {
		const key = `h${httpsPort}-p${httpPort}`;
		if (tried.has(key)) { httpsPort++; httpPort++; continue; }
		tried.add(key);

		const { httpsServerLocal, httpServerLocal } = createServers();

		// attach helpful error handlers for this attempt
		let httpsListenError = null, httpListenError = null;

		httpsServerLocal.on('error', (e) => {
			httpsListenError = e;
		});
		httpServerLocal.on('error', (e) => {
			httpListenError = e;
		});

		try {
			await new Promise((resolve, reject) => {
				let resolved = false;
				httpsServerLocal.once('listening', () => {
					// only resolve when both servers are listening (or http is optional)
					if (!resolved) resolved = true, resolve();
				});
				httpsServerLocal.once('error', (e) => { if (!resolved) resolved = true, reject(e); });

				httpsServerLocal.listen(httpsPort, '0.0.0.0');
			});
		} catch (err) {
			// handle https listen error
			const code = err && err.code ? err.code : '(unknown)';
			console.error(`Failed to bind HTTPS on port ${httpsPort}:`, code, err && err.message ? err.message : '');
			// try fallback behavior below
		}

		// attempt to start HTTP redirect server (best-effort; not critical)
		try {
			await new Promise((resolve, reject) => {
				let resolved = false;
				httpServerLocal.once('listening', () => { if (!resolved) resolved = true, resolve(); });
				httpServerLocal.once('error', (e) => { if (!resolved) resolved = true, reject(e); });
				httpServerLocal.listen(httpPort, '0.0.0.0');
			});
		} catch (err) {
			console.error(`Failed to bind HTTP on port ${httpPort}:`, err && err.code ? err.code : '(unknown)', err && err.message ? err.message : '');
		}

		// If HTTPS actually listening, print infos and run diagnostics
		const boundInfo = httpsServerLocal.address && httpsServerLocal.address();
		if (boundInfo) {
			const boundHttpsPort = typeof boundInfo === 'object' ? boundInfo.port : httpsPort;
			console.log('\nHTTPS server running on:');
			console.log(`- Requested: https://localhost:${REQUESTED_HTTPS_PORT}`);
			console.log(`- Bound: https://localhost:${boundHttpsPort}`);

			const ips = getServerAddresses();
			if (ips.length > 0) {
				console.log('\nAvailable on network at:');
				ips.forEach(ip => { console.log(`- https://${ip}:${httpsPort}`); });
			} else {
				console.log('\nNo non-localhost IPv4 interfaces detected on this machine.');
			}

			// SAN check
			const missing = (getServerAddresses()).filter(ip => !certContainsValue(ip));
			if (missing.length) {
				console.warn('\nWARNING: certificate SANs missing for IP(s):', missing.join(', '));
				console.warn('Regenerate certificate with those IPs in san.cnf and re-run the server.');
			} else {
				console.log('\nCertificate appears to include detected network IPs (SAN check passed).');
			}

			console.log('\nNote: Accept/trust the certificate in your browser for local/testing use.');
			try { runSelfTests(httpsPort); } catch (e) { console.error('Self-test error:', e && e.message ? e.message : e); }

			// --- UPDATED: write status file with requested vs bound ports ---
			try {
					const statusPath = path.join(__dirname, 'server.status.json');

                    // NEW: diagnostics for SANs / OpenSSL
                    const detectedLocalIps = getLocalIPs();
                    const missingSanIps = detectedLocalIps.filter(ip => !certContainsValue(ip));
                    let opensslAvailable = true;
                    try { child_process.execSync('openssl version', { stdio: 'ignore' }); } catch (e) { opensslAvailable = false; }

					const status = {
						started: true,
						requestedHttpsPort: REQUESTED_HTTPS_PORT,
						boundHttpsPort: boundHttpsPort,
						requestedHttpPort: Number(initialHttpPort),
						boundHttpPort: httpPort,
						addresses: getServerAddresses(),
						detected_local_ips: detectedLocalIps,
						missing_sans: missingSanIps,
						openssl_available: opensslAvailable,
						timestamp: new Date().toISOString()
					};

                    // NEW: attempt to read latest stroad location immediately
                    const dbPath = resolveDbPath();
                    if (dbPath) {
                      try {
                        const latest = await fetchLatestStroad(dbPath);
                        if (latest) status.latestLocation = latest;
                        else status.latestLocation = null;
                      } catch (e) {
                        status.latestLocation = null;
                      }
                      status.dbPath = dbPath;
                    } else {
                      status.latestLocation = null;
                    }

					fs.writeFileSync(statusPath, JSON.stringify(status, null, 2), 'utf8');
					console.log('Wrote status file:', statusPath);

					// NEW: start periodic poll to refresh latestLocation in status file
					if (dbPath) {
					  const pollIntervalMs = Number(process.env.DB_POLL_MS) || 5000;
					  setInterval(async () => {
						try {
						  const latest = await fetchLatestStroad(dbPath);
						  let current = {};
						  try { current = JSON.parse(fs.readFileSync(statusPath, 'utf8')); } catch(e){}
						  current.latestLocation = latest || null;
						  current.timestamp = new Date().toISOString();
						  fs.writeFileSync(statusPath, JSON.stringify(current, null, 2), 'utf8');
						} catch (e) {
						  // don't crash on polling errors
						}
					  }, pollIntervalMs);
					}
				} catch (e) {
					console.warn('Could not write status file:', e && e.message ? e.message : e);
				}

			// attach graceful shutdown handlers to these server instances
			process.on('SIGINT', () => { try { httpsServerLocal.close(); httpServerLocal.close(); } catch(e){} try{ fs.unlinkSync(path.join(__dirname,'server.status.json')); } catch(e){} process.exit(0); });
			return; // success
		}

		// Determine reason for failure and decide next port to try
		const httpsErr = httpsListenError || { code: '' };
		if (httpsErr.code === 'EACCES') {
			// permission denied, try unprivileged ports
			console.warn(`Permission denied binding to port ${httpsPort}. Trying unprivileged ports 8443/8080...`);
			httpsPort = 8443; httpPort = 8080;
		} else if (httpsErr.code === 'EADDRINUSE') {
			console.warn(`Port ${httpsPort} in use. Trying port ${httpsPort+1}...`);
			httpsPort = httpsPort + 1; httpPort = httpPort + 1;
		} else {
			// generic fallback increment
			console.warn('Unexpected HTTPS bind error; trying next port pair...');
			httpsPort++; httpPort++;
		}
		// small delay before retry
		await new Promise(r => setTimeout(r, 250));
	}

	console.error('Unable to start servers after several attempts. Review errors above (privileges, firewall, or port conflicts).');
	console.error('Options: run as admin, open firewall port, or set HTTPS_PORT/HTTP_PORT env to unprivileged ports (e.g. 8443/8080).');
	process.exit(1);
}

// NEW: resolve DB path (env DB_PATH preferred, otherwise look for common files)
function resolveDbPath() {
  const envPath = process.env.DB_PATH;
  if (envPath) return path.isAbsolute(envPath) ? envPath : path.join(__dirname, envPath);
  const candidates = ['stroad.db', 'stroad.sqlite', 'app.db', 'database.sqlite', 'data.db'];
  for (const c of candidates) {
    const p = path.join(__dirname, c);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// NEW: fetch latest row from 'stroad' table (tries reasonable column names)
function fetchLatestStroad(dbPath) {
  return new Promise((resolve) => {
    if (!dbPath) return resolve(null);
    let sqlite3;
    try {
      sqlite3 = require('sqlite3').verbose();
    } catch (e) {
      console.warn('sqlite3 module not available. Set DB_PATH or install sqlite3 to enable live location tracking (npm i sqlite3).');
      return resolve(null);
    }
    const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READONLY, (err) => {
      if (err) {
        console.warn('Failed to open DB for live location:', err.message);
        return resolve(null);
      }
      // Try queries that select newest row by common timestamp/id columns
      const queries = [
        `SELECT * FROM stroad ORDER BY timestamp DESC LIMIT 1`,
        `SELECT * FROM stroad ORDER BY created_at DESC LIMIT 1`,
        `SELECT * FROM stroad ORDER BY id DESC LIMIT 1`,
        `SELECT * FROM locations ORDER BY timestamp DESC LIMIT 1`,
        `SELECT * FROM location ORDER BY timestamp DESC LIMIT 1`,
      ];
      (function tryNext(i){
        if (i >= queries.length) {
          db.close();
          return resolve(null);
        }
        db.get(queries[i], (err, row) => {
          if (err || !row) return tryNext(i+1);
          db.close();
          return resolve(row);
        });
      })(0);
    });
  });
}

// NEW: helper to list local IPv4 addresses (non-internal)
function getLocalIPs() {
  const ifs = os.networkInterfaces();
  const out = [];
  Object.keys(ifs).forEach(k => {
    (ifs[k] || []).forEach(i => {
      if (!i.internal && i.family === 'IPv4') out.push(i.address);
    });
  });
  return Array.from(new Set(out));
}

// NEW: attempt to regenerate server.key/server.cert with SANs (requires openssl)
// - will back up existing files (server.key.bak.TIMESTAMP, server.cert.bak.TIMESTAMP)
// - creates a temporary san.cnf in the same directory and runs openssl to produce new key/cert
function regenerateCertWithSANs(ips) {
  try {
    child_process.execSync('openssl version', { stdio: 'ignore' });
  } catch (e) {
    console.warn('OpenSSL not found on PATH; cannot auto-regenerate certificate with SANs.');
    return false;
  }

  const cnfPath = path.join(__dirname, 'san.cnf');
  const nowHash = Date.now();
  const keyBak = KEY + `.bak.${nowHash}`;
  const certBak = CERT + `.bak.${nowHash}`;

  // Build alt_names section
  const altLines = [];
  let dnsIndex = 1, ipIndex = 1;
  // always include localhost & 127.0.0.1
  const all = ['localhost', '127.0.0.1', ...ips];
  const uniq = Array.from(new Set(all));
  uniq.forEach(v => {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) {
      altLines.push(`IP.${ipIndex} = ${v}`); ipIndex++;
    } else {
      altLines.push(`DNS.${dnsIndex} = ${v}`); dnsIndex++;
    }
  });

  const cnf = `
[ req ]
default_bits       = 2048
distinguished_name = req_distinguished_name
req_extensions     = v3_req
prompt = no

[ req_distinguished_name ]
CN = localhost

[ v3_req ]
subjectAltName = @alt_names

[ alt_names ]
${altLines.join('\n')}
`.trim();

  try {
    fs.writeFileSync(cnfPath, cnf, 'utf8');

    // backup old files if present
    try { if (fs.existsSync(KEY)) fs.copyFileSync(KEY, keyBak); } catch(e){}
    try { if (fs.existsSync(CERT)) fs.copyFileSync(CERT, certBak); } catch(e){}

    // Generate new self-signed cert with SANs
    // Use rsa:2048 key; produce x509 cert valid 365 days
    const cmd = `openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout "${KEY}" -out "${CERT}" -config "${cnfPath}" -extensions v3_req`;
    child_process.execSync(cmd, { stdio: 'inherit' });

    // cleanup config (optional)
    try { fs.unlinkSync(cnfPath); } catch (e) {}

    console.log('Generated new server.key and server.cert with SANs for:', uniq.join(', '));
    console.log(`Backups (if existed): ${keyBak} ${certBak}`);
    return true;
  } catch (e) {
    console.warn('Failed to auto-generate certificate with SANs:', e && e.message ? e.message : e);
    return false;
  }
}

// NEW helper: write a san.cnf for manual runs when openssl isn't available
function writeSanCnfForManualRun(ips, outName = 'san_manual.cnf') {
  try {
    const uniq = Array.from(new Set(['localhost', '127.0.0.1', ...ips]));
    let dnsIndex = 1, ipIndex = 1;
    const altLines = uniq.map(v => {
      if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) return `IP.${ipIndex++} = ${v}`;
      return `DNS.${dnsIndex++} = ${v}`;
    });

    const cnf = `
[ req ]
default_bits       = 2048
distinguished_name = req_distinguished_name
req_extensions     = v3_req
prompt = no

[ req_distinguished_name ]
CN = localhost

[ v3_req ]
subjectAltName = @alt_names

[ alt_names ]
${altLines.join('\n')}
`.trim();

    const p = path.join(__dirname, outName);
    fs.writeFileSync(p, cnf, 'utf8');
    return p;
  } catch (e) {
    return null;
  }
}

// NEW: pre-start SAN check and optional auto-regeneration (so bound server uses correct cert)
// This attempts to regenerate certs if they are missing SAN entries for current IPs.
(async function ensureCertHasSANsThenStart() {
  try {
    const detectedIPs = getLocalIPs();
    const checkTargets = ['127.0.0.1', 'localhost', ...detectedIPs];
    const missing = checkTargets.filter(v => !certContainsValue(v));

    if (missing.length) {
      console.warn('Certificate SANs missing for:', missing.join(', '));

      // detect openssl availability
      let opensslAvailable = true;
      try { child_process.execSync('openssl version', { stdio: 'ignore' }); } catch (e) { opensslAvailable = false; }

      if (!opensslAvailable) {
        // write a manual san file so user can run the openssl command later
        const manualCnf = writeSanCnfForManualRun(detectedIPs, 'san_manual.cnf');
        console.warn('OpenSSL not found on PATH; cannot auto-regenerate certificate with SANs.');
        if (manualCnf) {
          console.warn(`Wrote a ready-to-use SAN config: ${manualCnf}`);
          console.warn('To generate a certificate (on a machine with OpenSSL), run:');
          console.warn(`openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout "${KEY}" -out "${CERT}" -config "${manualCnf}" -extensions v3_req`);
          console.warn('After generating, restart this server (or copy server.key/server.cert into this project).');
        } else {
          console.warn('Could not write san_manual.cnf; generate a certificate that includes these SANs manually.');
        }
      } else {
        // attempt regeneration using the automatic helper (existing behavior)
        const regenerated = regenerateCertWithSANs(detectedIPs);
        if (regenerated) {
          try {
            secureOptions.key = fs.readFileSync(KEY);
            secureOptions.cert = fs.readFileSync(CERT);
            console.log('Reloaded secureOptions with regenerated certificate.');
          } catch (e) { console.warn('Could not reload regenerated key/cert:', e && e.message ? e.message : e); }
        } else {
          // fallback: still write manual CNF so admin can regenerate later
          const manualCnf = writeSanCnfForManualRun(detectedIPs, 'san_manual.cnf');
          console.warn('Could not regenerate certificate automatically. A manual SAN config has been written (if possible).');
          if (manualCnf) {
            console.warn(`Manual SAN config: ${manualCnf}`);
            console.warn(`Run: openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout "${KEY}" -out "${CERT}" -config "${manualCnf}" -extensions v3_req`);
          }
        }
      }
    }
  } catch (e) {
    console.warn('Pre-start SAN check failed:', e && e.message ? e.message : e);
  }

  // Start servers (original call)
  tryStart(HTTPS_PORT, HTTP_PORT);
})();
