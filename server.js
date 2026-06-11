/**
 * PUBG Interactive Map - Development Server
 *
 * Serves the static app and proxies PUBG API/tile requests so the browser can
 * load remote resources without CORS errors.
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8080;
const API_TARGET = {
    hostname: 'api-v3.pubgmap.io',
    prefix: '/mapdata',
};
const TILE_TARGET = {
    hostname: 'tiles0-v2.pubgmap.net',
};

const MIME_TYPES = {
    '.css': 'text/css',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml; charset=utf-8',
};

/**
 * Build HTTPS proxy request options.
 */
function createProxyOptions(req, targetPath) {
    const headers = {
        'User-Agent': req.headers['user-agent'] || 'PUBG-Map-Proxy/1.0',
    };

    if (req.headers.accept) headers.Accept = req.headers.accept;
    if (req.headers['accept-language']) headers['Accept-Language'] = req.headers['accept-language'];
    // Force uncompressed upstream responses. We buffer and forward raw bytes
    // without re-sending Content-Encoding, so requesting gzip would hand the
    // browser gzipped bytes it treats as plain JSON (JSON.parse fails on the
    // gzip magic header). identity keeps the proxy transparent.
    headers['Accept-Encoding'] = 'identity';

    return {
        hostname: API_TARGET.hostname,
        port: 443,
        path: targetPath,
        method: req.method,
        headers,
    };
}

/**
 * Proxy a request to a remote HTTPS host.
 */
function proxyRequest(req, targetHost, targetPath, callback) {
    const options = createProxyOptions(req, targetPath);
    options.hostname = targetHost;

    const proxyReq = https.request(options, (proxyRes) => {
        const chunks = [];

        proxyRes.on('data', (chunk) => chunks.push(chunk));
        proxyReq.on('error', callback);

        proxyRes.on('end', () => {
            callback(null, {
                statusCode: proxyRes.statusCode,
                headers: proxyRes.headers,
                body: Buffer.concat(chunks),
            });
        });
    });

    proxyReq.on('error', callback);
    proxyReq.end();
}

/**
 * Send JSON error responses.
 */
function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(payload));
}

/**
 * Send static file responses.
 */
function sendStatic(res, statusCode, contentType, body) {
    res.writeHead(statusCode, {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
}

/**
 * Send an empty response.
 */
function sendEmpty(res, statusCode, contentType) {
    res.writeHead(statusCode, {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*',
    });
    res.end();
}

/**
 * Handle CORS preflight requests.
 */
function sendCorsPreflight(res) {
    res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
    });
    res.end();
}

/**
 * Convert public /api paths to pubgmap.io API paths.
 */
function getApiPath(pathname) {
    if (pathname.startsWith('/api/versions/')) {
        return pathname.replace(/^\/api/, API_TARGET.prefix);
    }

    if (pathname.startsWith('/api/locales/')) {
        return pathname.replace(/^\/api/, '');
    }

    return pathname.replace(/^\/api/, API_TARGET.prefix);
}

/**
 * Resolve a safe static file path within the project root.
 */
function resolveStaticPath(pathname) {
    let safePathname = pathname;

    try {
        safePathname = decodeURIComponent(safePathname);
    } catch {
        return null;
    }

    if (safePathname === '/' || safePathname === '') {
        safePathname = '/index.html';
    }

    const filePath = path.join(process.cwd(), safePathname);
    const rootPath = path.resolve(process.cwd());
    const resolvedPath = path.resolve(filePath);

    if (resolvedPath !== rootPath && !resolvedPath.startsWith(`${rootPath}${path.sep}`)) {
        return null;
    }

    return filePath;
}

/**
 * Serve a file from disk.
 */
function serveStaticFile(res, filePath) {
    fs.readFile(filePath, (err, data) => {
        if (err) {
            sendStatic(res, 404, 'text/plain; charset=utf-8', 'Not Found');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        sendStatic(res, 200, MIME_TYPES[ext] || 'application/octet-stream', data);
    });
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    if (req.method === 'OPTIONS') {
        sendCorsPreflight(res);
        return;
    }

    if (url.pathname.startsWith('/api/')) {
        const apiPath = getApiPath(url.pathname);
        const targetPath = `${apiPath}${url.search}`;

        console.log(`[PROXY] ${req.method} ${url.pathname} -> https://${API_TARGET.hostname}${targetPath}`);

        proxyRequest(req, API_TARGET.hostname, targetPath, (err, result) => {
            if (err) {
                console.error(`[PROXY] Error: ${err.message}`);
                sendJson(res, 502, {
                    error: 'Proxy error',
                    message: err.message,
                });
                return;
            }

            const responseHeaders = {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type',
                'Content-Type': result.headers['content-type'] || 'application/octet-stream',
                // no-store: never let the browser cache proxied API data. A
                // previously-cached bad response (e.g. gzipped JSON) would
                // otherwise persist for the full max-age and strand maps.
                'Cache-Control': 'no-store',
            };

            if (result.headers['last-modified']) responseHeaders['Last-Modified'] = result.headers['last-modified'];
            if (result.headers.etag) responseHeaders.ETag = result.headers.etag;

            console.log(`[PROXY] Response: ${result.statusCode} (${result.body.length} bytes)`);
            res.writeHead(result.statusCode, responseHeaders);
            res.end(result.body);
        });

        return;
    }

    if (url.pathname.startsWith('/tiles/')) {
        const targetPath = `${url.pathname}${url.search}`;

        console.log(`[TILE] ${req.method} /tiles/* -> https://${TILE_TARGET.hostname}${targetPath}`);

        proxyRequest(req, TILE_TARGET.hostname, targetPath, (err, result) => {
            if (err) {
                console.error(`[TILE] Error: ${err.message}`);
                sendEmpty(res, 502, 'image/png');
                return;
            }

            const responseHeaders = {
                'Access-Control-Allow-Origin': '*',
                'Content-Type': result.headers['content-type'] || 'image/png',
                'Cache-Control': 'public, max-age=86400',
            };

            res.writeHead(result.statusCode, responseHeaders);
            res.end(result.body);
        });

        return;
    }

    const filePath = resolveStaticPath(url.pathname);

    if (!filePath) {
        sendStatic(res, 403, 'text/plain; charset=utf-8', 'Forbidden');
        return;
    }

    serveStaticFile(res, filePath);
});

server.listen(PORT, () => {
    console.log('============================================');
    console.log('  PUBG Interactive Map - Development Server');
    console.log('============================================');
    console.log(`  Server:   http://localhost:${PORT}`);
    console.log(`  API:      http://localhost:${PORT}/api/`);
    console.log('--------------------------------------------');
    console.log('  Press Ctrl+C to stop the server');
    console.log('============================================');
});