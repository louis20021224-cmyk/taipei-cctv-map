const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'fav', label: '★ 收藏' },
  { key: 'xinyi', label: '信義區' },
  { key: 'central', label: '臺北市中心' },
  { key: 'newtaipei', label: '新北市' },
  { key: 'express', label: '高架 / 快速' },
  { key: 'tunnel', label: '隧道' },
  { key: 'neihu', label: '內湖 / 南港' },
  { key: 'north', label: '士林 / 北投' },
  { key: 'west', label: '萬華 / 大同' },
  { key: 'south', label: '文山 / 木柵' }
];

let cameras = [];
let selectedId = 'BOT134';
let activeFilter = 'all';
let searchQuery = '';
let map = null;
let markerLayer = null;
let radiusCircle = null;
let favorites = new Set(JSON.parse(localStorage.getItem('tpe_cctv_favs') || '["BOT134","BOT138","BOT075"]'));

// Direct live image state
let refreshTimer = null;
let imgZoom = 1;
let panOriginX = 50;
let panOriginY = 50;

function saveFavs() {
  localStorage.setItem('tpe_cctv_favs', JSON.stringify([...favorites]));
}

function twLiveUrl(cam) {
  if (cam.link) return cam.link;
  if (cam.city === 'newtaipei' || (cam.id && cam.id.startsWith('NWT'))) {
    return `https://tw.live/cam/?id=${encodeURIComponent(cam.id)}`;
  }
  const cleanId = `BOT${cam.code || cam.id.replace(/^BOT/, '').split('_')[0]}`;
  return `https://tw.live/cam/?id=${encodeURIComponent(cleanId)}`;
}

function imgUrl(cam) {
  const base =
    cam.img ||
    (cam.city === 'newtaipei'
      ? `https://assets.tw.live/images/newtaipei/${cam.id}.jpg`
      : `https://assets.tw.live/images/taipei/BOT${cam.code}.jpg`);
  return `${base}?t=${Math.floor(Date.now() / 5000)}`;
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
    if (activeFilter === 'fav' && !favorites.has(c.id)) return false;
    if (activeFilter !== 'all' && activeFilter !== 'fav' && c.zone !== activeFilter) return false;
    if (!q) return true;
    return c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
  });
}

function initMap() {
  map = L.map('map', {
    zoomControl: true,
    preferCanvas: true,
    dragging: true,
    touchZoom: true,
    scrollWheelZoom: true,
    tap: true
  }).setView([25.03578, 121.56831], 15);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19
  }).addTo(map);

  markerLayer = L.layerGroup().addTo(map);

  setTimeout(() => map.invalidateSize(), 200);
  window.addEventListener('resize', () => map.invalidateSize());
}

function renderFilters() {
  const bar = document.getElementById('filter-bar');
  bar.innerHTML = FILTERS.map((f) => {
    const label =
      f.key === 'fav'
        ? `★ 收藏 (${favorites.size})`
        : f.key === 'all'
        ? `全部 (${cameras.length})`
        : f.key === 'xinyi' || f.key === 'newtaipei'
        ? `${f.label} (${cameras.filter((c) => c.zone === f.key).length})`
        : f.label;
    return `<button type="button" data-filter="${f.key}" class="filter-chip ${f.key === activeFilter ? 'active' : ''}">${label}</button>`;
  }).join('');

  bar.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      renderAll(false);
    });
  });
}

function renderMarkers() {
  markerLayer.clearLayers();
  if (radiusCircle) {
    map.removeLayer(radiusCircle);
    radiusCircle = null;
  }

  const visible = getFiltered();
  visible.forEach((c) => {
    const isSel = c.id === selectedId;
    const isFav = favorites.has(c.id);
    const fill = isSel
      ? '#ef4444'
      : isFav
      ? '#f59e0b'
      : c.zone === 'newtaipei'
      ? '#10b981'
      : c.zone === 'xinyi'
      ? '#2563eb'
      : '#0ea5e9';
    const marker = L.circleMarker([c.lat, c.lng], {
      radius: isSel ? 10 : 6.5,
      fillColor: fill,
      color: '#ffffff',
      weight: isSel ? 3 : 1.5,
      fillOpacity: 0.92
    });
    marker.bindTooltip(`${c.name} (${c.id})`, { direction: 'top', offset: [0, -8] });
    marker.on('click', () => {
      selectedId = c.id;
      renderAll(false);
      map.panTo([c.lat, c.lng], { animate: true, duration: 0.35 });
    });
    marker.addTo(markerLayer);
    if (isSel) marker.bringToFront();
  });

  const sel = cameras.find((c) => c.id === selectedId);
  if (sel) {
    radiusCircle = L.circle([sel.lat, sel.lng], {
      radius: 400,
      color: '#ef4444',
      weight: 1.5,
      dashArray: '5 5',
      fillOpacity: 0.06,
      interactive: false
    }).addTo(map);
  }
}

function getFilterCss() {
  const b = 100 + Number(document.getElementById('ctrl-bright').value);
  const c = 100 + Number(document.getElementById('ctrl-contrast').value);
  return `brightness(${b}%) contrast(${c}%) saturate(112%)`;
}

function updateEnhanceUI() {
  document.getElementById('val-bright').textContent = `+${document.getElementById('ctrl-bright').value}%`;
  document.getElementById('val-contrast').textContent = `+${document.getElementById('ctrl-contrast').value}%`;
  document.getElementById('live-img').style.filter = getFilterCss();
}

function updateImgTransform() {
  const img = document.getElementById('live-img');
  img.style.transformOrigin = `${panOriginX}% ${panOriginY}%`;
  img.style.transform = `scale(${imgZoom})`;
  img.style.cursor = imgZoom > 1 ? 'grab' : 'zoom-in';
  document.querySelectorAll('.zoom-chip').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.zoom) === imgZoom);
  });
}

function loadLiveImage(cam, showLoading = false) {
  if (!cam) return;
  const img = document.getElementById('live-img');
  const status = document.getElementById('live-status');
  const errBox = document.getElementById('live-error');

  if (showLoading) {
    status.textContent = '更新中…';
    errBox.classList.add('hidden');
  }

  const nextUrl = imgUrl(cam);
  const loader = new Image();
  loader.referrerPolicy = 'no-referrer';
  loader.onload = () => {
    if (selectedId !== cam.id) return;
    img.src = nextUrl;
    errBox.classList.add('hidden');
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    status.textContent = `即時影像 ${hh}:${mm}:${ss}`;
  };
  loader.onerror = () => {
    if (selectedId !== cam.id) return;
    status.textContent = '無影像';
    errBox.classList.remove('hidden');
  };
  loader.src = nextUrl;
}

function scheduleRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  if (!document.getElementById('chk-auto').checked) return;
  refreshTimer = setInterval(() => {
    const cam = cameras.find((c) => c.id === selectedId);
    if (cam && !document.hidden) loadLiveImage(cam, false);
  }, 5000);
}

function renderViewer() {
  const cam = cameras.find((c) => c.id === selectedId) || cameras[0];
  if (!cam) return;

  document.getElementById('cam-id-badge').textContent = cam.id;
  document.getElementById('cam-name').textContent = cam.name;
  document.getElementById('cam-coords').textContent = `官方座標：${cam.lat.toFixed(5)}, ${cam.lng.toFixed(5)}`;
  document.getElementById('link-twlive').href = twLiveUrl(cam);

  const favBtn = document.getElementById('btn-fav');
  const isFav = favorites.has(cam.id);
  favBtn.textContent = isFav ? '★' : '☆';
  favBtn.classList.toggle('fav-on', isFav);

  loadLiveImage(cam, true);
}

function renderList() {
  const sel = cameras.find((c) => c.id === selectedId) || cameras[0];
  const list = getFiltered()
    .map((c) => ({ ...c, dist: sel ? haversineMeters(sel.lat, sel.lng, c.lat, c.lng) : 0 }))
    .sort((a, b) => a.dist - b.dist);

  document.getElementById('nearby-count').textContent = `${list.length} 支`;
  const shown = list.slice(0, 60);
  const container = document.getElementById('camera-list');
  if (!shown.length) {
    container.innerHTML = `<div class="hint" style="padding:12px;text-align:center;">找不到符合條件的監視器</div>`;
    return;
  }

  container.innerHTML = shown
    .map(
      (c) => `
      <button type="button" class="cam-item ${c.id === selectedId ? 'selected' : ''}" data-id="${c.id}">
        <div>
          <div class="cam-item-title">${favorites.has(c.id) ? '★ ' : ''}${c.name}</div>
          <div class="cam-item-sub">${c.id} · ${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}</div>
        </div>
        <div class="cam-item-dist">${c.id === selectedId ? '選取中' : c.dist >= 1000 ? (c.dist / 1000).toFixed(1) + ' km' : Math.round(c.dist) + ' m'}</div>
      </button>`
    )
    .join('');

  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedId = btn.dataset.id;
      const target = cameras.find((c) => c.id === selectedId);
      renderAll(false);
      if (target) map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 15), { duration: 0.4 });
    });
  });
}

function renderAll(shouldRefreshImg = true) {
  renderFilters();
  renderMarkers();
  if (shouldRefreshImg) renderViewer();
  else {
    const cam = cameras.find((c) => c.id === selectedId);
    if (cam) {
      document.getElementById('cam-id-badge').textContent = cam.id;
      document.getElementById('cam-name').textContent = cam.name;
      document.getElementById('cam-coords').textContent = `官方座標：${cam.lat.toFixed(5)}, ${cam.lng.toFixed(5)}`;
      document.getElementById('link-twlive').href = twLiveUrl(cam);
      const favBtn = document.getElementById('btn-fav');
      const isFav = favorites.has(cam.id);
      favBtn.textContent = isFav ? '★' : '☆';
      favBtn.classList.toggle('fav-on', isFav);
      loadLiveImage(cam, true);
    }
  }
  renderList();
}

async function boot() {
  initMap();
  const res = await fetch('./cameras.json?v=6');
  cameras = await res.json();
  document.getElementById('total-badge').textContent = `${cameras.length} 支`;

  const bot134 = cameras.find((c) => c.id === 'BOT134');
  if (bot134) {
    selectedId = bot134.id;
    map.setView([bot134.lat, bot134.lng], 15);
  }

  renderAll(true);
  updateEnhanceUI();
  updateImgTransform();
  scheduleRefresh();

  document.getElementById('search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderMarkers();
    renderList();
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    selectedId = 'BOT134';
    activeFilter = 'all';
    searchQuery = '';
    document.getElementById('search-input').value = '';
    const c = cameras.find((x) => x.id === 'BOT134');
    if (c) map.flyTo([c.lat, c.lng], 15, { duration: 0.4 });
    renderAll(true);
  });

  document.getElementById('btn-fav').addEventListener('click', () => {
    if (favorites.has(selectedId)) favorites.delete(selectedId);
    else favorites.add(selectedId);
    saveFavs();
    renderFilters();
    renderMarkers();
    const favBtn = document.getElementById('btn-fav');
    favBtn.textContent = favorites.has(selectedId) ? '★' : '☆';
    favBtn.classList.toggle('fav-on', favorites.has(selectedId));
    renderList();
  });

  document.getElementById('btn-refresh').addEventListener('click', () => {
    const cam = cameras.find((c) => c.id === selectedId);
    loadLiveImage(cam, true);
  });

  document.getElementById('chk-auto').addEventListener('change', scheduleRefresh);

  document.getElementById('btn-copy').addEventListener('click', async (e) => {
    const cam = cameras.find((c) => c.id === selectedId);
    if (!cam) return;
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(twLiveUrl(cam));
      btn.textContent = '已複製';
    } catch {
      btn.textContent = '失敗';
    }
    setTimeout(() => { btn.textContent = '複製網址'; }, 1400);
  });

  document.querySelectorAll('.zoom-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      imgZoom = Number(btn.dataset.zoom);
      if (imgZoom === 1) { panOriginX = 50; panOriginY = 50; }
      updateImgTransform();
    });
  });

  const viewerBox = document.getElementById('viewer-box');
  viewerBox.addEventListener('pointermove', (e) => {
    if (imgZoom <= 1) return;
    const r = viewerBox.getBoundingClientRect();
    panOriginX = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
    panOriginY = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
    updateImgTransform();
  });
  viewerBox.addEventListener('click', (e) => {
    const r = viewerBox.getBoundingClientRect();
    panOriginX = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
    panOriginY = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
    imgZoom = imgZoom === 1 ? 2 : 1;
    updateImgTransform();
  });

  ['ctrl-bright', 'ctrl-contrast'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateEnhanceUI);
  });

  document.getElementById('btn-map-expand').addEventListener('click', (e) => {
    const pane = document.getElementById('map-pane');
    const exp = pane.classList.toggle('expanded');
    e.currentTarget.textContent = exp ? '收合地圖' : '展開地圖';
    setTimeout(() => map.invalidateSize(), 260);
  });
}

boot();
