'use strict';

// Single cleaned script for the app
(function () {
	// Helpers
	function $(id) { return document.getElementById(id); }
	function exists(el) { return typeof el !== 'undefined' && el !== null; }

	// Geocoding helper (Nominatim)
	// --- Geocode a location name to coordinates using Nominatim ---
function geocodeLocation(query) {
  return fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`)
    .then(res => res.json())
    .then((data) => {
      if (data && data.length > 0) {
        return [parseFloat(data[0].lat), parseFloat(data[0].lon)];
      } else {
        throw new Error('Location not found: ' + query);
      }
    });
}

// Alternate: async/await variant (swap in if preferred)
/*
async function geocodeLocation_async(query) {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`);
  const data = await res.json();
  if (data && data.length > 0) return [parseFloat(data[0].lat), parseFloat(data[0].lon)];
  throw new Error('Location not found: ' + query);
}
*/

	// Expose initializeMap globally
	window.initializeMap = function initializeMap() {
		if (window._mapInitialized) return;
		window._mapInitialized = true;
		window.map = L.map('map', { zoomControl: false }).setView([20.5937, 78.9629], 6);

		const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
			maxZoom: 19,
			attribution: '© OpenStreetMap contributors'
		}).addTo(window.map);

		// keep reference to the normal tile layer so we can toggle later
		window.normalTileLayer = osm;
		// placeholders for satellite mode
		window.satelliteTileLayer = null;
		window.satelliteLabelsLayer = null;
		window.isSatelliteView = false;

		L.control.zoom({ position: 'bottomright' }).addTo(window.map);

		// --- Permanent stops: create markers once and store them ---
		// (replaces previous single-marker try block)
		(function () {
			const PERMANENT_STOPS = [
				{ name: 'Kottapattu Bus Stop', lat: 10.77534, lng: 78.70338 },
				{ name: 'Trichy International Airport Bus Stop', lat: 10.76007, lng: 78.70656 },
				{ name: 'Subramaniyapuram Bus Stop', lat: 10.78576, lng: 78.69900 },
				{ name: 'Jail Corner Bus Stop', lat: 10.78176, lng: 78.70161 },
				{ name: 'Morise City Bus Stop', lat: 10.74698, lng: 78.71284 },
				{ name: 'Thruverilchypatti Bus Stop', lat: 10.74319, lng: 78.71471 },
				{ name: 'Gundur Bus Stop', lat: 10.73466, lng: 78.71697 },
				{ name: 'M.I.E.T Bus Stop', lat: 10.72921, lng: 78.71883 },
				{ name: 'Mathurroundanam Bus Stop', lat: 10.71663, lng: 78.72332 },
				{ name: 'Palaya Police Station Bus Stop', lat: 10.71184, lng: 78.72506 },
				{ name: 'Aavur Road Bus Stop', lat: 10.70627, lng: 78.72744 },
				{ name: 'Thenampillai Bus Stop', lat: 10.69928, lng: 78.73234 },
				{ name: 'Kainangkarai Bus Stop', lat: 10.68845, lng: 78.73592 },
				{ name: 'Mandaiyursalai Bus Stop', lat: 10.66168, lng: 78.74036 },
				{ name: 'Anna University Bus Stop', lat: 10.65754, lng: 78.74086 },
				{ name: 'Suriya Bus Stop', lat: 10.65223, lng: 78.74200 },
				{ name: 'Seplanthopu Bus Stop', lat: 10.64558, lng: 78.74334 },
				{ name: 'Veerampatti Bus Stop', lat: 10.63925, lng: 78.74531 },
				{ name: 'Nallur Bus Stop', lat: 10.63184, lng: 78.74766 },
				{ name: 'Nallur Toll Bus Stop', lat: 10.62721, lng: 78.74752 },
				{ name: 'Pallikudam Bus Stop', lat: 10.61147, lng: 78.75929 },
				{ name: 'Kalamavur Gate Bus Stop', lat: 10.60022, lng: 78.76188 },
				{ name: 'Mookambigai College Of Engineering', lat: 10.59515, lng: 78.76586 },
				{ name: 'Puthu Theru Bus Stop', lat: 10.75032, lng: 78.71121 },
				{ name: 'Bharathidasan University Bus Stop', lat: 10.67806, lng: 78.73773 }
			];

			let busIcon = null;
			try {
				busIcon = L.icon({ iconUrl: 'bus.jpeg', iconSize: [28,28], iconAnchor: [14,28], popupAnchor: [0,-28] });
			} catch (e) { busIcon = null; }

			window.permanentMarkers = window.permanentMarkers || [];
			PERMANENT_STOPS.forEach(stop => {
				try {
					const opts = busIcon ? { icon: busIcon, title: stop.name } : { title: stop.name };
					const m = L.marker([stop.lat, stop.lng], opts).addTo(window.map).bindPopup(`<b>${stop.name}</b>`);
					window.permanentMarkers.push(m);
				} catch (e) {
					// ignore individual marker failures
				}
			});

			// Center once on the first stop (Kottapattu)
			if (PERMANENT_STOPS.length) {
				window.map.setView([PERMANENT_STOPS[0].lat, PERMANENT_STOPS[0].lng], 14);
			}
		})();



    		
	};

	// Clean, single DOM ready block
	document.addEventListener('DOMContentLoaded', function () {
		// Query commonly used elements safely
		const dashboard = $('dashboard-overlay');
		const mainApp = $('main-app-content');
		const loginBtn = $('login-btn');

		const openSearchBtn = $('open-search-bar-btn');
		const searchBar = $('search-bar');
		const searchOverlay = $('search-bar-overlay');

		const tiltBtn = $('tilt-map-btn');
		const routeBtn = $('route-btn');
		const fromInput = $('from-input');
		const toInput = $('to-input');
		const routeInfo = $('route-info');
		const distanceSpan = $('distance');
		const durationSpan = $('duration');

		const info = $('info');

		// Detect secure origin (required for navigator.geolocation)
		// Treat common private LAN IPs (10.*, 192.168.*, 172.16-31.*) and localhost as "allowed"
		function isPrivateIPv4(host) {
			if (!host) return false;
			// host is hostname (no port). Only handle IPv4 dotted forms.
			const parts = host.split('.');
			if (parts.length !== 4) return false;
			const a = Number(parts[0]), b = Number(parts[1]);
			if (isNaN(a) || isNaN(b)) return false;
			if (a === 10) return true;
			if (a === 192 && b === 168) return true;
			if (a === 127) return true; // loopback
			if (a === 172 && b >= 16 && b <= 31) return true;
			return false;
		}
		function isLocalhostLike(host) {
			return host === 'localhost' || host === '::1' || host === '' || isPrivateIPv4(host);
		}
		window.allowGeolocation = (location.protocol === 'https:' || isLocalhostLike(location.hostname));
		if (!window.allowGeolocation) {
			// show a friendly message and disable geolocation UI
			if (info) info.innerHTML = 'Geolocation requires HTTPS or localhost. If you are testing over LAN (e.g. http://10.x.x.x) enable HTTPS (or use a tunnel like ngrok) — some browsers block geolocation on insecure origins.';
			['fix-location-btn','bus-entry-use-location-btn','bus-entry-track-btn'].forEach(id => {
				const b = $(id);
				if (b) { b.disabled = true; b.title = 'Requires HTTPS or localhost'; }
			});
		} else {
			// ensure buttons are enabled when allowed (covers private IP case)
			['fix-location-btn','bus-entry-use-location-btn','bus-entry-track-btn'].forEach(id => {
				const b = $(id);
				if (b) { b.disabled = false; /* keep default title */ }
			});
		}

		// Simple login handling
		if (dashboard && mainApp && loginBtn) {
			mainApp.style.display = 'none';
			dashboard.style.display = 'flex';
			loginBtn.addEventListener('click', function () {
				dashboard.style.display = 'none';
				mainApp.style.display = '';
				if (typeof window.initializeMap === 'function') setTimeout(window.initializeMap, 100);
			});
		}

		// Sidebar open/close
		function closeSidebar() {
			if (searchBar && searchOverlay) { searchBar.style.transform = 'translateX(-100%)'; searchOverlay.style.display = 'none'; }
		}
		if (openSearchBtn && searchBar && searchOverlay) {
			openSearchBtn.addEventListener('click', function () { searchBar.style.transform = 'translateX(0)'; searchOverlay.style.display = 'block'; });
			searchOverlay.addEventListener('click', closeSidebar);
			['route-btn','search-btn','server-data-btn','satellite-view-btn','tilt-map-btn'].forEach(id => {
				const b = $(id); if (b) b.addEventListener('click', closeSidebar);
			});
		}

		// Tilt map
		if (tiltBtn && $('map')) {
			tiltBtn.addEventListener('click', function () {
				const mapDiv = $('map');
				if (!mapDiv) return;
				if (!mapDiv.classList.contains('tilted')) {
					mapDiv.style.transform = 'perspective(800px) rotateX(30deg)';
					mapDiv.classList.add('tilted');
					tiltBtn.textContent = 'Untilt';
				} else {
					mapDiv.style.transform = '';
					mapDiv.classList.remove('tilted');
					tiltBtn.textContent = 'Tilt';
				}
			});
		}

		// Route finding (OSRM) - safe checks
		if (routeBtn && fromInput && toInput && info) {
			routeBtn.addEventListener('click', function () {
				const f = fromInput.value.trim(), t = toInput.value.trim();
				if (!f || !t) { info.textContent = 'Please enter both FROM and TO locations.'; return; }
				info.textContent = 'Finding route...';
				function parseCoords(s) {
					const m = s.match(/^\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\s*$/);
					return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
				}
				const p1 = parseCoords(f) ? Promise.resolve(parseCoords(f)) : geocodeLocation(f);
				const p2 = parseCoords(t) ? Promise.resolve(parseCoords(t)) : geocodeLocation(t);
				Promise.all([p1, p2]).then(([fromCoords, toCoords]) => {
					if (!window.map) { info.textContent = 'Map not initialized.'; return; }
					// Clear previous route
					if (window.__routeLine) { try { window.map.removeLayer(window.__routeLine); } catch(e){} window.__routeLine = null; }
					const url = `https://router.project-osrm.org/route/v1/driving/${fromCoords[1]},${fromCoords[0]};${toCoords[1]},${toCoords[0]}?overview=full&geometries=geojson`;
					fetch(url).then(r => r.json()).then(data => {
						if (data.routes && data.routes.length) {
							const route = data.routes[0];
							const coords = route.geometry.coordinates.map(c => [c[1], c[0]]);
							window.__routeLine = L.polyline(coords, { color: 'blue', weight: 5 }).addTo(window.map);
							window.map.fitBounds(window.__routeLine.getBounds(), { padding: [40,40] });
							if (distanceSpan) distanceSpan.textContent = `Distance: ${(route.distance/1000).toFixed(2)} km`;
							if (durationSpan) durationSpan.textContent = `Time: ${Math.round(route.duration/60)} min`;
							if (routeInfo) routeInfo.style.display = 'flex';
							info.textContent = 'Route found!';
						} else { info.textContent = 'No route found.' ; if (routeInfo) routeInfo.style.display = 'none'; }
					}).catch(() => { info.textContent = 'Error fetching route.'; if (routeInfo) routeInfo.style.display = 'none'; });
				}).catch(err => { info.textContent = err.message || 'Geocoding error'; if (routeInfo) routeInfo.style.display = 'none'; });
			});
		}

		// Search (Nominatim)
		const searchBtn = $('search-btn'), locationInput = $('location-input');
		if (searchBtn && locationInput && info) {
			searchBtn.addEventListener('click', function () {
				const q = locationInput.value.trim(); if (!q) { info.textContent = 'Please enter a location to search.'; return; }
				info.textContent = `Searching for "${q}"...`;
				geocodeLocation(q).then(([lat, lon]) => {
					if (!window.map) { info.textContent = 'Map not initialized.'; return; }
					if (window._searchMarker) try{ window.map.removeLayer(window._searchMarker);}catch(e){}
					window._searchMarker = L.marker([lat, lon]).addTo(window.map).bindPopup(`Search: ${q}`).openPopup();
					window.map.setView([lat, lon], 16);
					info.textContent = `Found: ${q} (Lat: ${lat.toFixed(5)}, Lng: ${lon.toFixed(5)})`;
				}).catch(()=> info.textContent = 'Location not found.');
			});
		}

		// Bus Entry dialog: autofill lat/lng and live share from device
		const busEntryBtn = $('bus-entry-btn');
		const busEntryDialog = $('bus-entry-dialog');
		const busEntryName = $('bus-entry-name');
		const busEntryMobile = $('bus-entry-mobile');
		const busEntryLat = $('bus-entry-lat');
		const busEntryLng = $('bus-entry-lng');
		const busEntryBusNo = $('bus-entry-busno');
		const busEntryUseLocationBtn = $('bus-entry-use-location-btn');
		const busEntrySubmitBtn = $('bus-entry-submit-btn');
		const busEntryCancelBtn = $('bus-entry-cancel-btn');
		const busEntryStatus = $('bus-entry-status');
		let busShareInterval = null, busMarker = null, currentBusMobile = null;

		function setBusStatus(msg, show=true){ if (busEntryStatus) { busEntryStatus.textContent = msg||''; busEntryStatus.style.display = show ? 'block' : 'none'; } }

		// --- Start a single geolocation watch and cache latest coords ---
		// This asks permission once and then keeps window.lastPosition updated.
		window.lastPosition = null;
		window.geoWatchId = null;
		window.geoWatchStarted = false;

		function startPositionWatch() {
			// do not start watcher on insecure origins (browser will block it)
			if (!window.allowGeolocation) return;
			if (!navigator.geolocation) return;
			try {
				// create watcher if not created
				if (window.geoWatchId == null) {
					window.geoWatchId = navigator.geolocation.watchPosition(function (pos) {
						window.lastPosition = pos;
						// optionally update a global marker if user already used Fix My Location
						if (window.marker && window.map) {
							try { window.marker.setLatLng([pos.coords.latitude, pos.coords.longitude]); } catch (e) {}
						}
						// store permission granted flag so future loads know watcher was allowed
						localStorage.setItem('geoPermissionGranted', '1');
						window.geoWatchStarted = true;
					}, function (err) {
						// ignore; UI will handle when attempting to use location
						console.warn('watchPosition error', err);
					}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
				}
			} catch (e) { console.warn('Could not start watchPosition', e); }
		}

		// Helper: start watcher only when needed (or when permission previously granted)
		function ensurePositionWatchStarted() {
			if (window.geoWatchStarted) return;
			// If we previously recorded permission, start silently on load
			if (localStorage.getItem('geoPermissionGranted') === '1' || window.geoWatchId == null) {
				startPositionWatch();
			}
		}
		// If user already granted earlier, start watcher now (no new prompt).
		if (localStorage.getItem('geoPermissionGranted') === '1') {
			ensurePositionWatchStarted();
		}

		// Bus Entry dialog handling
		function fillCurrentLocationIntoDialog(showStatus=true) {
			// Prefer cached lastPosition from the single watcher (avoids re-prompting)
			if (window.lastPosition) {
				const lat = window.lastPosition.coords.latitude.toFixed(6), lng = window.lastPosition.coords.longitude.toFixed(6);
				if (busEntryLat) busEntryLat.value = lat;
				if (busEntryLng) busEntryLng.value = lng;
				if (showStatus) { setBusStatus('Location filled (cached)', true); setTimeout(()=> setBusStatus('', false), 1200); }
				return;
			}
			// Fallback to one-time getCurrentPosition (this may prompt only if not previously allowed)
			if (!navigator.geolocation) { if (showStatus) setBusStatus('Geolocation not supported', true); return; }
			if (showStatus) setBusStatus('Fetching device location...', true);
			navigator.geolocation.getCurrentPosition(function (pos) {
				const lat = pos.coords.latitude.toFixed(6), lng = pos.coords.longitude.toFixed(6);
				if (busEntryLat) busEntryLat.value = lat;
				if (busEntryLng) busEntryLng.value = lng;
				if (showStatus) setBusStatus('Location filled', true);
				setTimeout(()=> setBusStatus('', false), 1200);
				// ensure we have a watcher ongoing for subsequent updates (starts watcher after user granted)
				ensurePositionWatchStarted();
			}, function (err) { if (showStatus) setBusStatus('Error getting location: '+(err && err.message?err.message:'unknown'), true); }, { enableHighAccuracy:true, timeout:15000 });
		}

		if (busEntryBtn && busEntryDialog) {
			busEntryBtn.addEventListener('click', function () {
				// reset fields
				if (busEntryName) busEntryName.value = '';
				if (busEntryMobile) busEntryMobile.value = '';
				if (busEntryLat) busEntryLat.value = '';
				if (busEntryLng) busEntryLng.value = '';
				if (busEntryBusNo) busEntryBusNo.value = '';
				setBusStatus('', false);
				busEntryDialog.style.display = 'flex';
				fillCurrentLocationIntoDialog(true);
			});
		}
		if (busEntryUseLocationBtn) busEntryUseLocationBtn.addEventListener('click', ()=> fillCurrentLocationIntoDialog(true));

		function startBusSharing(name, mobile, busno='') {
			// Use cached lastPosition (from watcher) to avoid repeated permission prompts.
			if (!navigator.geolocation) { setBusStatus('Geolocation not supported', true); return; }
			currentBusMobile = mobile;
			// initial share using cached position if available
			const usePos = window.lastPosition;
			if (usePos) {
				const lat = usePos.coords.latitude, lng = usePos.coords.longitude;
				fetch('/share-location', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ name, mobile, lat, lng, busno }) }).catch(()=>{});
				if (window.map) {
					if (busMarker) { busMarker.setLatLng([lat, lng]); } else { busMarker = L.marker([lat,lng]).addTo(window.map).bindPopup(`<b>${name}</b><br>${mobile}`); }
					window.map.setView([lat, lng], 16);
				}
				setBusStatus('Sharing started', true);
			} else {
				// no cached position yet — request once, watcher will be started by fillCurrentLocationIntoDialog or startPositionWatch
				navigator.geolocation.getCurrentPosition(function (pos) {
					const lat = pos.coords.latitude, lng = pos.coords.longitude;
					fetch('/share-location', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ name, mobile, lat, lng, busno }) }).catch(()=>{});
					if (window.map) {
						if (busMarker) { busMarker.setLatLng([lat, lng]); } else { busMarker = L.marker([lat,lng]).addTo(window.map).bindPopup(`<b>${name}</b><br>${mobile}`); }
						window.map.setView([lat, lng], 16);
					}
					setBusStatus('Sharing started', true);
					ensurePositionWatchStarted();
				}, function (err) { setBusStatus('Error getting location: '+(err && err.message?err.message:'unknown'), true); }, { enableHighAccuracy:true, timeout:15000 });
			}

			// periodic share every 2s: send lastPosition if available; otherwise skip until available
			if (busShareInterval) clearInterval(busShareInterval);
			busShareInterval = setInterval(function () {
				const p = window.lastPosition;
				if (p) {
					const la = p.coords.latitude, ln = p.coords.longitude;
					fetch('/share-location', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ name, mobile, lat:la, lng:ln, busno }) }).catch(()=>{});
					if (busMarker && window.map) busMarker.setLatLng([la,ln]); else if (window.map) busMarker = L.marker([la,ln]).addTo(window.map).bindPopup(`<b>${name}</b><br>${mobile}`);
				}
				// else: no position yet — wait for watcher to populate it
			}, 2000);
			if (busEntryDialog) busEntryDialog.style.display = 'none';
		}
		function stopBusSharing() {
			if (busShareInterval) { clearInterval(busShareInterval); busShareInterval = null; }
			if (currentBusMobile) {
				fetch('/stop-tracking', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ mobile: currentBusMobile }) }).catch(()=>{});
			}
			currentBusMobile = null;
			if (busMarker && window.map) { try{ window.map.removeLayer(busMarker); }catch(e){} busMarker = null; }
			setBusStatus('', false);
		}
		if (busEntrySubmitBtn) {
			busEntrySubmitBtn.addEventListener('click', function () {
				const name = (busEntryName && busEntryName.value.trim()) || '';
				const mobile = (busEntryMobile && busEntryMobile.value.trim()) || '';
				const busno = (busEntryBusNo && busEntryBusNo.value.trim()) || '';
				if (!name || !mobile) { setBusStatus('Please enter name and mobile', true); return; }
				// persist device identity so this device can receive access requests
				try {
					localStorage.setItem('deviceName', name);
					localStorage.setItem('deviceMobile', mobile);
					localStorage.setItem('deviceBusno', busno || '');
				} catch (e) { /* ignore storage errors */ }
				startBusSharing(name, mobile, busno);
			});
		}
		if (busEntryCancelBtn) busEntryCancelBtn.addEventListener('click', function () { if (busEntryDialog) busEntryDialog.style.display='none'; stopBusSharing(); });

		// (inside DOMContentLoaded, after bus-entry dialog bindings)
		const busEntryTrackBtn = $('bus-entry-track-btn');
		let trackedRequestedMobileMarker = null;
		let trackedRequestedInterval = null;
		let accessPollInterval = null;

		// get a local requester id (reuse busEntry mobile token if present or generate)
		function getRequesterId() {
			let id = localStorage.getItem('requesterId') || localStorage.getItem('busEntryMobile') || null;
			if (!id) {
				id = 'req_' + Math.random().toString(36).substr(2,9);
				localStorage.setItem('requesterId', id);
			}
			return id;
		}

		// Helper: open WhatsApp chat to a given number with a prefilled message.
		const WHATSAPP_SENDER = 'RK Live Tracking System'; // shown in the message text (cannot force sender client-side)
		// Optional: if you have a publicly configured domain, set it here; keep empty to avoid forcing unreachable host.
		const DOMAIN_NAME = ''; // e.g. 'RKLiveTrackingSystem.com' or '' to let server suggest best link
		function openWhatsAppChat(targetNumber, text) {
			if (!targetNumber) return;
			// normalize digits, simple handling for 10-digit Indian numbers -> add country code 91
			let digits = (targetNumber+'').replace(/\D/g,'');
			if (digits.length === 10) digits = '91' + digits;
			const url = 'https://wa.me/' + encodeURIComponent(digits) + '?text=' + encodeURIComponent(text || '');
			window.open(url, '_blank');
		}

		function sendAccessRequest(targetMobile) {
			const requester = getRequesterId();
			if (!targetMobile) return Promise.reject(new Error('No target mobile'));
			const url = (window.location.origin || '') + '/request-access';
			return fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ requester, target: targetMobile })
			}).then(async (resp) => {
				const text = await resp.text().catch(()=>null);
				let json = null;
				try { json = text ? JSON.parse(text) : null; } catch(e) { json = null; }
				if (!resp.ok) {
					const errMsg = (json && (json.error || json.message)) || (text || resp.statusText) || 'Server error';
					console.error('request-access failed', resp.status, errMsg, json);
					throw new Error(errMsg);
				}
				return json || { ok: true };
			}).catch(err => {
				console.error('sendAccessRequest error', err);
				throw err;
			});
		}

		function pollAccessStatus(targetMobile, onGranted, onDenied, timeoutMs = 60000) {
			// clear previous poll if any
			if (accessPollInterval) { clearInterval(accessPollInterval); accessPollInterval = null; }
			const requester = getRequesterId();
			const started = Date.now();
			accessPollInterval = setInterval(() => {
				// stop after timeout
				if (Date.now() - started > timeoutMs) {
					clearInterval(accessPollInterval);
					accessPollInterval = null;
					if (onDenied) onDenied('Request timed out');
					return;
				}
				const url = (window.location.origin || '') + '/access-status';
				fetch(url, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ requester, target: targetMobile })
				}).then(r => r.json()).then(data => {
					// expected response: { granted: true } or { granted: false, reason: '...' }
					if (data && data.granted) {
						clearInterval(accessPollInterval);
						accessPollInterval = null;
						if (onGranted) onGranted();
					}
				}).catch(() => {
					// ignore transient errors, continue polling
				});
			}, 2000);
		}

		function startTrackingRequestedMobile(mobile) {
			// stop any existing
			if (trackedRequestedInterval) { clearInterval(trackedRequestedInterval); trackedRequestedInterval = null; }
			if (trackedRequestedMobileMarker && window.map) {
				try { window.map.removeLayer(trackedRequestedMobileMarker); } catch (e) {}
				trackedRequestedMobileMarker = null;
			}
			// poll /get-location every 2s
			trackedRequestedInterval = setInterval(() => {
				const url = (window.location.origin || '') + '/get-location';
				fetch(url, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ mobile })
				}).then(r => r.json()).then(data => {
					// expected { lat: number, lng: number, name?: string }
					if (data && typeof data.lat === 'number' && typeof data.lng === 'number' && window.map) {
						if (trackedRequestedMobileMarker) {
							try { trackedRequestedMobileMarker.setLatLng([data.lat, data.lng]); } catch (e) {}
						} else {
							try {
								trackedRequestedMobileMarker = L.marker([data.lat, data.lng], { title: data.name || ('Mobile: ' + mobile) }).addTo(window.map).bindPopup(`<b>${data.name||'Tracked'}</b><br>${mobile}`);
								trackedRequestedMobileMarker.openPopup();
							} catch (e) {}
						}
						try { window.map.setView([data.lat, data.lng], 16); } catch(e){}
					}
				}).catch(()=>{ /* ignore fetch errors; will retry */ });
			}, 2000);
		}

		if (busEntryTrackBtn) {
			busEntryTrackBtn.addEventListener('click', function () {
				const target = (busEntryMobile && busEntryMobile.value.trim()) || '';
				if (!target) {
					if (busEntryStatus) { busEntryStatus.style.display = 'block'; busEntryStatus.textContent = 'Enter a mobile number to track.'; }
					return;
				}
				if (busEntryStatus) { busEntryStatus.style.display = 'block'; busEntryStatus.textContent = 'Sending access request to ' + target + '...'; }

				// send the server access request as before
				sendAccessRequest(target).then(async (resp) => {
					// resp expected to include { request_id }
					const reqId = (resp && (resp.request_id || resp.requestId || resp.requestId)) || null;
					if (busEntryStatus) busEntryStatus.textContent = 'Request sent. Waiting for user to grant access...';
					// start polling status
					pollAccessStatus(target, function onGranted() {
						if (busEntryStatus) { busEntryStatus.textContent = 'Access granted — showing live location.'; }
						startTrackingRequestedMobile(target);
					}, function onDenied(reason) {
						if (busEntryStatus) { busEntryStatus.textContent = 'Access not granted: ' + (reason||'no response'); }
					}, 120000); // 2 minute timeout

					// Build a reachable link for the target mobile:
					// Decide candidate bases by asking server /status (may include public_url and detected_local_ips)
					let bases = [];
					try {
						const st = await fetch((window.location.origin || '') + '/status');
						if (st && st.ok) {
							const j = await st.json().catch(()=>null);
							// prefer public tunnel if server started one
							if (j && j.public_url) bases.push(j.public_url);
							// then detected LAN ips
							if (j && Array.isArray(j.detected_local_ips) && j.detected_local_ips.length) {
								const port = location.port || '3000';
								j.detected_local_ips.forEach(ip => bases.push(`http://${ip}:${port}`));
							}
						}
					} catch (e) { /* ignore */ }
					// optionally include configured domain as a candidate (only if set)
					if (DOMAIN_NAME) bases.push(`https://${DOMAIN_NAME}`);
					// finally include current origin as last resort
					bases.push(window.location.origin || (location.protocol + '//' + location.host));

					// pick the first candidate as primary and include others as fallbacks in the message
					const requester = getRequesterId();
					const linkPrimary = reqId ? `${bases[0]}/?request_id=${encodeURIComponent(reqId)}&requester=${encodeURIComponent(requester)}` : bases[0];
					let message = `Hello, you have a live tracking request from ${WHATSAPP_SENDER}. Please open the app to grant access. Requester ID: ${requester}\n\nOpen app (primary): ${linkPrimary}`;
					// include helpful fallbacks so recipient has options if primary is unreachable
					const fallbacks = bases.slice(1).map(b => reqId ? `${b}/?request_id=${encodeURIComponent(reqId)}&requester=${encodeURIComponent(requester)}` : b);
					if (fallbacks.length) {
						message += `\n\nFallback links:\n` + fallbacks.join('\n');
					}
					message += `\n\nNote: If links don't open, the server may be running on a local machine (use same Wi‑Fi) or behind NAT/firewall. For reliable mobile access set up a public HTTPS URL (ngrok or proper DNS + TLS).`;
					try { openWhatsAppChat(target, message); } catch (e) { console.warn('Could not open WhatsApp chat', e); }
				}).catch(err => {
					if (busEntryStatus) { busEntryStatus.textContent = 'Failed to send request: ' + (err && err.message ? err.message : 'network error'); }
				});
			});
		}

		// If the page was opened via a request link (e.g. from WhatsApp), auto-prompt the user to accept/deny.
		(function handleRequestLinkOnLoad() {
			try {
				const params = new URLSearchParams(window.location.search);
				const request_id = params.get('request_id') || params.get('req') || null;
				const requester = params.get('requester') || params.get('from') || null;
				if (!request_id || !requester) return;
				// avoid double-prompts if we've already handled this id
				if (handledRequestIds && handledRequestIds.has && handledRequestIds.has(request_id)) return;
				// prompt the user
				const msg = `User ${requester} requests to track your location. Allow?`;
				const allow = window.confirm(msg);
				const deviceMobile = localStorage.getItem('deviceMobile') || (busEntryMobile && busEntryMobile.value && busEntryMobile.value.trim()) || '';
				// respond to server using existing endpoint
				fetch((window.location.origin || '') + '/respond-access', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ requester: requester, target: deviceMobile || '', action: allow ? 'grant' : 'deny' })
				}).catch(()=>{});
				// if allowed, ensure identity and start sharing
				if (allow) {
					let name = localStorage.getItem('deviceName') || (busEntryName && busEntryName.value && busEntryName.value.trim());
					let mobile = localStorage.getItem('deviceMobile') || deviceMobile;
					let busno = localStorage.getItem('deviceBusno') || (busEntryBusNo && busEntryBusNo.value && busEntryBusNo.value.trim()) || '';
					if (!mobile) mobile = window.prompt('Enter your mobile number to start sharing:') || '';
					if (!name) name = window.prompt('Enter your name:') || '';
					try { if (name) localStorage.setItem('deviceName', name); if (mobile) localStorage.setItem('deviceMobile', mobile); if (busno) localStorage.setItem('deviceBusno', busno); } catch(e){}
					if (name && mobile) {
						setBusStatus('Access granted. Starting live sharing...', true);
						startBusSharing(name, mobile, busno);
						if (handledRequestIds && handledRequestIds.add) handledRequestIds.add(request_id);
					} else {
						setBusStatus('Could not start sharing (missing name/mobile)', true);
					}
				} else {
					if (busEntryStatus) { busEntryStatus.style.display='block'; busEntryStatus.textContent = 'You denied a tracking request.'; }
					if (handledRequestIds && handledRequestIds.add) handledRequestIds.add(request_id);
				}
				// optionally remove query params so user won't be prompted on refresh
				if (window.history && window.history.replaceState) {
					const cleanUrl = window.location.origin + window.location.pathname;
					window.history.replaceState({}, document.title, cleanUrl);
				}
			} catch (e) { /* ignore */ }
		})();

		// View DB panel (compact)
		const viewDbBtn = $('view-db-btn'), viewDbPanel = $('view-db-panel'), viewDbList = $('view-db-list'), viewDbPanelClose = $('view-db-panel-close');
		if (viewDbBtn && viewDbPanel && viewDbList) {
			// Helper to cleanup all DB markers from map
			function cleanupDbMarkers() {
				if (window.viewDbMarkers) {
					Object.values(window.viewDbMarkers).forEach(m => {
						try { window.map.removeLayer(m); } catch(e){}
					});
					window.viewDbMarkers = {};
				}
			}

			// helper to load and render DB rows into viewDbList
			async function loadViewDb() {
				viewDbList.innerHTML = '<div style="padding:8px;color:#666">Loading...</div>';
				try {
					const r = await fetch((window.location.origin || '') + '/view-db');
					const data = await r.json();
					// render
					viewDbList.innerHTML = '';
					(data || []).forEach(row=>{
						const item = document.createElement('div');
						item.style.display='flex'; item.style.justifyContent='space-between'; item.style.alignItems='center'; item.style.padding='8px'; item.style.border='1px solid rgba(0,0,0,0.06)'; item.style.marginBottom='8px';
						const infoDiv = document.createElement('div');
						infoDiv.innerHTML = `<strong>${row.name||row.busno||''}</strong><div style="font-size:12px">${row.mobile||''}</div><div style="font-size:12px;color:#666">${row.lat}, ${row.lng}</div>`;
						const ctrl = document.createElement('div');
						const showBtn = document.createElement('button'); showBtn.textContent='Show'; showBtn.style.marginRight='6px';
						showBtn.addEventListener('click', function(){
							const la=parseFloat(row.lat), ln=parseFloat(row.lng);
							if (isNaN(la)||isNaN(ln)||!window.map) return;
							if (!window.viewDbMarkers) window.viewDbMarkers={};
							const key = row.mobile||row.busno||row.name;
							if (window.viewDbMarkers[key]) try{ window.map.removeLayer(window.viewDbMarkers[key]); }catch(e){}
							const m = L.marker([la,ln]).addTo(window.map).bindPopup(`<b>${row.name||''}</b><br>${row.mobile||''}`).openPopup();
							window.viewDbMarkers[key]=m;
							window.map.setView([la,ln],16);
							// Auto close the DB panel after showing location
							viewDbPanel.style.display = 'none';
						});
						ctrl.appendChild(showBtn);
						item.appendChild(infoDiv);
						item.appendChild(ctrl);
						viewDbList.appendChild(item);
					});
				} catch (err) {
					viewDbList.innerHTML = '<div style="padding:8px;color:#c00">Error loading data.</div>';
					console.error(err);
				}
			}

			viewDbBtn.addEventListener('click', function () {
				// toggle
				if (viewDbPanel.style.display === 'block') {
					viewDbPanel.style.display = 'none';
					cleanupDbMarkers(); // clear all markers on panel close
					return;
				}

				// style and position panel: fixed, top 100px, compact height
				viewDbPanel.style.display = 'block';
				viewDbPanel.style.position = 'fixed';
				viewDbPanel.style.top = '100px';
				viewDbPanel.style.right = '20px';
				viewDbPanel.style.width = '280px'; // reduced width
                viewDbPanel.style.backgroundColor = 'white';
                viewDbPanel.style.boxShadow = '0 6px 18px rgba(0,0,0,0.12)';
                viewDbPanel.style.borderRadius = '6px';
                viewDbPanel.style.overflow = 'visible';
                viewDbPanel.style.zIndex = 9999;

                // make the list scrollable inside the constrained panel
                const FOOTER_H = 72; // height reserved for footer
                // Mobile-friendly scrolling styles
                viewDbList.style.height = `calc(35vh - ${FOOTER_H}px)`; // reduced height
                viewDbList.style.maxHeight = `calc(35vh - ${FOOTER_H}px)`;
                viewDbList.style.overflowY = 'scroll';
                viewDbList.style.WebkitOverflowScrolling = 'touch'; // Enable momentum scrolling on iOS
                viewDbList.style.scrollbarWidth = 'thin';
                viewDbList.style.msOverflowStyle = 'none'; // Hide scrollbar on IE/Edge
                viewDbList.style.scrollSnapType = 'y proximity'; // Smooth snap to items
                viewDbList.style.touchAction = 'pan-y'; // Enable touch scrolling
                viewDbList.style.overscrollBehavior = 'contain'; // Prevent page scroll when at top/bottom
                viewDbList.style.padding = '8px';
                // ensure footer space is reserved so last items are not hidden under footer
                viewDbPanel.style.paddingBottom = FOOTER_H + 'px';

                // ensure single footer (clear) exists: remove old if present
                const existingFooter = viewDbPanel.querySelector('.db-footer');
                if (existingFooter) existingFooter.remove();

                // create footer container
                const footer = document.createElement('div');
                footer.className = 'db-footer';
                footer.style.padding = '8px';
                footer.style.borderTop = '1px solid #eee';
                footer.style.background = 'white';

                const clearBtn = document.createElement('button');
                clearBtn.textContent = 'Clear Database';
                clearBtn.style.padding = '8px 12px';
                clearBtn.style.backgroundColor = '#ff4444';
                clearBtn.style.color = 'white';
                clearBtn.style.border = 'none';
                clearBtn.style.borderRadius = '4px';
                clearBtn.style.width = '100%';
                clearBtn.style.cursor = 'pointer';
                clearBtn.onmouseover = function() { this.style.backgroundColor = '#ff6666'; };
                clearBtn.onmouseout = function() { this.style.backgroundColor = '#ff4444'; };

                clearBtn.addEventListener('click', async function () {
					if (!confirm('Are you sure you want to clear all database records? This cannot be undone.')) return;
					try {
						const resp = await fetch((window.location.origin || '') + '/clear-db', { method: 'DELETE' });
						if (resp.ok) {
							// remove markers and refresh list
							cleanupDbMarkers();
							await loadViewDb();
							// show brief success feedback
							const okMsg = document.createElement('div');
							okMsg.style.padding = '8px';
							okMsg.style.color = 'green';
							okMsg.textContent = 'Database cleared successfully';
							footer.innerHTML = '';
							footer.appendChild(okMsg);
							setTimeout(() => {
								// restore footer with clear button
								footer.innerHTML = '';
								footer.appendChild(clearBtn);
							}, 1500);
						} else {
							alert('Failed to clear database');
						}
					} catch (e) {
						console.error(e);
						alert('Error clearing database');
					}
				});

				footer.appendChild(clearBtn);
				viewDbPanel.appendChild(footer);

				// initial load
				loadViewDb();
			});

			if (viewDbPanelClose) {
				viewDbPanelClose.addEventListener('click', function(){
					viewDbPanel.style.display = 'none';
					cleanupDbMarkers(); // clear all markers when closing via X button
				});
			}
		}

		// Satellite View toggle
		const satelliteViewBtn = $('satellite-view-btn');
		if (satelliteViewBtn) {
			satelliteViewBtn.addEventListener('click', function () {
				// ensure map and normal layer exist
				if (!window.map) return;
				// lazy-create satellite layers when needed
				if (!window.satelliteTileLayer) {
					try {
						window.satelliteTileLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
							maxZoom: 19,
							attribution: 'Tiles © Esri'
						});
					} catch (e) {
						console.warn('Could not create satellite tile layer', e);
						return;
					}
				}
				if (!window.isSatelliteView) {
					// switch to satellite: remove normal and add satellite
					try { if (window.normalTileLayer && window.map.hasLayer(window.normalTileLayer)) window.map.removeLayer(window.normalTileLayer); } catch (e) {}
					window.satelliteTileLayer.addTo(window.map);
					satelliteViewBtn.textContent = 'Normal View';
					window.isSatelliteView = true;
				} else {
					// switch back to normal tiles
					try { if (window.satelliteTileLayer && window.map.hasLayer(window.satelliteTileLayer)) window.map.removeLayer(window.satelliteTileLayer); } catch (e) {}
					if (window.normalTileLayer) window.normalTileLayer.addTo(window.map);
					satelliteViewBtn.textContent = 'Satellite View';
					window.isSatelliteView = false;
				}
			});
		}

		// Fix (center) to user's current location button (improved)
		const fixLocationBtn = $('fix-location-btn');
		if (fixLocationBtn) {
			function getCurrentPositionPromise(options) {
				return new Promise((resolve, reject) => {
					if (!navigator.geolocation) return reject(new Error('Geolocation not supported'));
					navigator.geolocation.getCurrentPosition(resolve, reject, options);
				});
			}

			fixLocationBtn.addEventListener('click', async function () {
				// Prefer using cached lastPosition from the watcher
				if (info) info.textContent = 'Getting current location...';
				let pos = window.lastPosition;
				if (!pos) {
					// fallback to one-time get (may prompt if user hasn't allowed previously)
					try {
						pos = await getCurrentPositionPromise({ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
						// ensure watcher is started for future reuse
						ensurePositionWatchStarted();
					} catch (err) {
						if (info) info.textContent = 'Error getting location: ' + (err && err.message ? err.message : 'unknown');
						return;
					}
				}
				const lat = pos.coords.latitude, lng = pos.coords.longitude, acc = pos.coords.accuracy || 0;
				if (!window.map && typeof window.initializeMap === 'function') {
					try { window.initializeMap(); } catch (e) {}
				}
				if (!window.map) { if (info) info.textContent = 'Map not ready yet.'; return; }
				if (window.marker) { try { window.marker.setLatLng([lat, lng]); } catch (e) {} }
				else { try { window.marker = L.marker([lat, lng], { title: 'Your Location' }).addTo(window.map).bindPopup('You are here'); } catch (e) {} }
				try { window.map.setView([lat, lng], 16); } catch (e) {}
				if (info) info.textContent = `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}, Accuracy: ${Math.round(acc)}m`;
			});
		}

		// Alternate Fix-My-Location: attempt to query Permissions API before requesting position.
		// (Use this instead of the above handler if you want to detect prompt state; kept commented)
		/*
		fixLocationBtn.addEventListener('click', async function () {
			if (info) info.textContent = 'Getting current location...';
			if (!navigator.geolocation) { if (info) info.textContent = 'Geolocation not supported'; return; }
			try {
				if (navigator.permissions && navigator.permissions.query) {
					const perm = await navigator.permissions.query({ name: 'geolocation' });
					if (perm.state === 'denied') { if (info) info.textContent = 'Location permission denied'; return; }
				}
			} catch (e) {
				// ignore; fall back to direct request
			}
			try {
				const pos = await getCurrentPositionPromise({ enableHighAccuracy: true, timeout: 15000 });
				// reuse the same update logic
				const lat = pos.coords.latitude, lng = pos.coords.longitude, acc = pos.coords.accuracy || 0;
				ensurePositionWatchStarted();
				if (!window.map && typeof window.initializeMap === 'function') try { window.initializeMap(); } catch (e) {}
				if (window.map) {
					if (window.marker) window.marker.setLatLng([lat,lng]); else window.marker = L.marker([lat,lng]).addTo(window.map).bindPopup('You are here');
					try { window.map.setView([lat,lng], 16); } catch (e) {}
				}
				if (info) info.textContent = `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5}, Accuracy: ${Math.round(acc)}m`;
			} catch (err) {
				if (info) info.textContent = 'Error getting location: ' + (err && err.message ? err.message : 'unknown');
			}
		});
		*/

		// Function to track live location of a specific mobile number
function trackLiveLocation(mobile) {
    // Clear any existing tracking interval
    if (window.trackingInterval) {
        clearInterval(window.trackingInterval);
    }

    // Create or get tracking marker
    if (!window.trackingMarker && window.map) {
        window.trackingMarker = L.marker([0, 0])
            .addTo(window.map)
            .bindPopup('Tracking: ' + mobile);
    }

    function updateLocation() {
        const url = (window.location.origin || '') + '/get-location';
        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mobile })
        })
        .then(response => response.json())
        .then(data => {
            if (data && typeof data.lat === 'number' && typeof data.lng === 'number') {
                const { lat, lng } = data;
                if (window.map && window.trackingMarker) {
                    window.trackingMarker.setLatLng([lat, lng]);
                    window.trackingMarker.getPopup().setContent(`Tracking: ${mobile}<br>Lat: ${lat.toFixed(5)}<br>Lng: ${lng.toFixed(5)}`);
                    window.map.setView([lat, lng], 16);
                    if (info) info.textContent = `Live tracking: ${mobile} at ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
                }
            } else {
                if (info) info.textContent = `No location data available for ${mobile}`;
            }
        })
        .catch(err => {
            if (info) info.textContent = `Error tracking ${mobile}: ${err.message}`;
        });
    }

    // Initial update
    updateLocation();
    // Set up interval for continuous updates
    window.trackingInterval = setInterval(updateLocation, 2000);
}

// Clean up tracking when needed
function stopTracking() {
    if (window.trackingInterval) {
        clearInterval(window.trackingInterval);
        window.trackingInterval = null;
    }
    if (window.trackingMarker && window.map) {
        window.map.removeLayer(window.trackingMarker);
        window.trackingMarker = null;
    }
    if (info) info.textContent = 'Tracking stopped';
}

// Add event listener for the show button
if ($('show-location-btn')) {
    $('show-location-btn').addEventListener('click', function () {
        const mobileInput = $('mobile-input'); // Assuming there's an input field for mobile number
        const mobile = mobileInput ? mobileInput.value.trim() : '';
        if (mobile) {
            trackLiveLocation(mobile);
        } else {
            console.warn('Please enter a mobile number.');
        }
    });
}

// Optional: Add stop tracking button handler
if ($('stop-tracking-btn')) {
    $('stop-tracking-btn').addEventListener('click', stopTracking);
}

		// Inject small OpenSSL / HTTPS helper UI (added)
		(function injectOpenSSLHelp() {
			if (document.getElementById('openssl-help-btn')) return;
			const btn = document.createElement('button');
			btn.id = 'openssl-help-btn';
			btn.textContent = 'OpenSSL Help';
			btn.style.position = 'fixed';
			btn.style.right = '12px';
			btn.style.bottom = '12px';
			btn.style.zIndex = 10000;
			btn.style.padding = '8px 10px';
			btn.style.background = '#007acc';
			btn.style.color = 'white';
			btn.style.border = 'none';
			btn.style.borderRadius = '6px';
			btn.style.cursor = 'pointer';
			document.body.appendChild(btn);

			const overlay = document.createElement('div');
			overlay.id = 'openssl-help-overlay';
			overlay.style.position = 'fixed';
			overlay.style.left = '50%';
			overlay.style.top = '50%';
			overlay.style.transform = 'translate(-50%,-50%)';
			overlay.style.zIndex = 10001;
			overlay.style.background = 'white';
			overlay.style.padding = '16px';
			overlay.style.boxShadow = '0 6px 20px rgba(0,0,0,0.2)';
			overlay.style.borderRadius = '8px';
			overlay.style.maxWidth = '720px';
			overlay.style.width = 'min(92vw,720px)';
			overlay.style.display = 'none';
			overlay.innerHTML = `
				<div style="font-weight:600;margin-bottom:8px">Local HTTPS / OpenSSL Quick Help</div>
				<div style="font-size:13px;color:#333;line-height:1.4">
					<b>Verify OpenSSL:</b><br><code>openssl version</code><br><br>
					<b>Generate cert + key (example for localhost):</b><br>
					<code>openssl req -nodes -new -x509 -days 365 -keyout server.key -out server.cert -subj "/CN=localhost"</code><br><br>
					<b>Quick serve (no install, uses npx http-server):</b><br>
					<code>npx http-server -S -C server.cert -K server.key -p 3000</code><br><br>
					<b>Or run Node HTTPS (example):</b><br>
					<code>node server.js</code> (server.js should call https.createServer with server.key/server.cert)<br><br>
					<b>Tip:</b> For browser-trusted local certs use <code>mkcert</code> instead of self-signed certs to avoid manual accept prompts.
				</div>
				<div style="margin-top:12px;text-align:right">
					<button id="openssl-help-copy" style="margin-right:8px;padding:6px 10px">Copy generate cmd</button>
					<button id="openssl-help-close" style="padding:6px 10px">Close</button>
				</div>
			`;
			document.body.appendChild(overlay);

			btn.addEventListener('click', function () { overlay.style.display = overlay.style.display === 'none' ? 'block' : 'none'; });

			const closeBtn = overlay.querySelector('#openssl-help-close');
			if (closeBtn) closeBtn.addEventListener('click', () => overlay.style.display = 'none');

			const copyBtn = overlay.querySelector('#openssl-help-copy');
			if (copyBtn) copyBtn.addEventListener('click', function () {
				const txt = 'openssl req -nodes -new -x509 -days 365 -keyout server.key -out server.cert -subj "/CN=localhost"';
				try {
					navigator.clipboard.writeText(txt).then(() => {
						copyBtn.textContent = 'Copied';
						setTimeout(()=> copyBtn.textContent = 'Copy generate cmd', 1500);
					});
				} catch (e) {
					// fallback
					const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
					try { document.execCommand('copy'); copyBtn.textContent = 'Copied'; setTimeout(()=> copyBtn.textContent = 'Copy generate cmd',1500); } catch(e2) {}
					ta.remove();
				}
			});
		})();

 		
 		});
	
 	})();


