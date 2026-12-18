// Share one load for related pages. After the first visit, rendering is
// synchronous so a page can immediately focus a character or timeline entry.
export function lazyView(load, render, leave) {
  let feature;
  let pending;
  return {
    prepare() {
      if (feature) return;
      pending ??= load()
        .then(module => {
          feature = module;
        })
        .finally(() => {
          pending = undefined;
        });
      return pending;
    },
    render(page) {
      render(feature, page);
    },
    leave() {
      if (feature) leave?.(feature);
    },
    get loaded() {
      return feature;
    },
  };
}
