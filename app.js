(() => {
  const config = window.SITE_CONFIG;
  const tracks = window.REFERENCE_TRACKS;
  const routes = window.ROUTES;
  const video = document.querySelector('[data-video]');
  document.querySelector('[data-github]').href = config.githubUrl;
  if (config.youtubeUrl) {
    video.href = config.youtubeUrl;
    video.target = '_blank';
    video.rel = 'noopener';
    video.removeAttribute('aria-disabled');
  } else {
    video.title = 'Video link pending';
  }

  const select = document.querySelector('#route-select');
  const fitAll = document.querySelector('#show-all');
  const catalog = document.querySelector('#route-catalog');
  const search = document.querySelector('#route-search');
  const selectedLabel = document.querySelector('#selected-route');
  const selectedSwatch = document.querySelector('#selected-swatch');
  const status = document.querySelector('#map-status');
  const preview = document.querySelector('#route-preview');
  const filters = [...document.querySelectorAll('[data-filter]')];
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  preview.append(canvas);

  let filter = 'All';
  let selection = '';
  let map;
  let mapReady = false;
  let overlays = [];
  let fallbackHits = [];

  for (const route of routes) {
    select.add(new Option(route.name, route.name));
  }

  function html(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
  }

  function download(url, provider, name, label) {
    if (!url) return '<span aria-label="Download pending">—</span>';
    return '<a target="_blank" rel="noopener" href="' + html(url) + '" aria-label="' +
      html('Download ' + name + ' from ' + provider) + '">' + html(label) + '</a>';
  }

  function renderCatalogue() {
    const query = search.value.trim().toLowerCase();
    const matches = routes.filter(route => (filter === 'All' || route.setting === filter) &&
      route.name.toLowerCase().includes(query));
    const rows = matches.map(route =>
      '<tr' + (route.name === selection ? ' class="is-selected"' : '') + '>' +
      '<th scope="row"><button type="button" class="route-link" data-route="' + html(route.name) + '">' +
      '<span class="route-swatch" aria-hidden="true" style="--route-color:' + route.color + '"></span>' + html(route.name) + '</button></th>' +
      '<td>' + route.setting + '</td><td>' + route.duration + '</td><td>' + route.distance.toFixed(1) +
      '</td><td>' + route.relief.toFixed(1) + '</td><td class="download-cell">' +
      download(route.baiduUrl || config.baiduUrl, 'Baidu Netdisk', route.name, 'link') +
      '</td><td class="download-cell">' +
      download(route.googleDriveUrl, 'Google Drive', route.name, 'Download ↗') + '</td></tr>'
    ).join('');
    catalog.innerHTML = '<div class="table-wrap wide" tabindex="0" role="region" aria-label="Survey route catalogue">' +
      '<table><caption>Table 5. Survey routes (' + matches.length + '/17)</caption>' +
      '<thead><tr><th scope="col">Route</th><th scope="col">Setting</th><th scope="col">Duration (s)</th>' +
      '<th scope="col">Distance (m)</th><th scope="col">Vertical range (m)</th><th scope="col">Baidu Netdisk</th>' +
      '<th scope="col">Google Drive</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7">No routes match this filter.</td></tr>') + '</tbody></table></div>';
  }

  function choose(name, refocus = false) {
    selection = name;
    select.value = name;
    const route = routes.find(item => item.name === name);
    selectedLabel.textContent = route ? route.name + ' · ' + route.distance.toFixed(1) + ' m' : 'All ' + routes.length + ' routes';
    selectedSwatch.hidden = !route;
    selectedSwatch.style.setProperty('--route-color', route?.color || '');
    renderCatalogue();
    if (mapReady) renderMap(true);
    drawPreview();
    if (refocus) {
      const rowButton = [...catalog.querySelectorAll('[data-route]')].find(button => button.dataset.route === name);
      rowButton?.focus({ preventScroll: true });
    }
  }

  select.addEventListener('change', () => choose(select.value));
  fitAll.addEventListener('click', () => choose(''));
  catalog.addEventListener('click', event => {
    const button = event.target.closest('[data-route]');
    if (button) choose(button.dataset.route, true);
  });
  search.addEventListener('input', renderCatalogue);
  filters.forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    filters.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    renderCatalogue();
  }));

  // The display transform applies only to the AMap overlay. Reference coordinates stay in WGS84.
  function gcj02([lon, lat]) {
    const x = lon - 105, y = lat - 35, p = Math.PI;
    const shared = (20 * Math.sin(6 * x * p) + 20 * Math.sin(2 * x * p)) * 2 / 3;
    const latDelta = -100 + 2 * x + 3 * y + .2 * y * y + .1 * x * y + .2 * Math.sqrt(Math.abs(x)) +
      shared + (20 * Math.sin(y * p) + 40 * Math.sin(y * p / 3)) * 2 / 3 +
      (160 * Math.sin(y * p / 12) + 320 * Math.sin(y * p / 30)) * 2 / 3;
    const lonDelta = 300 + x + 2 * y + .1 * x * x + .1 * x * y + .1 * Math.sqrt(Math.abs(x)) +
      shared + (20 * Math.sin(x * p) + 40 * Math.sin(x * p / 3)) * 2 / 3 +
      (150 * Math.sin(x * p / 12) + 300 * Math.sin(x * p / 30)) * 2 / 3;
    const radians = lat * p / 180;
    const eccentricity = .006693421622965943;
    const magic = 1 - eccentricity * Math.sin(radians) ** 2;
    const radius = 6378245;
    return [
      lon + lonDelta * 180 / (radius * Math.cos(radians) / Math.sqrt(magic) * p),
      lat + latDelta * 180 / (radius * (1 - eccentricity) / magic ** 1.5 * p)
    ];
  }

  const displayTracks = Object.fromEntries(Object.entries(tracks).map(([name, segments]) =>
    [name, segments.map(segment => segment.map(gcj02))]
  ));

  function renderMap(zoom) {
    if (overlays.length) map.remove(overlays);
    overlays = [];
    const focusLines = [];
    const ordered = routes.filter(route => route.name !== selection);
    const chosen = routes.find(route => route.name === selection);
    if (chosen) ordered.push(chosen);

    for (const route of ordered) {
      const active = !selection || selection === route.name;
      const pathSegments = displayTracks[route.name];
      for (const path of pathSegments) {
        const line = new AMap.Polyline({
          path, strokeColor: route.color, strokeWeight: active ? 5 : 3,
          strokeOpacity: active ? 1 : .28, isOutline: active, outlineColor: '#111820',
          borderWeight: 1, zIndex: active ? 60 : 35, cursor: 'pointer', bubble: false
        });
        line.on('click', () => choose(route.name));
        overlays.push(line);
        if (active) focusLines.push(line);
      }

      const markerButton = document.createElement('button');
      markerButton.type = 'button';
      markerButton.className = 'amap-route-pin';
      markerButton.style.background = route.color;
      markerButton.title = route.name;
      markerButton.setAttribute('aria-label', 'Show ' + route.name);
      const marker = new AMap.Marker({
        position: pathSegments[0][0], anchor: 'center', content: markerButton,
        title: route.name, bubble: false, zIndex: active ? 150 : 90
      });
      markerButton.addEventListener('click', event => {
        event.stopPropagation();
        choose(route.name);
        select.focus({ preventScroll: true });
      });
      overlays.push(marker);
    }
    map.add(overlays);
    if (zoom) map.setFitView(focusLines, false, [50, 36, 50, 36], chosen ? 19 : 17);
  }

  function drawPreview() {
    if (mapReady) return;
    const bounds = preview.getBoundingClientRect();
    const width = bounds.width, height = bounds.height, density = window.devicePixelRatio || 1;
    if (width < 1 || height < 1) return;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    ctx.scale(density, density);
    const reference = selection ? tracks[selection].flat() : Object.values(tracks).flat(2);
    const xs = reference.map(point => point[0]), ys = reference.map(point => point[1]);
    const aspect = Math.cos(ys[0] * Math.PI / 180);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const scale = Math.min((width - 58) / Math.max(.00017, (maxX - minX) * aspect),
      (height - 92) / Math.max(.00017, maxY - minY));
    const toScreen = ([x, y]) => [
      width / 2 + (x - (minX + maxX) / 2) * aspect * scale,
      height / 2 - (y - (minY + maxY) / 2) * scale
    ];
    ctx.strokeStyle = '#303d49';
    ctx.beginPath();
    for (let x = 0; x < width; x += 44) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = 0; y < height; y += 44) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    fallbackHits = [];
    for (const route of routes.filter(item => !selection || item.name === selection)) {
      ctx.strokeStyle = ctx.fillStyle = route.color;
      ctx.lineWidth = selection ? 3 : 2;
      for (const segment of tracks[route.name]) {
        ctx.beginPath();
        segment.forEach((point, index) => {
          const [x, y] = toScreen(point);
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
      const [x, y] = toScreen(tracks[route.name][0][0]);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fill();
      fallbackHits.push({ x, y, name: route.name });
    }
    ctx.fillStyle = '#d7e0e8';
    ctx.font = '12px system-ui';
    ctx.fillText('↑ N', 14, 24);
  }

  canvas.addEventListener('click', event => {
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    const hits = fallbackHits.map(point => ({ ...point, distance: Math.hypot(x - point.x, y - point.y) }));
    const nearest = hits.sort((a, b) => a.distance - b.distance)[0];
    if (nearest?.distance < 16) choose(nearest.name);
  });
  new ResizeObserver(drawPreview).observe(preview);

  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  async function initAMap() {
    let settings = config.amap;
    if (!settings.key && ['file:', 'http:'].includes(location.protocol) &&
        (location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
      try { await loadScript('config.local.js'); } catch { /* Optional local preview configuration. */ }
      settings = window.AMAP_LOCAL || settings;
    }
    if (!settings.key) {
      status.textContent = 'AMap basemap pending. Showing absolute reference tracks.';
      return;
    }
    if (settings.serviceHost) window._AMapSecurityConfig = { serviceHost: settings.serviceHost };
    else if (settings.securityJsCode) window._AMapSecurityConfig = { securityJsCode: settings.securityJsCode };

    const callback = new Promise(resolve => { window.onWLRAMapLoaded = resolve; });
    const url = 'https://webapi.amap.com/maps?v=2.0&callback=onWLRAMapLoaded&key=' + encodeURIComponent(settings.key);
    const timeout = setTimeout(() => {
      if (!mapReady) {
        status.textContent = 'AMap basemap unavailable. Showing absolute reference tracks.';
      }
    }, 12000);
    try {
      await loadScript(url);
      if (!window.AMap?.Map) await Promise.race([callback, new Promise(resolve => setTimeout(resolve, 3500))]);
      if (!window.AMap?.Map) throw new Error('AMap SDK unavailable');
      const center = displayTracks[Object.keys(displayTracks)[0]][0][0];
      map = new AMap.Map('amap', { viewMode: '2D', mapStyle: 'amap://styles/darkblue', zoom: 15, center, lang: 'en' });
      map.on('error', () => {
        mapReady = false;
        preview.hidden = false;
        status.hidden = false;
        status.textContent = 'AMap basemap unavailable. Showing absolute reference tracks.';
        drawPreview();
      });
      map.on('complete', () => {
        if (mapReady) return;
        mapReady = true;
        try {
          renderMap(true);
          preview.hidden = true;
          status.hidden = true;
          clearTimeout(timeout);
        } catch {
          mapReady = false;
          status.textContent = 'AMap basemap unavailable. Showing absolute reference tracks.';
        }
      });
    } catch {
      clearTimeout(timeout);
      status.textContent = 'AMap basemap unavailable. Showing absolute reference tracks.';
    }
  }

  choose('');
  initAMap();
})();
