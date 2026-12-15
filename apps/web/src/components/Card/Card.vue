<script setup lang="ts">
import styles from './Card.module.css';

withDefaults(
  defineProps<{
    title: string;
    description?: string;
    href?: string;
    linkLabel?: string;
    headingLevel?: 2 | 3 | 4;
  }>(),
  {
    headingLevel: 2,
    description: undefined,
    href: undefined,
    linkLabel: 'Read more',
  },
);
</script>

<template>
  <article :class="styles.root">
    <component :is="`h${headingLevel}`" :class="styles.title">{{
      title
    }}</component>
    <div :class="styles.content">
      <slot
        ><p v-if="description">{{ description }}</p></slot
      >
    </div>
    <a v-if="href" :href="href">{{ linkLabel }}</a>
  </article>
</template>
