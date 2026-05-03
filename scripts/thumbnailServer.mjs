import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.THUMBNAIL_SERVER_PORT ?? 4174);
const MAX_UPLOAD_BYTES = 80 * 1024 * 1024;
const THUMBNAIL_MAX_SIZE = 512;

function sendCors(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-File-Name');
  response.setHeader('Access-Control-Expose-Headers', 'X-Original-Width, X-Original-Height');
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    request.on('data', (chunk) => {
      totalBytes += chunk.length;

      if (totalBytes > MAX_UPLOAD_BYTES) {
        reject(new Error('Image is too large for thumbnail generation'));
        request.destroy();
        return;
      }

      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

function parseSipsDimension(output, key) {
  const match = output.match(new RegExp(`${key}:\\s*(\\d+)`));
  return match ? Number(match[1]) : null;
}

async function getImageSize(inputPath) {
  try {
    const { stdout } = await execFileAsync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', inputPath]);

    return {
      width: parseSipsDimension(stdout, 'pixelWidth'),
      height: parseSipsDimension(stdout, 'pixelHeight'),
    };
  } catch (error) {
    console.warn('Unable to read HEIC dimensions with sips.', error);
    return {
      width: null,
      height: null,
    };
  }
}

async function createHeicThumbnail(buffer, fileName) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'canvas-photo-thumb-'));
  const safeExtension = path.extname(fileName).toLowerCase() || '.heic';
  const inputPath = path.join(workDir, `source${safeExtension}`);
  const outputPath = path.join(workDir, 'thumbnail.jpg');

  try {
    await writeFile(inputPath, buffer);
    const originalSize = await getImageSize(inputPath);

    await execFileAsync('sips', [
      '-s',
      'format',
      'jpeg',
      '-s',
      'formatOptions',
      '95',
      '--resampleHeightWidthMax',
      String(THUMBNAIL_MAX_SIZE),
      inputPath,
      '--out',
      outputPath,
    ]);

    return {
      bytes: await readFile(outputPath),
      originalSize,
    };
  } finally {
    rm(workDir, { recursive: true, force: true }).catch((error) => {
      console.warn(`Unable to clean thumbnail temp directory ${workDir}.`, error);
    });
  }
}

const server = createServer(async (request, response) => {
  sendCors(response);

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method !== 'POST' || request.url !== '/thumbnail') {
    response.writeHead(404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  try {
    const fileName = decodeURIComponent(request.headers['x-file-name'] ?? 'image.heic');
    const body = await readRequestBody(request);
    const thumbnail = await createHeicThumbnail(body, fileName);

    if (thumbnail.originalSize.width) {
      response.setHeader('X-Original-Width', String(thumbnail.originalSize.width));
    }

    if (thumbnail.originalSize.height) {
      response.setHeader('X-Original-Height', String(thumbnail.originalSize.height));
    }

    response.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'no-store',
    });
    response.end(thumbnail.bytes);
  } catch (error) {
    console.warn('Unable to generate HEIC thumbnail.', error);
    response.writeHead(422, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: error.message }));
  }
});

server.on('error', (error) => {
  console.error(`Unable to start thumbnail server on http://127.0.0.1:${PORT}`);
  console.error(error);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Thumbnail server listening on http://127.0.0.1:${PORT}`);
});
