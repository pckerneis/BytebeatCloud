// Runs the code of a post to compute its samples. Kept apart from the document below so that
// unit tests can run it.
export const AUDIO_SANDBOX_SCRIPT = `
function renderSamples(options) {
  var mathParams = Object.getOwnPropertyNames(Math);
  var mathValues = mathParams.map(function (k) { return Math[k]; });
  var params = mathParams.concat(['int', 'window', 'SR', 'TAU', 't']);
  var values = mathValues.concat([Math.floor, globalThis, options.sampleRate, Math.PI * 2]);
  var body = 'return 0,\\n' + (options.expression || 0) + ';';
  var fn = Function.apply(null, params.concat(body));
  fn = fn.bind.apply(fn, [globalThis].concat(values));

  var totalSamples = Math.floor(options.sampleRate * options.duration);
  var left = new Float32Array(totalSamples);
  var right = new Float32Array(totalSamples);
  var isFloat = options.mode === 'float';
  var offset = options.mode === 'uint8' ? 0 : 128;

  function toSample(value) {
    if (isFloat) return Math.max(-1, Math.min(1, Number(value) || 0));
    return ((((value | 0) + offset) & 0xff) - 128) / 128;
  }

  for (var i = 0; i < totalSamples; i++) {
    var result = fn(i);
    var isStereo = Array.isArray(result);
    left[i] = toSample(isStereo ? result[0] : result);
    right[i] = isStereo ? toSample(result[1]) : left[i];
  }

  return { left: left, right: right };
}
`;

// HTML document of the iframe that renders audio exports, injected via srcdoc. The code of a
// post is written by its author, so it must not run in the page of the person who exports it.
// Like the textmode sandbox, it must be rendered with sandbox="allow-scripts" (no
// allow-same-origin): it has no access to the page, its storage or the network.
export const AUDIO_SANDBOX_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; base-uri 'none'; form-action 'none';">
</head>
<body>
<script>
(function () {
  ${AUDIO_SANDBOX_SCRIPT}
  window.addEventListener('message', function (event) {
    if (event.source !== parent) return;
    try {
      var samples = renderSamples(event.data);
      parent.postMessage(samples, '*', [samples.left.buffer, samples.right.buffer]);
    } catch (e) {
      parent.postMessage({ error: String((e && e.message) || e) }, '*');
    }
  });
})();
</script>
</body>
</html>`;
