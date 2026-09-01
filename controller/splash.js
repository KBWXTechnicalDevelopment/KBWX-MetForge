(function () {
  const $ = (id) => document.getElementById(id);
  const image = $('imageLayer');
  const black = $('blackLayer');
  const text = $('textLayer');

  function show(el) { el.classList.add('visible'); }
  function hide(el) { el.classList.remove('visible'); }

  // 1. Image fades in immediately.
  requestAnimationFrame(() => show(image));

  // 2. At the 2-second mark, fade the image out to black.
  setTimeout(() => {
    show(black);
  }, 2000);

  // 3. Once black has faded in (~900ms transition), fade in the legal text.
  setTimeout(() => {
    hide(image);
    show(text);
  }, 2000 + 900);

  // 4. Hold the text on screen for 4 seconds, then fade everything out to the app.
  setTimeout(() => {
    hide(text);
  }, 2000 + 900 + 4000);

  // 5. Once the fade-out finishes, tell the main process to bring up the app.
  setTimeout(() => {
    window.relay.splashDone();
  }, 2000 + 900 + 4000 + 900);
})();
