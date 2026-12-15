<script setup lang="ts">
import styles from './Table.module.css';
import type { TableCell, TableColumn, TableRow } from './Table.types';

withDefaults(
  defineProps<{
    /** Accessible table name, visible above the column headings. */
    caption: string;
    columns: readonly TableColumn[];
    /** Each row needs a unique, stable id. */
    rows: readonly TableRow[];
    emptyMessage?: string;
    compact?: boolean;
  }>(),
  { emptyMessage: 'No entries yet.', compact: false },
);

defineSlots<{
  cell?(props: {
    row: TableRow;
    column: TableColumn;
    value: TableCell;
  }): unknown;
}>();
</script>

<template>
  <div :class="styles.scroll" role="region" :aria-label="caption" tabindex="0">
    <table :class="[styles.root, compact && styles.compact]">
      <caption :class="styles.caption">
        {{
          caption
        }}
      </caption>
      <thead>
        <tr>
          <th
            v-for="column in columns"
            :key="column.key"
            scope="col"
            :class="column.align === 'end' && styles.end"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id">
          <td
            v-for="column in columns"
            :key="column.key"
            :class="column.align === 'end' && styles.end"
          >
            <slot
              name="cell"
              :row="row"
              :column="column"
              :value="row[column.key]"
              >{{ row[column.key] ?? '—' }}</slot
            >
          </td>
        </tr>
        <tr v-if="rows.length === 0">
          <td :colspan="Math.max(columns.length, 1)" :class="styles.empty">
            {{ emptyMessage }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
