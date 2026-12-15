<script setup lang="ts">
import styles from './Button.module.css';

withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary';
    disabled?: boolean;
    type?: 'button' | 'submit' | 'reset';
  }>(),
  { variant: 'primary', disabled: false, type: 'button' },
);
</script>

<template>
  <button
    :class="[styles.root, styles[variant]]"
    :type="type"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>
