import type { Meta, StoryObj } from '@storybook/vue3-vite';
import List from './List.vue';
import { sampleItems } from '@/data/workshop';

const meta = {
  title: 'Components/List',
  component: List,
  args: {
    items: sampleItems,
    ordered: false,
    start: 1,
    emptyMessage: 'No resources added yet.',
  },
  parameters: {
    docs: {
      description: {
        component:
          'Native unordered or ordered lists with optional descriptions and links. Stable item IDs and a typed item slot support later template composition. Empty data renders a short message.',
      },
    },
  },
} satisfies Meta<typeof List>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Unordered: Story = {};
export const Ordered: Story = { args: { ordered: true } };
export const Links: Story = {
  args: {
    items: sampleItems.map((item) => ({ ...item, href: `#${item.id}` })),
  },
};
export const Empty: Story = { args: { items: [] } };
export const LongContent: Story = {
  args: {
    items: [
      {
        id: 'long',
        label:
          'An item with a longer label that should wrap naturally within the available width',
        description:
          'Use descriptions for supporting context. They remain readable when the component is placed inside a narrow card or when browser text is enlarged. '.repeat(
            3,
          ),
      },
    ],
  },
};
export const CustomItems: Story = {
  render: (args) => ({
    components: { List },
    setup: () => ({ args }),
    template:
      '<List v-bind="args"><template #item="{ item }"><strong>{{ item.label }}</strong><p>{{ item.description }}</p></template></List>',
  }),
};
