/**
 * PUBG Map Configuration
 *
 * Bootstrap map list + API helpers. Per-map metadata (dimensions, zoom, grid,
 * tile prefix, layer version) is NOT hardcoded here -- it is pulled from the
 * fetched map config JSON (see fetchMapConfig), so all maps load uniformly.
 */
const MAPS = {
    erangel: { id: 'erangel', name: 'Erangel', subdomains: ['0', '1', '2', '3'] },
    miramar: { id: 'miramar', name: 'Miramar', subdomains: ['0', '1', '2', '3'] },
    savage: { id: 'savage', name: 'Sanhok', subdomains: ['0', '1', '2', '3'] },
    vikendi: { id: 'vikendi', name: 'Vikendi', subdomains: ['0', '1', '2', '3'] },
};

const API_BASE = 'https://corsproxy.io/?https://api-v3.pubgmap.io';
const MAPDATA_VERSION = 'v2';

// Tile host template. {s} is replaced by Leaflet with a subdomain; {prefix} is
// the per-map "sources.standard.prefix" from the config (e.g. "erangel/v19").
const TILE_HOST = 'https://tiles{s}-v2.pubgmap.net/tiles';

/**
 * Build a Leaflet tile URL template from a config tile prefix.
 */
function buildTileUrl(prefix) {
    return `${TILE_HOST}/${prefix}/{z}/{x}/{y}.png`;
}

/**
 * Fetch and parse JSON responses.
 */
async function fetchJson(url, errorMessage) {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`${errorMessage}: ${response.statusText}`);
    }

    return response.json();
}

/**
 * Fetch binary responses as ArrayBuffer.
 */
async function fetchArrayBuffer(url, errorMessage) {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`${errorMessage}: ${response.statusText}`);
    }

    return response.arrayBuffer();
}

/**
 * Fetch map configuration data from the API.
 */
async function fetchMapConfig(mapId) {
    const url = `${API_BASE}/mapdata/versions/${MAPDATA_VERSION}/maps/${mapId}.json`;
    return fetchJson(url, 'Failed to fetch map config');
}

/**
 * Fetch layer data for a map.
 */
async function fetchLayerData(mapId, layerFile) {
    const url = `${API_BASE}/mapdata/versions/${MAPDATA_VERSION}/layers/${mapId}/${layerFile}`;
    return fetchArrayBuffer(url, 'Failed to fetch layer data');
}

/**
 * Fetch translations.
 */
async function fetchTranslations(locale = 'en') {
    const url = `${API_BASE}/locales/${locale}/translation.json`;
    return fetchJson(url, 'Failed to fetch translations');
}