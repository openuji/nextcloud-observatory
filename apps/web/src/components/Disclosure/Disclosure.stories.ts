import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref, onMounted, onBeforeUnmount } from 'vue';
import Disclosure from './Disclosure.vue';
import { enhanceDisclosure } from './Disclosure.behavior';

const meta = {
  title: 'Components/Disclosure',
  component: Disclosure,
  args: { title: 'Workspace details', open: false },
  render: (args) => ({
    components: { Disclosure },
    setup: () => ({ args }),
    template:
      '<Disclosure v-bind="args"><p>Native details work with JavaScript disabled.</p><a href="#details">Read workspace details</a></Disclosure>',
  }),
} satisfies Meta<typeof Disclosure>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Enhanced: Story = {
  args: { open: true },
  render: (args) => ({
    components: { Disclosure },
    setup() {
      const container = ref<HTMLElement>();
      const cleanups: (() => void)[] = [];
      onMounted(() =>
        container.value
          ?.querySelectorAll<HTMLDetailsElement>('[data-disclosure]')
          .forEach((root) => cleanups.push(enhanceDisclosure(root))),
      );
      onBeforeUnmount(() => cleanups.forEach((cleanup) => cleanup()));
      return { args, container };
    },
    template:
      '<section ref="container" aria-label="Enhanced disclosure examples"><Disclosure v-bind="args"><p>Focus the link and press Escape to close this panel.</p><a href="#details">Read workspace details</a></Disclosure><Disclosure title="Another workspace" open><a href="#another">Read another workspace</a></Disclosure></section>',
  }),
};
