/**
 * Layer Renderer - Parses the combined binary layer file and renders POI /
 * heatmap layers.
 *
 * Data model (verified against the live API):
 *   URL : /api/versions/v2/layers/{map}/cb_{version.layer}.bin
 *   One file; each config layer is a slice [offset, offset+binsize].
 *   POI     (type 'poi')     : 4 bytes/entry  -> int16 x, int16 y   (pixels 0..dim)
 *   Heatmap (type 'heatmap') : 5 bytes/entry  -> int16 x, int16 y, uint8 weight
 */
const DEFAULT_MAX_MARKERS = 6000;
const DEFAULT_MARKER_RADIUS = 3;
const DEFAULT_MARKER_COLOR = '#533483';
const POI_STRIDE = 4;
const HEATMAP_STRIDE = 5;

// Game-relevant SVG glyphs keyed by the config's layer.icon value. fill uses
// currentColor so each marker is tinted by its layer color (set inline).
const POI_ICONS = {
    car: '<svg viewBox="0 0 24 24"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg>',
    anchor: '<svg viewBox="0 0 24 24"><path d="M17 15l1.55 1.55c-.96 1.69-3.66 3.61-6.55 3.95V10.83c1.16-.41 2-1.52 2-2.83 0-1.66-1.34-3-3-3S8 6.34 8 8c0 1.31.84 2.42 2 2.83v9.67c-2.89-.34-5.59-2.26-6.55-3.95L5 15l-4-3v9l1.23-1.23C3.97 21.27 7.22 23 11 23h2c3.78 0 7.03-1.73 8.77-4.23L23 21v-9l-4 3zM12 5c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1z"/></svg>',
    warning: '<svg viewBox="0 0 24 24"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></svg>',
};
const POI_FALLBACK = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>';

// Color overrides keyed by layer id; heatmap layers forced red.
const COLOR_OVERRIDES = { garages: '#3fae5a' };
const HEATMAP_COLOR = '#e23b3b';

class LayerRenderer {
    constructor(mapViewer) {
        this.mapViewer = mapViewer;
        this.layerGroups = new Map(); // id -> { group, type, visible }
        this._heatmap = []; // [{ marker, base }] for zoom-scaled radii

        // Heatmap dots scale with zoom. map-viewer's zoom handler runs first
        // (attached earlier) and sets --poi-icon-size, which we read here.
        this.mapViewer.map.on('zoomend', () => this._scaleHeatmap());
    }

    /**
     * Remove every rendered layer group from the map.
     */
    clearAll() {
        this.layerGroups.forEach(({ group }) => this.mapViewer.map.removeLayer(group));
        this.layerGroups.clear();
        this._heatmap = [];
    }

    _iconScale() {
        const size = parseFloat(this.mapViewer.map.getContainer().style.getPropertyValue('--poi-icon-size'));
        return Number.isFinite(size) ? size / 24 : 1;
    }

    _scaleHeatmap() {
        if (this._heatmap.length === 0) return;

        const factor = this._iconScale();
        this._heatmap.forEach(({ marker, base }) => marker.setRadius(Math.max(1, base * factor)));
    }

    /**
     * Show/hide a single layer group by id.
     */
    toggleLayer(id, visible) {
        const entry = this.layerGroups.get(id);

        if (!entry) return;

        entry.visible = visible;

        if (visible) entry.group.addTo(this.mapViewer.map);
        else this.mapViewer.map.removeLayer(entry.group);
    }

    /**
     * Fetch the combined bin once and render every layer in the map config.
     * Returns metadata for the UI: [{ id, name, color, count, type, visible }].
     */
    async loadMapLayers(mapId, mapConfig) {
        this.clearAll();

        const layers = (mapConfig && mapConfig.layers) || [];
        const layerVersion = mapConfig.version && mapConfig.version.layer;

        if (layers.length === 0 || !layerVersion) return [];

        const buffer = await fetchLayerData(mapId, `cb_${layerVersion}.bin`);
        const view = new DataView(buffer);

        const meta = layers.map((layer) => this._renderLayer(view, buffer.byteLength, layer));
        this._scaleHeatmap();
        return meta;
    }

    _layerColor(layer) {
        if (COLOR_OVERRIDES[layer.id]) return COLOR_OVERRIDES[layer.id];
        if (layer.type === 'heatmap') return HEATMAP_COLOR;
        return this._rgbaToCss(layer.rgba, DEFAULT_MARKER_COLOR);
    }

    _renderLayer(view, byteLength, layer) {
        const color = this._layerColor(layer);
        const isHeatmap = layer.type === 'heatmap';
        const positions = isHeatmap
            ? this._parseHeatmap(view, byteLength, layer)
            : this._parsePoi(view, byteLength, layer);

        const sampled = this._samplePositions(positions, DEFAULT_MAX_MARKERS);
        const group = L.layerGroup();
        const markers = sampled.map((p) => this._markerFor(p, color, isHeatmap, layer.icon));

        markers.forEach((m) => m.addTo(group));

        if (isHeatmap) {
            this._heatmap = markers.map((m) => ({ marker: m, base: m.getRadius() }));
        }

        // POI layers visible by default; heatmap hidden (toggle on demand).
        const visible = !isHeatmap;
        if (visible) group.addTo(this.mapViewer.map);

        this.layerGroups.set(layer.id, { group, type: layer.type, visible });

        return {
            id: layer.id,
            name: layer.name || layer.id,
            color,
            icon: layer.icon,
            count: positions.length,
            type: layer.type,
            visible,
        };
    }

    _parsePoi(view, byteLength, layer) {
        const positions = [];
        const end = Math.min(layer.offset + layer.binsize, byteLength);

        for (let o = layer.offset; o + POI_STRIDE <= end; o += POI_STRIDE) {
            const x = view.getInt16(o, true);
            const y = view.getInt16(o + 2, true);
            positions.push(this.mapViewer.px2ll(x, y));
        }

        return positions;
    }

    _parseHeatmap(view, byteLength, layer) {
        const positions = [];
        const end = Math.min(layer.offset + layer.binsize, byteLength);

        for (let o = layer.offset; o + HEATMAP_STRIDE <= end; o += HEATMAP_STRIDE) {
            const x = view.getInt16(o, true);
            const y = view.getInt16(o + 2, true);
            const weight = view.getUint8(o + 4);
            const ll = this.mapViewer.px2ll(x, y);
            ll.weight = weight;
            positions.push(ll);
        }

        return positions;
    }

    _markerFor(latlng, color, isHeatmap, iconType) {
        if (isHeatmap) {
            return L.circleMarker(latlng, {
                radius: 10 + Math.min(latlng.weight || 1, 8) * 2,
                color,
                fillColor: color,
                fillOpacity: 0.3,
                weight: 0,
                interactive: false,
            });
        }

        // POI: a CSS-scalable SVG glyph tinted with the layer color. Size comes
        // from the --poi-icon-size CSS var (iconSize:null), so zoom scaling and
        // centering are handled entirely in CSS.
        return L.marker(latlng, {
            icon: L.divIcon({
                className: `poi-icon poi-${iconType || 'default'}`,
                html: `<span style="color:${color}">${POI_ICONS[iconType] || POI_FALLBACK}</span>`,
                iconSize: null,
            }),
            interactive: false,
            keyboard: false,
        });
    }

    _rgbaToCss(arr, fallback) {
        if (!arr || arr.length < 3) return fallback;
        const a = arr.length >= 4 ? arr[3] : 1;
        return `rgba(${arr[0]}, ${arr[1]}, ${arr[2]}, ${a})`;
    }

    _samplePositions(positions, maxCount) {
        if (positions.length <= maxCount) return positions;

        const step = Math.ceil(positions.length / maxCount);
        const sampled = [];

        for (let index = 0; index < positions.length; index += step) {
            sampled.push(positions[index]);
        }

        return sampled;
    }
}
