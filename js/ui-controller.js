/**
 * UI Controller - Manages sidebar, controls, and user interactions.
 */
const DEFAULT_MAP_ID = 'erangel';

const MAP_EMOJIS = {
    erangel: '🏔',
    miramar: '🏜',
    savage: '🌿',
    vikendi: '❄',
};

class UIController {
    constructor(mapViewer) {
        this.mapViewer = mapViewer;
        this.currentMapId = DEFAULT_MAP_ID;
        this.translations = null;
        this.layerRenderer = null;
        this._onMapSwitch = null;

        this._createMapButtons();
        this._setupControls();
        this._setupCoordinateDisplay();
    }

    _createMapButtons() {
        const container = document.getElementById('map-selector');

        if (!container) return;

        container.replaceChildren();

        Object.keys(MAPS).forEach((mapId, index) => {
            const button = this._createMapButton(mapId, index);
            container.appendChild(button);
        });
    }

    _createMapButton(mapId, index) {
        const config = MAPS[mapId];
        const button = document.createElement('button');

        button.className = `map-btn${index === 0 ? ' active' : ''}`;
        button.dataset.map = mapId;

        const icon = document.createElement('div');
        icon.className = 'map-icon';
        icon.textContent = this._getMapEmoji(mapId);

        const info = document.createElement('div');
        info.className = 'map-info';

        const name = document.createElement('div');
        name.className = 'map-name';
        name.textContent = config.name;

        const status = document.createElement('div');
        status.className = 'map-status';
        status.textContent = mapId === this.currentMapId ? 'Active' : 'Click to view';

        info.append(name, status);
        button.append(icon, info);
        button.addEventListener('click', () => this._onMapSelect(mapId));

        return button;
    }

    _getMapEmoji(mapId) {
        return MAP_EMOJIS[mapId] || '🗺';
    }

    _onMapSelect(mapId) {
        if (mapId === this.currentMapId) return;

        this.currentMapId = mapId;
        this._updateActiveButton(mapId);
        this._loadMap(mapId);

        if (this._onMapSwitch) {
            this._onMapSwitch(mapId);
        }
    }

    _updateActiveButton(mapId) {
        document.querySelectorAll('.map-btn').forEach((button) => {
            const isActive = button.dataset.map === mapId;
            const status = button.querySelector('.map-status');

            button.classList.toggle('active', isActive);

            if (status) {
                status.textContent = isActive ? 'Active' : 'Click to view';
            }
        });
    }

    /**
     * Full per-map load: fetch config, build the map, render named-place pins,
     * load POI layers, and render the toggleable layer list.
     */
    async _loadMap(mapId) {
        const layerInfo = document.getElementById('layer-info');

        if (!layerInfo) return;

        this._setLoadingMessage(layerInfo, 'Loading map data...');

        try {
            const mapConfig = await fetchMapConfig(mapId);

            this.mapViewer.loadMap(mapId, mapConfig);
            this.mapViewer.renderLocations(mapConfig.locations || []);

            const layerMeta = await this.layerRenderer.loadMapLayers(mapId, mapConfig);
            this._renderLayerList(layerInfo, layerMeta);
        } catch (error) {
            console.error('Failed to load map data:', error);
            this._setError(layerInfo, 'Failed to load map data');
        }

        await this._loadTranslations();
    }

    _renderLayerList(container, layerMeta) {
        container.replaceChildren();

        if (!layerMeta || layerMeta.length === 0) {
            this._setEmptyMessage(container, 'No layer data available');
            return;
        }

        layerMeta.forEach((meta) => {
            container.appendChild(this._createLayerToggle(meta));
        });
    }

    _createLayerToggle(meta) {
        const row = document.createElement('label');
        row.className = 'layer-toggle';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = meta.visible;
        checkbox.addEventListener('change', () => {
            this.layerRenderer.toggleLayer(meta.id, checkbox.checked);
        });

        const icon = document.createElement('span');
        icon.className = 'layer-icon';
        icon.style.color = meta.color;
        icon.innerHTML = meta.type === 'heatmap' ? POI_FALLBACK : (POI_ICONS[meta.icon] || POI_FALLBACK);

        const name = document.createElement('span');
        name.className = 'layer-name';
        name.textContent = meta.name;

        const count = document.createElement('span');
        count.className = 'layer-count';
        count.textContent = meta.count.toLocaleString();

        row.append(checkbox, icon, name, count);
        return row;
    }

    _setLoadingMessage(container, message) {
        container.innerHTML = `<span class="loading">${message}</span>`;
    }

    _setError(container, message) {
        container.innerHTML = `<span style="color: #e94560;">${message}</span>`;
    }

    _setEmptyMessage(container, message) {
        const span = document.createElement('span');
        span.style.color = '#a0a0a0';
        span.textContent = message;
        container.appendChild(span);
    }

    async _loadTranslations() {
        try {
            this.translations = await fetchTranslations();
        } catch {
            console.warn('Failed to load translations');
        }
    }

    _setupControls() {
        const gridToggle = document.getElementById('grid-toggle');
        const zoomIn = document.getElementById('zoom-in');
        const zoomOut = document.getElementById('zoom-out');

        if (gridToggle) {
            gridToggle.addEventListener('change', (event) => {
                this.mapViewer.toggleGrid(event.target.checked);
            });
        }

        if (zoomIn) {
            zoomIn.addEventListener('click', () => this.mapViewer.zoomIn());
        }

        if (zoomOut) {
            zoomOut.addEventListener('click', () => this.mapViewer.zoomOut());
        }

        this.mapViewer.onZoomChange((zoom) => {
            const zoomLevel = document.getElementById('zoom-level');

            if (zoomLevel) {
                zoomLevel.textContent = `Zoom: ${zoom}`;
            }
        });
    }

    _setupCoordinateDisplay() {
        this.mapViewer.onMouseMove((latlng) => {
            const display = document.getElementById('coords-display');

            if (!display) return;

            const info = this.mapViewer.coordInfo(latlng);

            if (!info) {
                display.innerHTML = '<span style="color:#a0a0a0;">Move mouse over map</span>';
                return;
            }

            display.innerHTML = `Cell: <span>${info.cell}</span> | X: <span>${info.xm}m</span> | Y: <span>${info.ym}m</span>`;
        });
    }

    onMapSwitch(handler) {
        this._onMapSwitch = handler;
    }

    setLayerRenderer(renderer) {
        this.layerRenderer = renderer;
    }

    switchMapSilent(mapId) {
        this.currentMapId = mapId;
        this._updateActiveButton(mapId);
    }

    async loadLayersForMap(mapId) {
        await this._loadMap(mapId);
    }

    async initFirstMap() {
        await this._loadMap(DEFAULT_MAP_ID);
    }
}