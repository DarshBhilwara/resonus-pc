// Runs inside the webview when RESONUS_SELFTEST is set (see src-tauri/src/lib.rs).
// Results go to the terminal through the `debug_log` command. Development aid.
(function () {
  function log(m) {
    try { window.__TAURI_INTERNALS__.invoke('debug_log', { msg: String(m) }); } catch (e) {}
  }
  function convert(op, params) {
    var base = navigator.userAgent.indexOf('Windows') >= 0 ? 'http://rfs.localhost/' : 'rfs://localhost/';
    var qs = Object.keys(params || {}).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return base + op + (qs ? '?' + qs : '');
  }
  function syncGet(op, params) {
    var x = new XMLHttpRequest();
    x.open('GET', convert(op, params), false);
    x.send();
    return { status: x.status, text: x.responseText };
  }
  function syncPost(op, params, body) {
    var x = new XMLHttpRequest();
    x.open('POST', convert(op, params), false);
    x.send(body);
    return { status: x.status, text: x.responseText };
  }
  // Whatever the app itself complains about while it starts.
  window.addEventListener('error', function (e) { log('window error: ' + e.message + ' @' + e.filename + ':' + e.lineno); });
  window.addEventListener('unhandledrejection', function (e) { log('unhandled rejection: ' + (e.reason && e.reason.stack || e.reason)); });
  ['warn', 'error'].forEach(function (lvl) {
    var orig = console[lvl];
    console[lvl] = function () {
      log('console.' + lvl + ': ' + Array.prototype.slice.call(arguments).map(String).join(' ').slice(0, 400));
      return orig.apply(console, arguments);
    };
  });
  window.addEventListener('load', function () {
    setTimeout(function () {
      var results = [];
      function check(name, cond, extra) {
        results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' ' + extra : ''));
      }
      try {
        log('selftest start, paths=' + JSON.stringify(window.__RESONUS__));
        log('probe: SharedArrayBuffer=' + (typeof SharedArrayBuffer) + ' crossOriginIsolated=' + window.crossOriginIsolated +
          ' opfs=' + !!(navigator.storage && navigator.storage.getDirectory) + ' Worker=' + (typeof Worker) +
          ' secure=' + window.isSecureContext + ' origin=' + location.origin);
        if (navigator.storage && navigator.storage.getDirectory) {
          navigator.storage.getDirectory().then(function (root) {
            return root.getFileHandle('probe.db', { create: true });
          }).then(function (h) {
            log('probe: opfs file handle ok, createSyncAccessHandle=' + (typeof h.createSyncAccessHandle));
          }).catch(function (e) { log('probe: opfs failed: ' + e); });
        }
        var dir = window.__RESONUS__.cacheDir + 'selftest';
        var file = dir + '/a.txt';
        syncGet('rm', { p: dir });
        var r = syncGet('mkdir', { p: dir, intermediates: 1 });
        check('sync mkdir', r.status === 200, JSON.stringify(r));
        r = syncPost('write', { p: file }, 'hello');
        check('sync write', r.status === 200, JSON.stringify(r));
        r = syncGet('stat', { p: file });
        var st = JSON.parse(r.text);
        check('sync stat', st.exists && st.size === 5 && !st.isDir, r.text);
        r = syncPost('write', { p: file, append: 1 }, ' world');
        r = syncGet('stat', { p: file });
        check('sync append', JSON.parse(r.text).size === 11, r.text);
        r = syncGet('list', { p: dir });
        check('sync list', r.text === '["a.txt"]', r.text);
        r = syncGet('stat', { p: dir + '/missing' });
        check('stat missing', JSON.parse(r.text).exists === false, r.text);
        r = syncGet('disk', { p: dir });
        check('disk', JSON.parse(r.text).free > 0, r.text);
        fetch(convert('read', { p: file })).then(function (res) { return res.text(); }).then(function (t) {
          check('async read', t === 'hello world', t);
          return window.__TAURI_INTERNALS__.invoke('fs_download', {
            id: 'st', url: 'https://example.com/', dest: dir + '/dl.html', headers: {},
          });
        }).then(function (d) {
          check('download', d.status === 200, JSON.stringify(d).slice(0, 120));
          var s = JSON.parse(syncGet('stat', { p: dir + '/dl.html' }).text);
          check('download file written', s.exists && s.size > 100, String(s.size));
        }).catch(function (e) {
          check('async/download', false, String(e));
        }).then(function () {
          // SQLite in Rust, through the same commands the expo-sqlite shim uses.
          var inv = window.__TAURI_INTERNALS__.invoke;
          var id;
          return inv('db_open', { name: 't.db', dir: dir }).then(function (i) {
            id = i;
            return inv('db_exec', { id: id, sql: 'PRAGMA journal_mode = WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL, data BLOB);' });
          }).then(function () {
            return inv('db_run', { id: id, sql: 'INSERT INTO t (name, score, data) VALUES (?, ?, ?)', params: ['héllo', 1.5, [1, 2, 3]] });
          }).then(function (r) {
            check('db insert', r.changes === 1 && r.lastInsertRowId === 1, JSON.stringify(r));
            return inv('db_run', { id: id, sql: 'INSERT INTO t (name) VALUES (?)', params: [null] });
          }).then(function () {
            return inv('db_query', { id: id, sql: 'SELECT * FROM t ORDER BY id', params: [], first: false });
          }).then(function (rows) {
            check('db select', rows.length === 2 && rows[0].name === 'héllo' && rows[0].score === 1.5 &&
              JSON.stringify(rows[0].data) === '[1,2,3]' && rows[1].name === null, JSON.stringify(rows));
            return inv('db_query', { id: id, sql: 'SELECT name FROM t WHERE id = ?', params: [1], first: true });
          }).then(function (rows) {
            check('db first', rows.length === 1 && rows[0].name === 'héllo', JSON.stringify(rows));
            return inv('db_exec', { id: id, sql: 'BEGIN' });
          }).then(function () {
            return inv('db_run', { id: id, sql: 'DELETE FROM t', params: [] });
          }).then(function () {
            return inv('db_exec', { id: id, sql: 'ROLLBACK' });
          }).then(function () {
            return inv('db_query', { id: id, sql: 'SELECT COUNT(*) AS n FROM t', params: [], first: true });
          }).then(function (rows) {
            check('db rollback', rows[0].n === 2, JSON.stringify(rows));
            return inv('db_run', { id: id, sql: 'BAD SQL', params: [] }).then(function () {
              check('db error reported', false, 'no error');
            }, function (e) { check('db error reported', /syntax|BAD/i.test(String(e)), String(e)); });
          }).then(function () { return inv('db_close', { id: id }); })
            .catch(function (e) { check('db', false, String(e)); });
        }).then(function () {
          // Cross-origin without CORS headers: must work through the HTTP plugin.
          return fetch('https://example.com/').then(function (r) { return r.text().then(function (t) {
            check('fetch https (no CORS)', r.status === 200 && t.indexOf('Example Domain') >= 0, 'status ' + r.status);
          }); }).catch(function (e) { check('fetch https (no CORS)', false, String(e)); });
        }).then(function () {
          return fetch('http://127.0.0.1:8766/ping', { headers: { 'x-test': '1' } }).then(function (r) { return r.text().then(function (t) {
            check('fetch http lan-style + header', r.status === 200 && t.indexOf('pong') >= 0, 'status ' + r.status + ' ' + t.slice(0, 40));
          }); }).catch(function (e) { check('fetch http lan-style', false, String(e)); });
        }).then(function () {
          syncGet('rm', { p: dir });
          check('rm', JSON.parse(syncGet('stat', { p: dir }).text).exists === false);
          results.forEach(log);
          log('selftest done');
        });
      } catch (e) {
        results.forEach(log);
        log('selftest threw: ' + e);
      }
    }, 800);
  });
})();
