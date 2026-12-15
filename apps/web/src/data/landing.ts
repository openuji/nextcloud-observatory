import type { LandingPageModel } from '@/templates/LandingPage/LandingPage.types';
import { sampleColumns, sampleRows, sampleItems } from './workshop';

export const samplePage: LandingPageModel = {
  title: 'Community workspace',
  introduction:
    'A small example of composing reusable components into a document.',
  card: {
    title: 'Working together',
    description: 'Find shared spaces and resources for your community.',
  },
  question: {
    title: 'Do I need JavaScript to read this page?',
    answer:
      'No. The document, links, lists, tables and disclosure panels all use native HTML.',
  },
  columns: sampleColumns,
  rows: sampleRows,
  resources: sampleItems,
};
