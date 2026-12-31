const FILTERS = [
  { key: 'all', label: '全部路口 (45)' },
  { key: 'core', label: '信義商圈核心' },
  { key: 'guangfu', label: '大巨蛋 / 光復' },
  { key: 'keelung', label: '基隆路 / 地下道' },
  { key: 'xinyi', label: '信義路沿線' },
  { key: 'express', label: '市民快 / 松菸' },
  { key: 'tunnel', label: '象山 / 文山隧道' },
  { key: 'zhongxiao', label: '忠孝東路' }
];

let cameras = [];
let selectedId = 'BOT134';
let activeFilter = 'all';
let searchQuery = '';
let map = null;
let markers = new Map();
let radiusCircle = null;

// Enhancement Canvas state
let prevFrame = null;
let lastFrameTime = 0;
let rafId = null;

function twLiveUrl(id) {
  return `https://tw.live/cam/?id=${encodeURIComponent(id)}`;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getFiltered() {
  const q = searchQuery.trim().toLowerCase();
  return cameras.filter((c) => {
    if (activeFilter !== 'all' && c.zone !== activeFilter) return false;
    if (!q) return true;
    return (
      c.id.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      (c.corridor || '').toLowerCase().includes(q)
    );
  });
}

function isMobile() {
  return window.innerWidth <= 820;
}

function focusMap(lat, lng, targetZoom = 15, animate = true) {
  if (!map) return;
  if (isMobile()) {
    // Shift view slightly south so the marker sits in the upper visible half above the bottom sheet
    const px = map.project([lat, lng], targetZoom);
    const shifted = map.unproject([px.x, px.y + 130], targetZoom);
    if (animate) map.flyTo(shifted, targetZoom, { duration: 0.45 });
    else map.setView(shifted, targetZoom);
  } else {
    if (animate) map.flyTo([lat, lng], targetZoom, { duration: 0.45 });
    else map.setView([lat, lng], targetZoom);
  }
}

function initMap() {
  map = L.map('map', { zoomControl: true }).setView([25.0356, 121.5681], 15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19
  }).addTo(map);
  setTimeout(() => {
    map.invalidateSize();
    focusMap(25.0356, 121.5681, 15, false);
  }, 150);
}

function renderFilters() {
  const bar = document.getElementById('filter-bar');
  bar.innerHTML = FILTERS.map(
    (f) =>
      `<button type="button" data-filter="${f.key}" class="filter-chip ${
        f.key === activeFilter ? 'active' : ''
      }">${f.label}</button>`
  ).join('');
  bar.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      renderAll();
    });
  });
}

function renderMarkers() {
  markers.forEach((m) => map.removeLayer(m));
  markers.clear();
  if (radiusCircle) {
    map.removeLayer(radiusCircle);
    radiusCircle = null;
  }

  const visible = getFiltered();
  visible.forEach((c) => {
    const isSel = c.id === selectedId;
    const marker = L.circleMarker([c.lat, c.lng], {
      radius: isSel ? 10 : 7,
      fillColor: isSel ? '#ef4444' : c.zone === 'core' ? '#3b82f6' : '#0ea5e9',
      color: '#ffffff',
      weight: isSel ? 3 : 2,
      fillOpacity: 0.95
    }).addTo(map);
    marker.bindTooltip(`${c.name} (${c.id})`, { direction: 'top', offset: [0, -8] });
    marker.on('click', () => {
      selectedId = c.id;
      focusMap(c.lat, c.lng, Math.max(map.getZoom(), 15), true);
      renderAll();
    });
    markers.set(c.id, marker);
  });

  const sel = cameras.find((c) => c.id === selectedId);
  if (sel) {
    radiusCircle = L.circle([sel.lat, sel.lng], {
      radius: 400,
      color: '#ef4444',
      weight: 1.5,
      dashArray: '5 5',
      fillOpacity: 0.06
    }).addTo(map);
  }
}

function renderDetail() {
  const cam = cameras.find((c) => c.id === selectedId) || cameras[0];
  if (!cam) return;
  const url = twLiveUrl(cam.id);

  document.getElementById('camera-detail').innerHTML = `
    <span class="badge">${cam.id}</span>
    <h2 class="detail-title">${cam.name}</h2>
    <p class="detail-meta">${cam.corridor || ''}｜${cam.note || ''}</p>
    <div class="coord-grid">
      <div class="coord-box"><span>緯度 Lat</span><strong>${cam.lat.toFixed(5)}</strong></div>
      <div class="coord-box"><span>經度 Lng</span><strong>${cam.lng.toFixed(5)}</strong></div>
    </div>
    <div class="btn-row">
      <a class="btn btn-primary" style="flex:1" href="${url}" target="_blank" rel="noopener noreferrer">前往 tw.live 即時影像</a>
      <button id="btn-copy" class="btn btn-ghost" type="button">複製連結</button>
    </div>
  `;

  document.getElementById('btn-copy').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(url);
      btn.textContent = '已複製';
    } catch {
      btn.textContent = '複製失敗';
    }
    setTimeout(() => { btn.textContent = '複製連結'; }, 1500);
  });
}

function renderList() {
  const sel = cameras.find((c) => c.id === selectedId) || cameras[0];
  const list = getFiltered()
    .map((c) => ({ ...c, dist: sel ? haversineMeters(sel.lat, sel.lng, c.lat, c.lng) : 0 }))
    .sort((a, b) => a.dist - b.dist);

  document.getElementById('nearby-count').textContent = `${list.length} 支`;
  const container = document.getElementById('camera-list');
  container.innerHTML = list
    .map(
      (c) => `
      <button type="button" class="cam-item ${c.id === selectedId ? 'selected' : ''}" data-id="${c.id}">
        <div>
          <div class="cam-item-title">${c.name}</div>
          <div class="cam-item-sub">${c.id} · ${c.corridor || ''}</div>
        </div>
        <div class="cam-item-dist">${c.id === selectedId ? '目前選取' : `${Math.round(c.dist)} m`}</div>
      </button>`
    )
    .join('');

  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedId = btn.dataset.id;
      const target = cameras.find((c) => c.id === selectedId);
      if (target) focusMap(target.lat, target.lng, Math.max(map.getZoom(), 15), true);
      renderAll();
    });
  });
}

function renderAll() {
  renderFilters();
  renderMarkers();
  renderDetail();
  renderList();
}

// ===== Stream Player + Canvas Enhancement / Cross-fade Interpolation =====
function stopEnhancerLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function getFilterString() {
  const bright = 100 + Number(document.getElementById('ctrl-bright').value);
  const contrast = 100 + Number(document.getElementById('ctrl-contrast').value);
  const sat = Number(document.getElementById('ctrl-sat').value);
  return `brightness(${bright}%) contrast(${contrast}%) saturate(${sat}%)`;
}

function updateControlLabels() {
  document.getElementById('val-bright').textContent = `+${document.getElementById('ctrl-bright').value}%`;
  document.getElementById('val-contrast').textContent = `+${document.getElementById('ctrl-contrast').value}%`;
  document.getElementById('val-sat').textContent = `${document.getElementById('ctrl-sat').value}%`;
}

function loadStream(url) {
  stopEnhancerLoop();
  const video = document.getElementById('hls-video');
  const canvas = document.getElementById('enhanced-canvas');
  const empty = document.getElementById('player-empty');

  if (!url) {
    video.classList.add('hidden');
    canvas.classList.add('hidden');
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  const isHls = url.toLowerCase().includes('.m3u8');

  if (isHls) {
    // iOS Safari plays HLS (.m3u8) natively with hardware decoding
    canvas.classList.add('hidden');
    video.classList.remove('hidden');
    video.src = url;
    video.style.filter = getFilterString();
    video.play().catch(() => {});
    return;
  }

  // MJPEG / snapshot image URL -> Canvas enhancement & frame-blend loop
  video.classList.add('hidden');
  canvas.classList.remove('hidden');
  const ctx = canvas.getContext('2d');
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;

  const off = document.createElement('canvas');
  off.width = canvas.width;
  off.height = canvas.height;
  prevFrame = null;
  lastFrameTime = performance.now();

  const render = (now) => {
    const interp = document.getElementById('ctrl-interp').value;
    ctx.filter = getFilterString();
    if (img.complete && img.naturalWidth > 0) {
      if (interp === 'blend' && prevFrame) {
        const dt = Math.min(1, (now - lastFrameTime) / 180);
        ctx.globalAlpha = 1;
        ctx.drawImage(prevFrame, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = dt;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 1;
      } else {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      if (now - lastFrameTime > 180) {
        const oc = off.getContext('2d');
        oc.drawImage(img, 0, 0, off.width, off.height);
        prevFrame = off;
        lastFrameTime = now;
      }
    }
    rafId = requestAnimationFrame(render);
  };
  rafId = requestAnimationFrame(render);
}

async function boot() {
  initMap();
  const res = await fetch('./cameras.json');
  cameras = await res.json();
  renderAll();

  document.getElementById('search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderAll();
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    selectedId = 'BOT134';
    activeFilter = 'all';
    searchQuery = '';
    document.getElementById('search-input').value = '';
    focusMap(25.0356, 121.5681, 15, true);
    renderAll();
  });

  document.getElementById('sheet-toggle').addEventListener('click', () => {
    document.getElementById('sheet').classList.toggle('expanded');
  });

  document.getElementById('btn-load-stream').addEventListener('click', () => {
    loadStream(document.getElementById('stream-url-input').value.trim());
  });

  ['ctrl-bright', 'ctrl-contrast', 'ctrl-sat'].forEach((id) => {
    document.getElementById(id).addEventListener('input', () => {
      updateControlLabels();
      const video = document.getElementById('hls-video');
      if (!video.classList.contains('hidden')) {
        video.style.filter = getFilterString();
      }
    });
  });

  updateControlLabels();
}

boot();
