import type { Meta, StoryObj } from '@storybook/vue3-vite';
import Card from './Card.vue';

const meta = {
  title: 'Components/Card',
  component: Card,
  args: {
    title: 'A shared workspace',
    description: 'Keep your documents and conversations together.',
  },
} satisfies Meta<typeof Card>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Link: Story = {
  args: { href: '#workspace', linkLabel: 'Explore the workspace' },
};
export const LongContent: Story = {
  args: {
    title: 'A descriptive title that can wrap across several lines',
    description:
      'This example includes longer content so you can check spacing and wrapping in narrow page layouts. '.repeat(
        5,
      ),
  },
};
