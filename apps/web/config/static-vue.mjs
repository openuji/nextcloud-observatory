import vue from '@astrojs/vue';

/** Use the official compiler/SSR renderer without registering a browser renderer. */
export function staticVue() {
  const integration = vue();
  const setup = integration.hooks['astro:config:setup'];
  integration.hooks['astro:config:setup'] = (options) =>
    setup({
      ...options,
      addRenderer(candidate) {
        const renderer = { ...candidate };
        delete renderer.clientEntrypoint;
        options.addRenderer(renderer);
      },
    });
  return integration;
}
