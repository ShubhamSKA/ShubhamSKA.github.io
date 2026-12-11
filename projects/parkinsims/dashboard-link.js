// Loaded first inside the phone dashboard. On the real glove the dashboard's fetch('/api/...') calls go over
// Wi-Fi to the sensor board at 192.168.4.1; here they go to the simulated sensor board in the page that holds
// this frame. Everything else about the dashboard runs as it was written. If the board is still starting up,
// or the page is opened on its own, the request fails the way a dropped connection would, and the dashboard
// shows itself as disconnected.
(function () {
  var realFetch = window.fetch.bind(window);

  function board() {
    try {
      return window.parent !== window && window.parent.ParkinSimsDemo ? window.parent.ParkinSimsDemo.boards : null;
    } catch (e) {
      return null;
    }
  }

  window.fetch = function (input, init) {
    var url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (url.origin !== location.origin || url.pathname.indexOf("/api/") !== 0) return realFetch(input, init);
    init = init || {};
    var method = (init.method || "GET").toUpperCase();
    var body = init.body ? String(init.body) : "";
    var signal = init.signal;

    return new Promise(function (resolve, reject) {
      // A short, uneven delay, like a request over a phone's Wi-Fi.
      var timer = setTimeout(function () {
        var b = board();
        var reply = b ? b.request(method, url.pathname, body) : null;
        if (!reply) {
          reject(new TypeError("Failed to fetch"));
          return;
        }
        resolve(new Response(reply.status === 204 ? null : reply.body, {
          status: reply.status,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
        }));
      }, 30 + Math.random() * 50);
      if (signal) {
        signal.addEventListener("abort", function () {
          clearTimeout(timer);
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      }
    });
  };
})();
