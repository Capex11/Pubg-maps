/**
 * Map Viewer - Leaflet map over the game's flat pixel space (L.CRS.Simple).
 *
 * The map is a flat NxN-pixel image (e.g. 8192x8192), NOT a globe, so we use
 * L.CRS.Simple and convert everything through pixel<->LatLng helpers. Tiles are
 * a standard quadtree (2^z x 2^z, z0 = whole map in one 256px tile). The image
 * is full-resolution at NATIVE_ZOOM = log2(dim / TILE_SIZE).
 */
const TILE_SIZE = 256;
const PX_PER_METRE_DENOM = 1000; // grid.pixelkm is pixels per km

class MapViewer {
    constructor(containerId) {
        this.containerId = containerId;
        this.map = null;
        this.currentTileLayer = null;
        this.currentMapId = null;

        this.dims = [8192, 8192];
        this.nativeZoom = 5;
        this.grid = null;

        this.gridLayer = null;
        this.gridVisible = true;
        this.markerLayer = null;
        this.locationLayer = null;
        this._locationMarkers = [];

        this.onMapReady = null;
        this._mouseMoveHandler = null;
        this._zoomChangeHandler = null;

        this._init();
    }

    _init() {
        this.map = L.map(this.containerId, {
            crs: L.CRS.Simple,
            minZoom: 0,
            maxZoom: 8,
            zoomControl: false,
            attributionControl: true,
            fadeAnimation: true,
            zoomAnimation: true,
            maxBoundsViscosity: 1.0,
        });

        this.markerLayer = L.layerGroup().addTo(this.map);
        this.locationLayer = L.layerGroup().addTo(this.map);
        this.gridLayer = L.layerGroup();

        this.map.on('mousemove', (event) => this._handleMouseMove(event));
        this.map.on('zoomend', () => this._handleZoomChange());
    }

    // --- pixel <-> LatLng (game image coordinates, origin top-left) ----------

    px2ll(x, y) {
        return this.map.unproject([x, y], this.nativeZoom);
    }

    ll2px(latlng) {
        return this.map.project(latlng, this.nativeZoom);
    }

    /**
     * Load a map from its fetched config JSON. Drives tiles, bounds, zoom,
     * grid, and clears any previous map's overlays.
     */
    loadMap(mapId, mapConfig) {
        const bootstrap = MAPS[mapId] || {};
        const dims = mapConfig.dimensions || [8192, 8192];
        const standard = (mapConfig.sources && mapConfig.sources.standard) || {};
        const prefix = standard.prefix;
        const maxNativeTileZoom = (standard.zoom && standard.zoom[1]) || 6;
        const zoomCfg = mapConfig.zoom || { min: 0, max: 8, default: 2 };

        this.currentMapId = mapId;
        this.dims = dims;
        this.grid = mapConfig.grid || null;
        this.nativeZoom = Math.round(Math.log2(dims[0] / TILE_SIZE));

        const bounds = L.latLngBounds(this.px2ll(0, 0), this.px2ll(dims[0], dims[1]));

        this.map.setMinZoom(zoomCfg.min != null ? zoomCfg.min : 0);
        this.map.setMaxZoom(maxNativeTileZoom + 2);

        this._setTileLayer(buildTileUrl(prefix), {
            subdomains: bootstrap.subdomains || ['0', '1', '2', '3'],
            minZoom: zoomCfg.min != null ? zoomCfg.min : 0,
            maxNativeZoom: maxNativeTileZoom,
            maxZoom: maxNativeTileZoom + 2,
            bounds,
        });

        this.map.setMaxBounds(bounds.pad(0.1));
        this.map.fitBounds(bounds);

        this.clearMarkers();
        this.clearLocations();
        this._updatePoiIconSize(this.map.getZoom());

        if (this.gridVisible) {
            this._updateGrid();
            this.gridLayer.addTo(this.map);
        }
    }

    /**
     * World-anchored POI icon size: icons roughly double per zoom-in level,
     * clamped so they never vanish or dominate. Drives all POI glyphs at once
     * via a single CSS variable (no per-marker re-render).
     */
    _updatePoiIconSize(zoom) {
        // Linear with zoom: z3=28 z4=32 z5=36 z6=40 z7=44, clamped. Bigger at
        // mid zooms than the old exponential curve, z7 stays ~44.
        const MIN = 16;
        const MAX = 44;
        const size = Math.max(MIN, Math.min(MAX, 16 + 4 * zoom));

        this.map.getContainer().style.setProperty('--poi-icon-size', `${size}px`);
    }

    _setTileLayer(url, options) {
        if (this.currentTileLayer) {
            this.map.removeLayer(this.currentTileLayer);
        }

        this.currentTileLayer = L.tileLayer(url, {
            tileSize: TILE_SIZE,
            subdomains: options.subdomains,
            minZoom: options.minZoom,
            maxNativeZoom: options.maxNativeZoom,
            maxZoom: options.maxZoom,
            bounds: options.bounds,
            noWrap: true,
        }).addTo(this.map);

        this.currentTileLayer.once('load', () => {
            if (this.onMapReady) this.onMapReady();
        });
    }

    // --- markers (POI layers add to this group via addMarkers) ---------------

    clearMarkers() {
        this.markerLayer.clearLayers();
    }

    addMarker(latlng, options = {}) {
        const marker = this._createMarker(latlng, options);
        marker.addTo(this.markerLayer);
        return marker;
    }

    addMarkers(positions, options = {}) {
        const markers = positions.map((position) => this._createMarker(position, options));
        return L.featureGroup(markers);
    }

    _createMarker(position, options) {
        const marker = L.circleMarker(position, {
            radius: options.radius || 4,
            color: options.color || '#e94560',
            fillColor: options.fillColor || options.color || '#e94560',
            fillOpacity: options.fillOpacity != null ? options.fillOpacity : 0.8,
            weight: options.weight != null ? options.weight : 1,
            opacity: 0.9,
        });

        if (options.title) {
            marker.bindTooltip(options.title, { direction: 'top', offset: [0, -8], className: 'poi-tooltip' });
        }

        return marker;
    }

    // --- named-place location pins -------------------------------------------

    clearLocations() {
        this.locationLayer.clearLayers();
        this._locationMarkers = [];
    }

    renderLocations(locations = []) {
        this.clearLocations();

        locations.forEach((loc) => {
            if (!loc.pos) return;

            const sig = loc.sig || 1;
            const marker = L.marker(this.px2ll(loc.pos[0], loc.pos[1]), {
                icon: L.divIcon({
                    className: `location-label location-sig-${sig}`,
                    html: `<span class="location-dot"></span><span class="location-name">${loc.label || loc.id}</span>`,
                    iconSize: null,
                }),
                interactive: false,
                keyboard: false,
            });

            this._locationMarkers.push({ marker, sig });
        });

        this._applyLocationVisibility(this.map.getZoom());
    }

    _applyLocationVisibility(zoom) {
        this._locationMarkers.forEach(({ marker, sig }) => {
            // sig 3 = major (always), sig 2 = medium, sig 1 = minor (high zoom only)
            const visible = sig >= 3 || (sig === 2 && zoom >= 2) || (sig <= 1 && zoom >= 3);
            const onMap = this.locationLayer.hasLayer(marker);

            if (visible && !onMap) this.locationLayer.addLayer(marker);
            else if (!visible && onMap) this.locationLayer.removeLayer(marker);
        });
    }

    // --- grid (in-game lettered cells, driven by config.grid) ----------------

    toggleGrid(visible) {
        this.gridVisible = visible;

        if (visible) {
            this._updateGrid();
            this.gridLayer.addTo(this.map);
            return;
        }

        this.map.removeLayer(this.gridLayer);
    }

    _rgba(arr, fallback) {
        if (!arr || arr.length < 3) return fallback;
        const a = arr.length >= 4 ? arr[3] : 1;
        return `rgba(${arr[0]}, ${arr[1]}, ${arr[2]}, ${a})`;
    }

    _updateGrid() {
        this.gridLayer.clearLayers();

        if (!this.grid) return;

        const [w, h] = this.dims;
        const pxPerMetre = (this.grid.pixelkm || 1024) / PX_PER_METRE_DENOM;
        const zoom = this.map.getZoom();

        const major = this.grid.major || {};
        const minor = this.grid.minor || {};
        const majorStep = (major.interval || 1000) * pxPerMetre;
        const minorStep = (minor.interval || 100) * pxPerMetre;

        const minorColor = this._rgba(minor.rgba, 'rgba(255,255,255,0.1)');
        const majorColor = this._rgba(major.rgba, 'rgba(0,0,0,0.6)');

        // Minor 100m lines only when zoomed in past the configured threshold.
        if (minorStep > 0 && zoom >= (minor.threshold != null ? minor.threshold : 4)) {
            for (let x = 0; x <= w + 0.5; x += minorStep) {
                this._addGridLine([this.px2ll(x, 0), this.px2ll(x, h)], minorColor, minor.weight || 1);
            }
            for (let y = 0; y <= h + 0.5; y += minorStep) {
                this._addGridLine([this.px2ll(0, y), this.px2ll(w, y)], minorColor, minor.weight || 1);
            }
        }

        // Major 1km lines = in-game cell boundaries.
        for (let x = 0; x <= w + 0.5; x += majorStep) {
            this._addGridLine([this.px2ll(x, 0), this.px2ll(x, h)], majorColor, major.weight || 2);
        }
        for (let y = 0; y <= h + 0.5; y += majorStep) {
            this._addGridLine([this.px2ll(0, y), this.px2ll(w, y)], majorColor, major.weight || 2);
        }

        this._addCellLabels(w, h, majorStep);
    }

    _addCellLabels(w, h, step) {
        const cols = Math.round(w / step);
        const rows = Math.round(h / step);

        // Column letters A.. along the top edge.
        for (let i = 0; i < cols; i++) {
            const cx = (i + 0.5) * step;
            this._addGridLabel(this.px2ll(cx, step * 0.12), String.fromCharCode(65 + i), 'grid-col');
        }

        // Row numbers 1.. down the left edge.
        for (let j = 0; j < rows; j++) {
            const cy = (j + 0.5) * step;
            this._addGridLabel(this.px2ll(step * 0.12, cy), String(j + 1), 'grid-row');
        }
    }

    _addGridLine(points, color, weight) {
        L.polyline(points, { color, weight, opacity: 1, interactive: false }).addTo(this.gridLayer);
    }

    _addGridLabel(latlng, text, extraClass) {
        L.marker(latlng, {
            icon: L.divIcon({
                className: `grid-label ${extraClass}`,
                html: `<span>${text}</span>`,
                iconSize: [24, 16],
                iconAnchor: [12, 8],
            }),
            interactive: false,
            keyboard: false,
        }).addTo(this.gridLayer);
    }

    // --- zoom / misc ----------------------------------------------------------

    /**
     * Convert a LatLng to in-game coordinates: metres on each axis + the
     * lettered cell (e.g. "D3"). Returns null if outside the map.
     */
    coordInfo(latlng) {
        const p = this.ll2px(latlng);
        const [w, h] = this.dims;

        if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) return null;

        const distX = (this.grid && this.grid.distx) || 8000;
        const distY = (this.grid && this.grid.disty) || 8000;
        const cellPx = ((this.grid && this.grid.major && this.grid.major.interval) || 1000)
            * ((this.grid && this.grid.pixelkm) || 1024) / PX_PER_METRE_DENOM;

        const col = Math.min(Math.floor(p.x / cellPx), Math.floor(w / cellPx) - 1);
        const row = Math.min(Math.floor(p.y / cellPx), Math.floor(h / cellPx) - 1);

        return {
            xm: Math.round((p.x / w) * distX),
            ym: Math.round((p.y / h) * distY),
            cell: `${String.fromCharCode(65 + Math.max(col, 0))}${Math.max(row, 0) + 1}`,
        };
    }

    getZoom() {
        return this.map ? this.map.getZoom() : 0;
    }

    setZoom(level) {
        if (this.map) this.map.setZoom(level);
    }

    zoomIn() {
        if (this.map) this.map.zoomIn();
    }

    zoomOut() {
        if (this.map) this.map.zoomOut();
    }

    getCenter() {
        return this.map ? this.map.getCenter() : null;
    }

    onMouseMove(handler) {
        this._mouseMoveHandler = handler;
    }

    onZoomChange(handler) {
        this._zoomChangeHandler = handler;
    }

    destroy() {
        if (!this.map) return;
        this.map.remove();
        this.map = null;
    }

    _handleMouseMove(event) {
        if (this._mouseMoveHandler) this._mouseMoveHandler(event.latlng);
    }

    _handleZoomChange() {
        const zoom = this.map.getZoom();

        if (this._zoomChangeHandler) this._zoomChangeHandler(zoom);
        if (this.gridVisible) this._updateGrid();
        this._applyLocationVisibility(zoom);
        this._updatePoiIconSize(zoom);
    }
}
