import type { TableColumn, TableRow } from '@/components/Table/Table.types';
import type { ListItem } from '@/components/List/List.types';

export interface LandingPageModel {
  title: string;
  introduction: string;
  card: { title: string; description: string };
  question: { title: string; answer: string };
  columns: TableColumn[];
  rows: TableRow[];
  resources: ListItem[];
}
