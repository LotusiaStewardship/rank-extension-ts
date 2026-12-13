import { defineConfig } from 'wxt'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import svgLoader from 'vite-svg-loader'
import tailwindcss from '@tailwindcss/vite'
// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  webExt: {
    binaries: {
      chrome: '/Applications/Chromium.app/Contents/MacOS/Chromium',
      safari: '/Applications/Safari.app/Contents/MacOS/Safari',
    },
  },
  manifestVersion: 3,
  manifest: {
    name: 'Lotusia',
    description:
      'Your RANK votes and reveals on X. A wallet-based reputation layer for social media with no public ranks.',
    // version and version_name come from package.json: WXT simplifies the version
    // to dot-separated integers for `version` and keeps the full string, prerelease
    // suffix included, as `version_name` on Chrome (Firefox drops `version_name`).
    host_permissions: [
      '*://rank.lotusia.org/api/v1/*',
      '*://chronik.lotusia.org/*',
    ],
    permissions: ['storage'],
    // Dashboard-extension protocol (ADR-0011): these origins may open the
    // authenticated chrome.runtime channel to this extension. Presence
    // discovery (hello / hello-ack) rides postMessage through the
    // dashboard-origin content script instead; connect-acks and heartbeats
    // only ever leave through the authenticated channel below.
    externally_connectable: {
      matches: [
        // The production dashboard origin.
        'https://web.lotusia.org/*',
      ],
    },
  },
  vite: () => ({
    build: {
      commonjsOptions: {
        strictRequires: true,
        //ignoreDynamicRequires: true,
        //transformMixedEsModules: true,
      },
      // The shadow stylesheet references the bundled fonts through relative
      // paths precisely so Vite processes them (DEV-649): its CSS is injected
      // as text on the x.com document, where a root-absolute /fonts/ URL would
      // resolve against x.com instead of the extension. Inlining the woff2
      // files as data URIs in the built CSS chunk needs no extension id and no
      // web_accessible_resources entry, and x.com's CSP allows `data:` in
      // `font-src`. Returning `undefined` for every non-font asset keeps the
      // default inline limit, so nothing else changes shape.
      assetsInlineLimit(filePath, content) {
        return filePath.endsWith('.woff2') && content.byteLength < 1024 * 1024
          ? true
          : undefined
      },
    },
    plugins: [
      tailwindcss(),
      svgLoader({
        defaultImport: 'raw',
        svgo: false,
      }),
      nodePolyfills({
        exclude: ['assert'],
        globals: {
          Buffer: true,
        },
        protocolImports: false,
      }),
      {
        // WXT 0.21 imports every entrypoint through a Vite module runner that can only
        // execute ESM and node builtins, and the polyfills' alias used to send `assert`
        // to the CJS npm package, which died on its bare `require`. Excluding `assert`
        // from the alias lets that runner externalize the node builtin natively, and
        // this hook hands every other environment (the browser build and dev server)
        // the same npm polyfill the alias used to provide. Vite's dev alias plugin runs
        // before user plugins, so this must be a plain resolve hook, not `enforce: pre`.
        name: 'assert-polyfill-for-browser',
        resolveId(source) {
          if (source === 'assert' && this.environment?.name !== 'inline') {
            return this.resolve('assert/build/assert.js', undefined, {
              skipSelf: true,
            })
          }
        },
      },
    ],
  }),
})
