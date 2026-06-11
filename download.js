const fs = require('fs');
const path = require('path');
const https = require('https');

const MAPS = ['erangel', 'miramar', 'savage', 'vikendi'];
const BASE_URL = 'https://api-v3.pubgmap.io';

function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        const dir = path.dirname(dest);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        
        const file = fs.createWriteStream(dest);
        https.get(url, response => {
            if (response.statusCode !== 200) {
                reject(`Failed to get '${url}' (${response.statusCode})`);
                return;
            }
            response.pipe(file);
            file.on('finish', () => {
                file.close(resolve);
            });
        }).on('error', err => {
            fs.unlink(dest, () => {});
            reject(err);
        });
    });
}

async function run() {
    console.log('Downloading translations...');
    await downloadFile(`${BASE_URL}/locales/en/translation.json`, 'api/locales/en/translation.json');
    
    for (const map of MAPS) {
        console.log(`Downloading config for ${map}...`);
        const configUrl = `${BASE_URL}/mapdata/versions/v2/maps/${map}.json`;
        const configDest = `api/versions/v2/maps/${map}.json`;
        await downloadFile(configUrl, configDest);
        
        // Read config to get layer version
        const config = JSON.parse(fs.readFileSync(configDest, 'utf8'));
        if (config.version && config.version.layer) {
            const layerFile = `cb_${config.version.layer}.bin`;
            console.log(`Downloading layer data ${layerFile} for ${map}...`);
            const layerUrl = `${BASE_URL}/mapdata/versions/v2/layers/${map}/${layerFile}`;
            await downloadFile(layerUrl, `api/versions/v2/layers/${map}/${layerFile}`);
        }
    }
    console.log('All files downloaded successfully!');
}

run().catch(console.error);
