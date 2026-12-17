// Deployment configuration for the static frontend.
// Local development: leave empty so API calls use the same origin (http://127.0.0.1:7331).
// Hosted frontend (e.g. Vercel): set this to the deployed backend URL, without a trailing slash,
// for example: window.TRACE_API_BASE = 'https://trace-backend.onrender.com';
(function () {
  // Hosted frontend (Vercel) talks to the deployed Render backend.
  // Local development (127.0.0.1 / localhost) stays same-origin against the local server.
  var isHostedFrontend = /\.vercel\.app$/.test(window.location.hostname);
  window.TRACE_API_BASE = isHostedFrontend ? 'https://trace-code-debugger.onrender.com' : '';
})();
