/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-7b16fee0'], (function (workbox) { 'use strict';

  self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    }
  });

  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "49cf9bf148985ddffff847c683369503"
  }, {
    "url": "pwa-512x512.png",
    "revision": "c90d8bc7c5eb6583e03bbdd164833e4d"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ac7a3ab6233b5cee71d2753a9be07e3c"
  }, {
    "url": "index.html",
    "revision": "e1bd5f564bcfbbd712bf8400568d64e7"
  }, {
    "url": "favicon.ico",
    "revision": "0030dc1c94e016f40806e3bd71aed223"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "ce9652909a7181ec27b3b54f4450325f"
  }, {
    "url": "assets/vendor-react-DI_aJjEN.js",
    "revision": null
  }, {
    "url": "assets/vendor-icons-CAhJ7lHP.js",
    "revision": null
  }, {
    "url": "assets/vendor-firebase-BKP-HKGV.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-Dl_DZoUm.js",
    "revision": null
  }, {
    "url": "assets/proLabels-BsWKX_vA.js",
    "revision": null
  }, {
    "url": "assets/index-DiBfg2q3.js",
    "revision": null
  }, {
    "url": "assets/index-Ck1ZXkgD.css",
    "revision": null
  }, {
    "url": "assets/feature-i18n-BQJdwyEN.js",
    "revision": null
  }, {
    "url": "assets/feature-chart-C_q-1QnV.js",
    "revision": null
  }, {
    "url": "assets/feature-ai-DaEr_aJK.js",
    "revision": null
  }, {
    "url": "assets/assetNotes-DK3mMNLz.js",
    "revision": null
  }, {
    "url": "assets/WatchlistScreen-DZXV4XAv.js",
    "revision": null
  }, {
    "url": "assets/TradeJournalPanel-ByxJEqCT.js",
    "revision": null
  }, {
    "url": "assets/SplitChartView-DfWPSpvu.js",
    "revision": null
  }, {
    "url": "assets/ProfileSettingsScreen-CDid4x92.js",
    "revision": null
  }, {
    "url": "assets/ProToolsHubModal-DnMGJv_s.js",
    "revision": null
  }, {
    "url": "assets/PortfolioScreen-mvKd69O9.js",
    "revision": null
  }, {
    "url": "assets/MarketReplayModal-YZNHomKy.js",
    "revision": null
  }, {
    "url": "assets/AuthPage-DsYeuQDG.js",
    "revision": null
  }, {
    "url": "assets/AuthModal-BXabssAY.js",
    "revision": null
  }, {
    "url": "assets/AssetDetailsPage-Cb3GrjXh.js",
    "revision": null
  }, {
    "url": "assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "ce9652909a7181ec27b3b54f4450325f"
  }, {
    "url": "favicon.ico",
    "revision": "0030dc1c94e016f40806e3bd71aed223"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ac7a3ab6233b5cee71d2753a9be07e3c"
  }, {
    "url": "pwa-512x512.png",
    "revision": "c90d8bc7c5eb6583e03bbdd164833e4d"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "49cf9bf148985ddffff847c683369503"
  }, {
    "url": "manifest.webmanifest",
    "revision": "4f93653db31d1a13f343522b6b86280f"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
