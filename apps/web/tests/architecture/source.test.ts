import { it, expect } from 'vitest';
import { checkSources, sourceViolations } from '../../scripts/check-source.mjs';

it('enforces production and test-site source boundaries', async () => {
  await expect(checkSources()).resolves.toBeGreaterThan(0);
});
it.each([
  ['src/pages/a.astro', '<Component client:load />'],
  ['src/pages/a.astro', '<Component server:defer />'],
  ['src/templates/A/A.vue', "import x from 'astro:assets'"],
  ['src/templates/A/A.vue', "import x from './A.stories'"],
  ['src/components/A/A.vue', "import x from '@/templates/A/A.vue'"],
  ['src/components/A/A.vue', '<button @click="run">Save</button>'],
  ['src/components/A/A.vue', '<div v-html="content" />'],
  ['src/components/A/A.behavior.ts', "import { ref } from 'vue'"],
  ['src/pages/a.ts', 'createApp(App).mount(root)'],
  ['src/components/A/A.module.css', '.a {color: var(--primitive-color-blue)}'],
])('rejects forbidden source %#', (filename, source) => {
  expect(sourceViolations(filename, source).length).toBeGreaterThan(0);
});
