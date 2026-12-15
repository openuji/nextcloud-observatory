import type { Meta, StoryObj } from '@storybook/vue3-vite';
import Accordion from './Accordion.vue';

const meta = {
  title: 'Components/Accordion',
  component: Accordion,
  args: { title: 'How is this content rendered?', open: false },
  render: (args) => ({
    components: { Accordion },
    setup: () => ({ args }),
    template:
      '<Accordion v-bind="args"><p>All content is delivered as HTML. Open and close this panel using native browser controls.</p></Accordion>',
  }),
} satisfies Meta<typeof Accordion>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Closed: Story = {};
export const Open: Story = { args: { open: true } };
export const Multiple: Story = {
  render: () => ({
    components: { Accordion },
    template:
      '<section aria-label="Common questions"><Accordion title="Can panels open independently?" open><p>Yes. Each panel keeps its own native open state.</p></Accordion><Accordion title="What happens with longer content?"><p>Content wraps naturally and expands the document. There is no fixed height, so longer answers remain readable even at larger text sizes.</p></Accordion></section>',
  }),
};
