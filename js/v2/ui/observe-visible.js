// Visual work follows both the panel and the document that contains it.
export function observeVisible(element, onChange) {
  let intersects = !window.IntersectionObserver;
  let visible;
  function sync() {
    const next = intersects && element.isConnected && !document.hidden;
    if (next === visible) return;
    visible = next;
    onChange(next);
  }
  const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
    intersects = entries[entries.length - 1].isIntersecting;
    sync();
  });
  observer?.observe(element);
  document.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    observer?.disconnect();
    document.removeEventListener("visibilitychange", sync);
    if (visible) onChange(false);
  };
}
