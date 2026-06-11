/**
 * PUBG Interactive Map - Application Entry Point
 */
(function initApp() {
    'use strict';

    const DEFAULT_MAP_ID = 'erangel';

    let mapViewer = null;
    let layerRenderer = null;
    let uiController = null;

    function setLoading(active, message = 'Loading map tiles...') {
        const loading = document.getElementById('map-loading');

        if (!loading) return;

        loading.classList.toggle('active', active);

        if (active) {
            loading.innerHTML = `
                <div class="spinner"></div>
                <p>${message}</p>
            `;
        }
    }

    function showLoadError(error) {
        const loading = document.getElementById('map-loading');

        if (!loading) return;

        loading.innerHTML = `
            <div style="color: #e94560; font-size: 24px;">⚠</div>
            <p style="color: #e94560;">Failed to load map</p>
            <p style="font-size: 11px; margin-top: 8px;">${error.message}</p>
        `;
        loading.classList.add('active');
    }

    async function loadInitialLayers() {
        try {
            await uiController.loadLayersForMap(DEFAULT_MAP_ID);
        } catch (error) {
            console.warn('Layer data unavailable (map tiles still work):', error);
        }
    }

    async function init() {
        try {
            setLoading(true);

            mapViewer = new MapViewer('map');
            layerRenderer = new LayerRenderer(mapViewer);
            uiController = new UIController(mapViewer);
            uiController.setLayerRenderer(layerRenderer);

            mapViewer.onMapReady = () => setLoading(false);

            uiController.switchMapSilent(DEFAULT_MAP_ID);
            await loadInitialLayers();

            console.log('PUBG Interactive Map initialized successfully');
            console.log(`Available maps: ${Object.keys(MAPS).join(', ')}`);
        } catch (error) {
            console.error('Failed to initialize application:', error);
            showLoadError(error);
        }
    }

    if (document.readyState === 'complete') {
        init();
    } else {
        window.addEventListener('load', init);
    }
})();