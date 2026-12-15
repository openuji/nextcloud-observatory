import type { Meta, StoryObj } from '@storybook/vue3-vite';
import LandingPage from './LandingPage.vue';
import { samplePage } from '@/data/landing';
import { alternatePage } from './LandingPage.fixtures';

const meta = {
  title: 'Templates/LandingPage',
  component: LandingPage,
  args: { page: samplePage },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof LandingPage>;
export default meta;
type Story = StoryObj<typeof meta>;
export const CompletePage: Story = {};
export const AlternateContent: Story = { args: { page: alternatePage } };
