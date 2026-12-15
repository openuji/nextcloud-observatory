<script setup lang="ts">
import styles from './Accordion.module.css';
withDefaults(defineProps<{ title: string; open?: boolean }>(), { open: false });
</script>

<template>
  <details :class="styles.root" :open="open">
    <summary :class="styles.summary">{{ title }}</summary>
    <div :class="styles.content"><slot /></div>
  </details>
</template>
