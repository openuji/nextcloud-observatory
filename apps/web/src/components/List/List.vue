<script setup lang="ts">
import styles from './List.module.css';
import type { ListItem } from './List.types';

withDefaults(
  defineProps<{
    items: readonly ListItem[];
    ordered?: boolean;
    start?: number;
    emptyMessage?: string;
  }>(),
  { ordered: false, start: 1, emptyMessage: 'No entries yet.' },
);
defineSlots<{ item?(props: { item: ListItem }): unknown }>();
</script>

<template>
  <p v-if="items.length === 0" :class="styles.empty">{{ emptyMessage }}</p>
  <component
    :is="ordered ? 'ol' : 'ul'"
    v-else
    :class="styles.root"
    :start="ordered ? start : undefined"
  >
    <li v-for="item in items" :key="item.id" :class="styles.item">
      <slot name="item" :item="item">
        <a v-if="item.href" :href="item.href">{{ item.label }}</a>
        <span v-else>{{ item.label }}</span>
        <p v-if="item.description" :class="styles.description">
          {{ item.description }}
        </p>
      </slot>
    </li>
  </component>
</template>
