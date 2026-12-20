# SmartPNT-WLR project website

Open index.html to preview the static site. For AMap, serve the directory over HTTP and open the localhost URL. If AMap is unavailable, the map panel displays an interactive view of all 17 absolute reference tracks.

## AMap

- A local Web JS API key can be set in config.local.js, which is ignored by Git. Set window.AMAP_LOCAL with key and, if needed, securityJsCode for local preview.
- For deployment, set amap.key and amap.serviceHost in config.js and authorize the GitHub Pages hostname in the AMap console. The JS API security proxy is documented at https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode. Keep the security code in the proxy configuration.
- assets/tracks.js contains display samples in WGS84. export_tracks.py regenerates them from the 13 outdoor reference files and four indoor DLS files. The browser derives GCJ-02 overlay coordinates without modifying the WGS84 samples.

## Release links and figures

- Set youtubeUrl in config.js to activate the YouTube button.
- Set the shared Baidu Netdisk URL in config.js. Set baiduUrl in routes.js to override it for an individual route, or set googleDriveUrl to add a Google Drive link.
- The dataset and benchmark tables use the current single-column manuscript. The figures in assets are web exports of the manuscript's figures 1, 3, 4, and 8.
