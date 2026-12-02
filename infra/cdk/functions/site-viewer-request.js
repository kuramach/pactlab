// pactlab.ai viewer request (CloudFront Functions, JS runtime 2.0). The stack prepends
// `var LOCALES = {...};` from the site build's /locales.json (T-171).
//
// 1. Language: a first visit to an entry or section-root page with no language prefix is sent
//    (302, path and query kept) to the visitor's language — the one chosen in the switcher
//    (cookie), which always wins, otherwise the one for CloudFront-Viewer-Country. Prefixed
//    URLs, deeper pages, unpublished languages and English never redirect: no loops, and no
//    language becomes canonical by accident (hreflang decides indexing).
// 2. Moved pages (T-214b): an old address (/how-it-works, /trust, /pilot, /about/vision, in every
//    language) answers a permanent 301 to where the page lives now, query kept. This runs first,
//    so a moved entry page can still be sent on to the visitor's language afterwards.
// 3. Directory index: /product and /product/ both serve /product/index.html.

function movedPage(request) {
  var moved = LOCALES.redirects;
  if (!moved) return null;
  var uri = request.uri;
  var path = uri.length > 1 ? uri.replace(/\/+$/, '') : uri;
  if (!Object.prototype.hasOwnProperty.call(moved, path)) return null;
  return {
    statusCode: 301,
    statusDescription: 'Moved Permanently',
    headers: {
      location: { value: moved[path] + queryString(request.querystring) },
      'cache-control': { value: 'public, max-age=86400' },
    },
  };
}

function localeRedirect(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  var uri = request.uri;
  var first = uri.split('/')[1];
  if (LOCALES.prefixes.indexOf(first) !== -1) return null;
  var path = uri.length > 1 ? uri.replace(/\/+$/, '') : uri;
  if (LOCALES.entryPaths.indexOf(path) === -1) return null;

  var target;
  var chosen = request.cookies && request.cookies[LOCALES.cookie];
  if (chosen) {
    target = chosen.value;
  } else {
    var country = request.headers['cloudfront-viewer-country'];
    target = country ? LOCALES.countries[country.value.toUpperCase()] : undefined;
  }
  if (!target || LOCALES.published.indexOf(target) === -1) return null;

  return {
    statusCode: 302,
    statusDescription: 'Found',
    headers: {
      location: { value: '/' + target + (path === '/' ? '/' : path + '/') + queryString(request.querystring) },
      'cache-control': { value: 'private, no-store' },
    },
  };
}

function queryString(querystring) {
  var parts = [];
  for (var name in querystring) {
    var entry = querystring[name];
    var values = entry.multiValue ? entry.multiValue : [entry];
    for (var i = 0; i < values.length; i++) parts.push(values[i].value === '' ? name : name + '=' + values[i].value);
  }
  return parts.length ? '?' + parts.join('&') : '';
}

function handler(event) {
  var request = event.request;
  var redirect = movedPage(request) || localeRedirect(request);
  if (redirect) return redirect;
  var uri = request.uri;
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
  } else if (uri.split('/').pop().indexOf('.') === -1) {
    request.uri = uri + '/index.html';
  }
  return request;
}
