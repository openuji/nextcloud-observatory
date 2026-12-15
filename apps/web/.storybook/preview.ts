import type { Preview } from '@storybook/vue3-vite';
import { watchEffect, onBeforeUnmount } from 'vue';
import '../src/styles/global.css';

const preview: Preview = {
  tags: ['autodocs'],
  globalTypes: {
    theme: {
      description: 'Document color theme',
      toolbar: {
        title: 'Theme',
        icon: 'circlehollow',
        items: ['light', 'dark'],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  parameters: { layout: 'padded', controls: { expanded: true } },
  decorators: [
    (story, context) => ({
      components: { story },
      setup() {
        const root = document.documentElement;
        const previous = root.getAttribute('data-theme');
        watchEffect(() => {
          root.dataset.theme =
            context.globals.theme === 'dark' ? 'dark' : 'light';
        });
        onBeforeUnmount(() => {
          if (previous === null) root.removeAttribute('data-theme');
          else root.setAttribute('data-theme', previous);
        });
      },
      template: '<story />',
    }),
  ],
};
export default preview;
