import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import astro from 'eslint-plugin-astro';
import prettier from 'eslint-config-prettier/flat';

const workshopFiles = ['**/*.stories.*', '**/*.fixtures.*', '**/*.test.*'];
const productionImports = [
  {
    regex:
      '^(?:@storybook(?:/|$)|storybook(?:/|$)|vue-router(?:/|$)|pinia(?:/|$))',
    message:
      'Workshop, router and state-store dependencies stay out of production.',
  },
  {
    regex: '\\.(?:stories|fixtures|test)(?:[./]|$)',
    message:
      'Stories, fixtures and tests cannot enter the production import graph.',
  },
];
const astroImports = {
  regex: '^(?:astro(?:[:/]|$)|@astrojs/)',
  message: 'Reusable UI and DOM behaviors must remain independent of Astro.',
};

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
    files: [
      'src/**/*.{js,mjs,ts,mts,tsx,vue,astro}',
      'tests/site/**/*.{js,mjs,ts,mts,tsx,vue,astro}',
    ],
    ignores: workshopFiles,
    rules: {
      'no-restricted-imports': ['error', { patterns: productionImports }],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'CallExpression[callee.name="require"]',
          message: 'Use statically reviewable ESM imports.',
        },
        {
          selector: 'ImportExpression[source.type!="Literal"]',
          message:
            'Dynamic import targets must be string literals for architecture review.',
        },
        {
          selector: 'TSImportEqualsDeclaration',
          message: 'Use statically reviewable ESM imports.',
        },
        {
          selector:
            'CallExpression[callee.type="MemberExpression"][callee.object.type="MetaProperty"][callee.property.name=/^glob/]',
          message:
            'Glob imports bypass explicit dependency direction and cycle checks; use literal imports.',
        },
      ],
    },
  },
  {
    files: [
      'src/components/**/*.{js,mjs,ts,mts,tsx,vue}',
      'src/templates/**/*.{js,mjs,ts,mts,tsx,vue}',
    ],
    ignores: [...workshopFiles, '**/*.behavior.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'vue',
              importNames: [
                'createApp',
                'createSSRApp',
                'hydrate',
                'render',
                'onMounted',
                'onBeforeMount',
                'watch',
                'watchEffect',
              ],
              message:
                'Production Vue renders at build time; attach DOM behavior through a behavior module.',
            },
          ],
          patterns: [
            ...productionImports,
            astroImports,
            {
              regex: '^(?:@vue/|vue/)',
              message: 'Do not bypass the public Vue SSR API.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'navigator',
        'localStorage',
        'sessionStorage',
        'fetch',
      ],
    },
  },
  {
    files: ['src/**/*.behavior.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...productionImports,
            astroImports,
            {
              regex: '^(?:vue(?:/|$)|@vue/)',
              message: 'DOM behavior is framework-independent.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      'vue/multi-word-component-names': 'off',
    },
  },
  prettier,
);
