import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';

const isWatch = process.argv.includes('--watch');
const isFirefox = process.argv.includes('--firefox');
const outputDir = isFirefox ? 'dist-firefox' : 'dist';

// Ensure output directory exists
if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true });
}

// Build background script
const backgroundBuildOptions = {
  entryPoints: ['src/background.ts'],
  bundle: true,
  outfile: `${outputDir}/background.js`,
  format: 'esm',
  target: 'esnext',
  platform: 'browser',
  sourcemap: true,
  minify: false,
};

// Build content script (IIFE format for content scripts)
const contentBuildOptions = {
  entryPoints: ['src/content.ts'],
  bundle: true,
  outfile: `${outputDir}/content.js`,
  format: 'iife',
  target: 'esnext',
  platform: 'browser',
  sourcemap: true,
  minify: false,
};

const dashboardBuildOptions = {
  ...contentBuildOptions,
  entryPoints: ['src/dashboard.js'],
  outfile: `${outputDir}/dashboard.js`,
};

// Copy static files
function copyStatic() {
  const staticFiles = [
    'dashboard.html',
    'popup.html',
    'popup.js',
    'options.html',
    'options.js',
  ];
  for (const file of staticFiles) {
    copyFileSync(`src/${file}`, `${outputDir}/${file}`);
    console.log(`✓ Copied ${file}`);
  }

  if (isFirefox) {
    const manifest = JSON.parse(readFileSync('src/manifest.json', 'utf8'));
    manifest.permissions = manifest.permissions.filter((permission) => permission !== 'sidePanel');
    manifest.background = { scripts: ['background.js'], type: 'module' };
    manifest.sidebar_action = {
      default_title: manifest.name,
      default_panel: 'dashboard.html?surface=sidepanel',
      default_icon: manifest.action.default_icon,
      open_at_install: false,
    };
    manifest.browser_specific_settings = {
      gecko: {
        id: 'nutube@skulltrail',
        data_collection_permissions: { required: ['none'] },
      },
    };
    delete manifest.side_panel;
    writeFileSync(`${outputDir}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log('✓ Generated Firefox manifest.json');
  } else {
    copyFileSync('src/manifest.json', `${outputDir}/manifest.json`);
    console.log('✓ Copied manifest.json');
  }

  // Copy icons from assets to output directory
  if (!existsSync(`${outputDir}/icons`)) {
    mkdirSync(`${outputDir}/icons`, { recursive: true });
  }
  const icons = readdirSync('assets/icons');
  for (const icon of icons) {
    copyFileSync(`assets/icons/${icon}`, `${outputDir}/icons/${icon}`);
  }
  console.log(`✓ Copied ${icons.length} icons`);
}

async function build() {
  try {
    if (isWatch) {
      const bgCtx = await esbuild.context(backgroundBuildOptions);
      const contentCtx = await esbuild.context(contentBuildOptions);
      const dashboardCtx = await esbuild.context(dashboardBuildOptions);
      await Promise.all([bgCtx.watch(), contentCtx.watch(), dashboardCtx.watch()]);
      console.log('👀 Watching for changes...');
      copyStatic();
    } else {
      await Promise.all([
        esbuild.build(backgroundBuildOptions),
        esbuild.build(contentBuildOptions),
        esbuild.build(dashboardBuildOptions),
      ]);
      console.log('✓ Built background.js');
      console.log('✓ Built content.js');
      console.log('✓ Built dashboard.js');
      copyStatic();
      console.log(`✓ Build complete! Load ${outputDir}/ as an unpacked extension.`);
    }
  } catch (error) {
    console.error('Build failed:', error);
    process.exit(1);
  }
}

build();
