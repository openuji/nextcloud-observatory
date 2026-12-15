import type { Meta, StoryObj } from '@storybook/vue3-vite';
import Table from './Table.vue';
import { sampleColumns, sampleRows } from '@/data/workshop';

const meta = {
  title: 'Components/Table',
  component: Table,
  args: {
    caption: 'Community workspaces',
    columns: sampleColumns,
    rows: sampleRows,
    compact: false,
    emptyMessage: 'No workspaces added yet.',
  },
  parameters: {
    docs: {
      description: {
        component:
          'Semantic, static table with a visible caption, column headers, horizontal overflow, stable row IDs and an optional cell slot. Edit columns and rows in Controls. Sorting and pagination are deliberately left to future requirements.',
      },
    },
  },
} satisfies Meta<typeof Table>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Compact: Story = { args: { compact: true } };
export const Empty: Story = { args: { rows: [] } };
export const LongContent: Story = {
  args: {
    rows: [
      {
        id: 'long',
        name: 'A community workspace with a long descriptive name that wraps in narrow layouts',
        region:
          'An international network of independently operated community spaces',
        members: 1200,
      },
    ],
  },
};
export const CustomCells: Story = {
  render: (args) => ({
    components: { Table },
    setup: () => ({ args }),
    template:
      '<Table v-bind="args"><template #cell="{ row, column, value }"><a v-if="column.key === \'name\'" :href="\'#workspace-\' + row.id">{{ value }}</a><template v-else>{{ value ?? \'—\' }}</template></template></Table>',
  }),
};
