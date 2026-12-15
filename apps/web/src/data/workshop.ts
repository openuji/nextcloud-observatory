import type { TableColumn, TableRow } from '@/components/Table/Table.types';
import type { ListItem } from '@/components/List/List.types';

/** Neutral sample data shared by workshop stories and isolated SSR test fixtures. */
export const sampleColumns: TableColumn[] = [
  { key: 'name', label: 'Workspace' },
  { key: 'region', label: 'Region' },
  { key: 'members', label: 'Members', align: 'end' },
];
export const sampleRows: TableRow[] = [
  {
    id: 'north',
    name: 'Northern Commons',
    region: 'Northern Europe',
    members: 128,
  },
  {
    id: 'river',
    name: 'Riverside Collective',
    region: 'Central Europe',
    members: 64,
  },
  { id: 'open', name: 'Open Workshop', region: 'Online', members: 32 },
];
export const sampleItems: ListItem[] = [
  {
    id: 'documents',
    label: 'Shared documents',
    description: 'Write and review information together.',
  },
  {
    id: 'calendar',
    label: 'Community calendar',
    description: 'Make upcoming events easy to find.',
  },
  {
    id: 'files',
    label: 'File library',
    description: 'Keep useful resources in one place.',
  },
];
