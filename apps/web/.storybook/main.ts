import type { StorybookConfig } from '@storybook/vue3-vite';
import { mergeConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { sharedVite } from '../config/vite.shared.ts';

const config: StorybookConfig = {
  framework: '@storybook/vue3-vite',
  stories: [
    '../src/components/**/*.stories.ts',
    '../src/templates/**/*.stories.ts',
  ],
  addons: ['@storybook/addon-docs'],
  core: { disableTelemetry: true },
  async viteFinal(config) {
    return mergeConfig(mergeConfig(config, sharedVite), { plugins: [vue()] });
  },
};
export default config;
