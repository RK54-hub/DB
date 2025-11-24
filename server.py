from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import sqlite3, os
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, 'bus_tracking.db')

app = Flask(__name__, static_folder='.')
# make CORS explicitly permissive for all endpoints (helps mobile/other origins)
CORS(app, resources={r"/*": {"origins": "*"}}, supports_credentials=True)

# Public URL (set at runtime if ngrok or similar tunnel is started)
PUBLIC_URL = None

def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    c = conn.cursor()
    c.execute('''
        CREATE TABLE IF NOT EXISTS bus_entries (
            mobile TEXT PRIMARY KEY,
            name TEXT,
            lat REAL,
            lng REAL,
            busno TEXT,
            updated_at TEXT
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS access_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            requester TEXT,
            target TEXT,
            status TEXT,       -- pending / granted / denied
            created_at TEXT,
            responded_at TEXT
        )
    ''')
    conn.commit()
    conn.close()

init_db()

def now_iso():
    return datetime.utcnow().isoformat() + 'Z'

# --- Location endpoints ---
@app.route('/share-location', methods=['POST'])
def share_location():
    data = request.get_json() or {}
    mobile = data.get('mobile') or data.get('mob') or data.get('id')
    lat = data.get('lat')
    lng = data.get('lng')
    name = data.get('name') or data.get('busname') or ''
    busno = data.get('busno') or ''
    if not mobile or lat is None or lng is None:
        return jsonify({'error': 'Missing mobile, lat or lng'}), 400
    try:
        lat = float(lat); lng = float(lng)
    except (ValueError, TypeError):
        return jsonify({'error': 'Invalid lat/lng'}), 400
    conn = get_db(); c = conn.cursor()
    c.execute('''
        INSERT OR REPLACE INTO bus_entries (mobile, name, lat, lng, busno, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
    ''', (mobile, name, lat, lng, busno, now_iso()))
    conn.commit(); conn.close()
    return jsonify({'status': 'ok', 'mobile': mobile, 'lat': lat, 'lng': lng, 'time': now_iso()})

@app.route('/get-location', methods=['POST'])
def get_location():
    data = request.get_json() or {}
    mobile = data.get('mobile')
    if not mobile:
        return jsonify({'error': 'Missing mobile'}), 400
    conn = get_db(); c = conn.cursor()
    c.execute('SELECT mobile, name, lat, lng, busno, updated_at FROM bus_entries WHERE mobile = ?', (mobile,))
    row = c.fetchone(); conn.close()
    if not row:
        return jsonify({'error': 'Location not found'}), 404
    return jsonify(dict(row))

@app.route('/locations', methods=['GET','POST'])
def locations():
    if request.method == 'POST':
        data = request.get_json() or {}
        mobile = data.get('mobile')
    else:
        mobile = request.args.get('mobile')
    conn = get_db(); c = conn.cursor()
    if mobile:
        c.execute('SELECT mobile, name, lat, lng, busno, updated_at FROM bus_entries WHERE mobile = ?', (mobile,))
    else:
        c.execute('SELECT mobile, name, lat, lng, busno, updated_at FROM bus_entries')
    rows = c.fetchall(); conn.close()
    return jsonify({'locations': [dict(r) for r in rows]})

# --- Access request workflow ---
@app.route('/request-access', methods=['POST'])
def request_access():
    data = request.get_json() or {}
    requester = data.get('requester'); target = data.get('target')
    if not requester or not target:
        return jsonify({'error': 'Missing requester or target'}), 400
    conn = get_db(); c = conn.cursor()
    c.execute('INSERT INTO access_requests (requester, target, status, created_at) VALUES (?, ?, "pending", ?)',
              (requester, target, now_iso()))
    req_id = c.lastrowid
    conn.commit(); conn.close()
    # Note: production should notify the target (push/SMS). Here frontend polls /access-status or /requests-for-target.
    return jsonify({'status': 'created', 'request_id': req_id})

@app.route('/access-status', methods=['POST'])
def access_status():
    data = request.get_json() or {}
    requester = data.get('requester'); target = data.get('target')
    if not requester or not target:
        return jsonify({'error': 'Missing requester or target'}), 400
    conn = get_db(); c = conn.cursor()
    c.execute('SELECT id, status, created_at, responded_at FROM access_requests WHERE requester = ? AND target = ? ORDER BY id DESC LIMIT 1',
              (requester, target))
    row = c.fetchone(); conn.close()
    if not row:
        return jsonify({'granted': False, 'status': 'none'})
    return jsonify({'granted': row['status'] == 'granted', 'status': row['status'], 'request_id': row['id']})

@app.route('/respond-access', methods=['POST'])
def respond_access():
    data = request.get_json() or {}
    target = data.get('target'); requester = data.get('requester'); action = (data.get('action') or '').lower()
    if not target or not requester or action not in ('grant','deny'):
        return jsonify({'error': 'Missing/invalid data'}), 400
    new_status = 'granted' if action == 'grant' else 'denied'
    conn = get_db(); c = conn.cursor()
    c.execute('UPDATE access_requests SET status = ?, responded_at = ? WHERE requester = ? AND target = ? AND status = "pending"',
              (new_status, now_iso(), requester, target))
    conn.commit(); updated = c.rowcount; conn.close()
    return jsonify({'status': new_status, 'updated': updated})

@app.route('/requests-for-target', methods=['GET'])
def requests_for_target():
    target = request.args.get('target')
    if not target:
        return jsonify({'error': 'Missing target'}), 400
    conn = get_db(); c = conn.cursor()
    c.execute('SELECT id, requester, status, created_at, responded_at FROM access_requests WHERE target = ? ORDER BY id DESC', (target,))
    rows = c.fetchall(); conn.close()
    return jsonify({'requests': [dict(r) for r in rows]})

@app.route('/stop-tracking', methods=['POST'])
def stop_tracking():
    data = request.get_json() or {}
    mobile = data.get('mobile')
    if not mobile:
        return jsonify({'error': 'Missing mobile'}), 400
    conn = get_db(); c = conn.cursor()
    c.execute('DELETE FROM bus_entries WHERE mobile = ?', (mobile,))
    conn.commit(); conn.close()
    return jsonify({'status': 'stopped'})

@app.route('/clear-db', methods=['DELETE'])
def clear_db():
    """Clear all records from the database tables"""
    try:
        conn = get_db()
        c = conn.cursor()
        c.execute('DELETE FROM bus_entries')
        c.execute('DELETE FROM access_requests')
        conn.commit()
        conn.close()
        return jsonify({'status': 'ok', 'message': 'Database cleared'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# --- Simple viewer page to open in browser ---
@app.route('/view-locations', methods=['GET'])
def view_locations_page():
    html = """<!doctype html><html><head><meta charset="utf-8"><title>Live Locations</title>
    <meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
    <style>html,body,#map{height:100%;margin:0;padding:0} .info{position:absolute;left:8px;top:8px;z-index:600;background:#fff;padding:6px;border-radius:4px;}</style></head>
    <body><div class="info">Live locations (updates every 2s)</div><div id="map"></div>
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
    <script>(function(){const origin=window.location.origin||'';const map=L.map('map').setView([20.5937,78.9629],6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);let markers={};
    async function fetchLocs(){try{const r=await fetch(origin+'/locations');if(!r.ok)throw new Error('HTTP '+r.status);
    const j=await r.json();if(!j||!Array.isArray(j.locations))return;
    const keys=new Set();j.locations.forEach(loc=>{if(loc.lat==null||loc.lng==null)return;const key=loc.mobile||loc.busno||loc.name;keys.add(key);
    if(markers[key]) markers[key].setLatLng([loc.lat,loc.lng]); else markers[key]=L.marker([loc.lat,loc.lng]).addTo(map).bindPopup('<b>'+ (loc.name||'') +'</b><br/>'+(loc.mobile||''));
    });
    Object.keys(markers).forEach(k=>{ if(!keys.has(k)){ map.removeLayer(markers[k]); delete markers[k]; }});
    const coords=Object.values(markers).map(m=>m.getLatLng()); if(coords.length && !map._fit){ map.fitBounds(coords,{padding:[40,40]}); map._fit=true; }
    }catch(e){console.warn('fetchLocs',e);} }
    fetchLocs();setInterval(fetchLocs,2000);})();</script></body></html>"""
    return html

# --- view db for debugging ---
@app.route('/view-db', methods=['GET'])
def view_db():
    conn = get_db(); c = conn.cursor()
    c.execute('SELECT * FROM bus_entries'); rows = c.fetchall(); conn.close()
    return jsonify([dict(r) for r in rows])

# --- Debug / diagnostic endpoints ---
@app.route('/ping', methods=['GET'])
def ping():
    return jsonify({'status': 'ok', 'service': 'Live Tracking Server'})

@app.route('/status', methods=['GET'])
def status():
    """
    Return simple diagnostic info (DB present, server time, and detected local IPs).
    Useful to test reachability from mobile.
    """
    db_exists = os.path.exists(DB_PATH)
    # try to collect local IPs (best-effort)
    ips = []
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(('8.8.8.8', 80))
            ips.append(s.getsockname()[0])
        finally:
            s.close()
        hn = socket.gethostname()
        for info in socket.getaddrinfo(hn, None):
            ip = info[4][0]
            if ip not in ips and not ip.startswith('127.') and ':' not in ip:
                ips.append(ip)
    except Exception:
        pass
    return jsonify({
        'service': 'Live Tracking Server',
        'time': now_iso(),
        'db_exists': db_exists,
        'detected_local_ips': ips,
        'public_url': PUBLIC_URL  # added so clients can prefer public tunnel if present
    })

@app.route('/whoami', methods=['GET'])
def whoami():
    # returns the remote address seen by the server (useful to confirm requests arrive)
    return jsonify({'remote_addr': request.remote_addr})

# Optional: ngrok support for public tunneling (no firewall changes required)
try:
    from pyngrok import ngrok, conf as ngrok_conf
except Exception:
    ngrok = None
    ngrok_conf = None

# --- static serve fallback ---
@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve_file(path):
    if path == '':
        index = os.path.join(BASE_DIR, 'index.html')
        if os.path.exists(index):
            return send_from_directory(BASE_DIR, 'index.html')
        return jsonify({'status': 'Live Tracking Server', 'endpoints': ['/share-location','/get-location','/locations','/request-access']})
    if os.path.exists(os.path.join(BASE_DIR, path)):
        return send_from_directory(BASE_DIR, path)
    return jsonify({'error': 'Not Found'}), 404

if __name__ == '__main__':
    import socket, subprocess, time, json, urllib.request, shutil, platform

    # replace the previous try_open_firewall with this improved version
    def try_open_firewall(port):
        """Best-effort: try to open the given TCP port or allow the current Python executable.
        Requires elevated privileges. Prints exact commands to run if it cannot.
        """
        import sys
        print('Attempting to open firewall port (best-effort) ...')
        system = platform.system().lower()
        # Windows: prefer program rule (allows python.exe), fallback to port rule
        if system == 'windows':
            py = sys.executable
            # PowerShell command using New-NetFirewallRule (preferred)
            ps_cmd = f'New-NetFirewallRule -DisplayName "LiveTracking (python)" -Direction Inbound -Program "{py}" -Action Allow -Profile Any'
            # netsh equivalent (program rule)
            netsh_cmd = f'netsh advfirewall firewall add rule name="LiveTracking (python)" dir=in action=allow program="{py}" enable=yes'
            try:
                # try PowerShell first (requires admin)
                subprocess.run(['powershell','-Command', ps_cmd], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                print('Windows firewall rule (program) added via PowerShell.')
                return True
            except Exception as e_ps:
                # try netsh as fallback
                try:
                    subprocess.run(['netsh','advfirewall','firewall','add','rule','name=LiveTracking','dir=in','action=allow','program='+py,'enable=yes'], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                    print('Windows firewall rule (program) added via netsh.')
                    return True
                except Exception as e_ns:
                    print('Could not add Windows firewall rule automatically (needs admin). Run one of these in an Admin PowerShell:')
                    print('  PowerShell:')
                    print('    ' + ps_cmd)
                    print('  OR (legacy netsh):')
                    print('    ' + netsh_cmd)
                    print('Error details (PowerShell):', str(e_ps))
                    print('Error details (netsh):', str(e_ns))
                    return False
        # linux variants
        if shutil.which('ufw'):
            cmd = ['sudo', 'ufw', 'allow', f'{port}/tcp']
            try:
                p = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                print('ufw rule added.')
                return True
            except Exception as e:
                print('Could not add ufw rule. Run as root or execute:')
                print('  ' + ' '.join(cmd))
                print('Error:', str(e))
                return False
        if shutil.which('firewall-cmd'):
            cmd1 = ['sudo', 'firewall-cmd', '--permanent', f'--add-port={port}/tcp']
            cmd2 = ['sudo', 'firewall-cmd', '--reload']
            try:
                subprocess.run(cmd1, check=True)
                subprocess.run(cmd2, check=True)
                print('firewalld rule added.')
                return True
            except Exception as e:
                print('Could not add firewalld rule. Run as root or execute:')
                print('  ' + ' '.join(cmd1))
                print('  ' + ' '.join(cmd2))
                print('Error:', str(e))
                return False
        # macOS guidance
        if system == 'darwin':
            print('macOS detected. Please allow "python" (or your interpreter) in System Preferences → Security & Privacy → Firewall → Firewall Options.')
            return False
        print('No known firewall tool detected. Please open TCP port', port, 'manually in your OS firewall.')
        return False

    def get_local_ips():
        ips = set()
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(('8.8.8.8', 80))
            ips.add(s.getsockname()[0]); s.close()
        except Exception:
            pass
        try:
            hn = socket.gethostname()
            for info in socket.getaddrinfo(hn, None):
                ips.add(info[4][0])
        except Exception:
            pass
        return [ip for ip in ips if not ip.startswith('127.') and ':' not in ip]

    local_ips = get_local_ips()
    PORT = int(os.environ.get('PORT', 3000))
    print('Starting Live Tracking Server')
    print(f'  Listening on 0.0.0.0:{PORT}')
    if local_ips:
        for ip in local_ips:
            print(f'  -> reachable on http://{ip}:{PORT}/')
    else:
        print('  (Could not detect local LAN IP; use the machine IP or http://localhost:{PORT})')

    # Attempt to open firewall port (best-effort). This may require elevated privileges.
    try_open_firewall(PORT)

    # --- enhanced ngrok logic: try pyngrok (with token), then fall back to starting ngrok binary if available ---
    public_url = None
    ngrok_proc = None
    if ngrok is not None and ngrok_conf is not None:
        NGROK_TOKEN = os.environ.get('NGROK_AUTH_TOKEN') or os.environ.get('NGROK_TOKEN')
        if NGROK_TOKEN:
            try:
                ngrok_conf.get_default().auth_token = NGROK_TOKEN
                tunnel = ngrok.connect(PORT, bind_tls=True)
                public_url = getattr(tunnel, 'public_url', None) or str(tunnel)
                print(f'  ngrok (pyngrok) tunnel started: {public_url}')
                # publish to module-level PUBLIC_URL so /status can return it
                try:
                    PUBLIC_URL = public_url
                except Exception:
                    globals()['PUBLIC_URL'] = public_url
            except Exception as e:
                print('  pyngrok failed to start tunnel:', str(e))
        else:
            print('  pyngrok installed but NGROK_AUTH_TOKEN not set. To enable, set NGROK_AUTH_TOKEN env var.')
    else:
        print('  pyngrok not available (optional).')

    # fallback: try to start local ngrok binary (if pyngrok didn't provide public_url)
    def query_ngrok_api(retries=8, delay=0.5):
        url = 'http://127.0.0.1:4040/api/tunnels'
        for _ in range(retries):
            try:
                with urllib.request.urlopen(url, timeout=2) as resp:
                    data = json.load(resp)
                    for t in data.get('tunnels', []):
                        # prefer https tunnel
                        if t.get('proto') in ('https','http') and t.get('public_url'):
                            return t.get('public_url')
            except Exception:
                time.sleep(delay)
        return None

    if public_url is None:
        # try starting ngrok binary if present in PATH
        ngrok_bin = shutil.which('ngrok')
        if ngrok_bin:
            try:
                print('  Attempting to start local ngrok binary as fallback...')
                # start "ngrok http PORT" in background
                ngrok_proc = subprocess.Popen([ngrok_bin, 'http', str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                # poll the local ngrok API for the public URL
                public_url = query_ngrok_api(retries=20, delay=0.5)
                if public_url:
                    print(f'  ngrok binary tunnel started: {public_url}')
                    try:
                        PUBLIC_URL = public_url
                    except Exception:
                        globals()['PUBLIC_URL'] = public_url
                else:
                    print('  ngrok binary started but no tunnel detected on http://127.0.0.1:4040 — check ngrok logs or run ngrok manually.')
            except Exception as e:
                print('  Failed to start ngrok binary:', str(e))
        else:
            print('  ngrok binary not found in PATH. Install ngrok or set NGROK_AUTH_TOKEN for pyngrok.')

    if public_url is None:
        print('  No public tunnel created. To expose the server publicly either:')
        print('    - install pyngrok and set NGROK_AUTH_TOKEN (pip install pyngrok; set env NGROK_AUTH_TOKEN), or')
        print('    - install ngrok binary and ensure it is in your PATH, or')
        print('    - open your system firewall and use the printed LAN IP and port.')
    else:
        print(f'  Public URL: {public_url}')
        print('  Note: use this HTTPS URL to access the app from mobile and to get geolocation permission in browsers.')

    # --- HTTPS setup: prefer existing cert/key, else try to generate a self-signed cert using openssl ---
    cert_file = os.path.join(BASE_DIR, 'server.crt')
    key_file = os.path.join(BASE_DIR, 'server.key')
    ssl_context = None
    if os.path.exists(cert_file) and os.path.exists(key_file):
        ssl_context = (cert_file, key_file)
        print(f'  Using existing certificate: {cert_file} / {key_file}')
    else:
        # try to auto-generate a self-signed cert if openssl is available
        openssl_bin = shutil.which('openssl')
        if openssl_bin:
            try:
                print('  Generating self-signed certificate using OpenSSL (valid 365 days)...')
                # create certificate without interactive prompt (CN=localhost)
                subprocess.run([openssl_bin, 'req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '365',
                                '-keyout', key_file, '-out', cert_file, '-subj', '/CN=localhost'],
                               check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                if os.path.exists(cert_file) and os.path.exists(key_file):
                    ssl_context = (cert_file, key_file)
                    print(f'  Created self-signed certificate: {cert_file} / {key_file}')
            except Exception as e:
                print('  Failed to create self-signed certificate with OpenSSL:', str(e))
        else:
            print('  OpenSSL not found in PATH; cannot auto-generate certificate.')
            print('  To enable HTTPS place server.crt and server.key in the project directory or install OpenSSL.')

    # Run Flask app with or without SSL depending on availability
    try:
        if ssl_context:
            print(f'  Starting HTTPS server on https://0.0.0.0:{PORT}/ (may show certificate warnings for self-signed cert)')
            app.run(host='0.0.0.0', port=PORT, debug=False, threaded=True, use_reloader=False, ssl_context=ssl_context)
        else:
            print(f'  Starting HTTP server on http://0.0.0.0:{PORT}/')
            app.run(host='0.0.0.0', port=PORT, debug=False, threaded=True, use_reloader=False)
    finally:
        # cleanup fallback ngrok binary process if we started one
        try:
            if ngrok_proc and ngrok_proc.poll() is None:
                ngrok_proc.terminate()
        except Exception:
            pass