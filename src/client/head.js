// Runs before the first paint: decides whether the opening sequence plays. It plays once per session, on the home page.
try {
  if (
    location.pathname !== '/' ||
    location.hash ||
    sessionStorage.getItem('splyce.intro') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    document.documentElement.classList.add('ready');
  }
} catch {
  document.documentElement.classList.add('ready');
}
