import { samplePage } from '@/data/landing';
import type { LandingPageModel } from './LandingPage.types';

export const alternatePage: LandingPageModel = {
  ...samplePage,
  title: 'Start a new workspace',
  introduction: 'An alternate view model with empty collections.',
  card: {
    title: 'Make room for your community',
    description: 'Replace these values with the content for your next page.',
  },
  rows: [],
  resources: [],
};
