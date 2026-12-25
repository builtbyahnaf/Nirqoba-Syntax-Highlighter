'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function decodeRgbaPng(buffer) {
  assert.deepEqual([...buffer.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  assert.equal(bitDepth, 8, '8-bit PNG expected');
  assert.equal(colorType, 6, 'RGBA PNG expected');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos];
    pos += 1;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[pos];
      pos += 1;
      const left = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? pixels[(y - 1) * stride + x - bpp] : 0;
      let out;
      if (filter === 0) {
        out = value;
      } else if (filter === 1) {
        out = value + left;
      } else if (filter === 2) {
        out = value + up;
      } else if (filter === 3) {
        out = value + Math.floor((left + up) / 2);
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        out = value + predictor;
      } else {
        throw new Error(`unsupported PNG filter ${filter}`);
      }
      pixels[y * stride + x] = out & 0xff;
    }
  }
  return { width, height, pixels };
}

function cornerAlpha(image, x, y) {
  return image.pixels[(y * image.width + x) * 4 + 3];
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('release metadata points at real project resources', () => {
  assert.equal(pkg.icon, 'icon.png');
  assert.ok(fs.existsSync(path.join(root, pkg.icon)), 'icon.png is missing');

  const icon = fs.readFileSync(path.join(root, pkg.icon));
  assert.deepEqual([...icon.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(icon.readUInt32BE(16), 128, 'icon width');
  assert.equal(icon.readUInt32BE(20), 128, 'icon height');

  assert.equal(pkg.repository.url, 'https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter.git');
  assert.equal(pkg.bugs.url, 'https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter/issues');
  assert.equal(pkg.homepage, 'https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter#readme');
});

test('icon assets render the logo on a transparent background', () => {
  for (const [relativePath, width, height] of [
    ['icon.png', 128, 128],
    ['icons/nirqoba-file.png', 32, 32]
  ]) {
    const image = decodeRgbaPng(fs.readFileSync(path.join(root, relativePath)));
    assert.equal(image.width, width, `${relativePath} width`);
    assert.equal(image.height, height, `${relativePath} height`);
    for (const [x, y] of [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
      [1, 1],
      [width - 2, height - 2]
    ]) {
      assert.equal(cornerAlpha(image, x, y), 0, `${relativePath} (${x}, ${y}) must be transparent`);
    }
    const centerAlpha = cornerAlpha(image, Math.floor(width / 2), Math.floor(height / 2));
    assert.ok(centerAlpha > 0, `${relativePath} center must keep the logo`);
  }
});

test('package and lockfile versions stay in sync', () => {
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(lock.packages[''].dependencies, undefined);
  assert.ok(pkg.scripts['vscode:prepublish']);
  assert.ok(pkg.scripts['test:integration']);
  assert.ok(pkg.scripts.package.includes('--no-dependencies'));
});

test('VSIX excludes development and report files', () => {
  const ignored = read('.vscodeignore')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const pattern of [
    'docs/**',
    'test/**',
    'scripts/**',
    '.github/**',
    '.vscode-test/**',
    'node_modules/**',
    'package-lock.json',
    'ARCHITECTURE.md'
  ]) {
    assert.ok(ignored.includes(pattern), `${pattern} must be excluded from the VSIX`);
  }

  for (const packaged of [
    'icon.png',
    'icons/nirqoba-file.png',
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
    'package.json',
    'language-configuration.json'
  ]) {
    assert.ok(!ignored.includes(packaged), `${packaged} must be packaged`);
  }
});

test('CI runs offline tests, Extension Host tests and package validation', () => {
  const workflow = read('.github/workflows/ci.yml');

  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /push:/);
  for (const required of [
    'actions/checkout@v4',
    'actions/setup-node@v4',
    'npm ci',
    'npm test',
    'xvfb-run -a npm run test:integration',
    'npm run package',
    'unzip -Z1'
  ]) {
    assert.ok(workflow.includes(required), `CI workflow must include ${required}`);
  }

  for (const nodeVersion of ['22', '24']) {
    assert.match(workflow, new RegExp(`- ${nodeVersion}\\b`));
  }

  assert.ok(!/npm publish|vsce publish|VSCE_PAT|NPM_TOKEN/.test(workflow));
});
