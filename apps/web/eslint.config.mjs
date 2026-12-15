import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import astro from 'eslint-plugin-astro';
import prettier from 'eslint-config-prettier/flat';

export default defineConfig(
  {
    ignores: [
      'node_modules/**',
      '.astro/**',
      '.artifacts/**',
      '.test-site/**',
      'dist/**',
      'storybook-static/**',
      'test-results/**',
      'playwright-report/**',
      'src/tokens/generated/**',
    ],
  },
  ...tseslint.configs.recommended,
  ...vue.configs['flat/recommended'],
  ...astro.configs.recommended,
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      'vue/multi-word-component-names': 'off',
    },
  },
  prettier,
);
