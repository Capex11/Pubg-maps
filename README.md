# PUBG Interactive Map

A fast, browser-based interactive map viewer for PlayerUnknown's Battlegrounds (PUBG). Built using plain HTML, CSS, JavaScript, and powered by Leaflet. 

![PUBG Map Viewer Screenshot](./screenshot.png)

## 🌟 Features

- **Interactive Maps**: Explore Erangel, Miramar, Sanhok, and Vikendi.
- **High Detail**: Fluid zooming and panning using official map tiles.
- **Tools**: Toggle grid overlays and view real-time mouse coordinates.
- **Fast & Lightweight**: No heavy frontend frameworks required.

## 🚀 Quick Start

You only need Node.js installed to run the local development proxy (which prevents CORS issues with PUBG's APIs).

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the local server:**
   ```bash
   npm start
   ```
   *(Alternatively, Windows users can simply double-click `start.bat`!)*

3. **Open your browser:**
   Navigate to [http://localhost:8080](http://localhost:8080) to view the map.

## 🛠️ Project Structure

- `index.html` - The main application layout.
- `js/` - Core logic for maps (`map-viewer.js`), layers (`layer-renderer.js`), and UI (`ui-controller.js`).
- `css/style.css` - Custom styling for the application.
- `server.js` - Local Node.js server that serves the app and proxies API requests.

Enjoy exploring the battlegrounds! 🏆