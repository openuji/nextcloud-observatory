<script setup lang="ts">
import Disclosure from '@/components/Disclosure/Disclosure.vue';
import styles from '@/templates/LandingPage/LandingPage.module.css';
</script>
<template>
  <main :class="styles.root">
    <h1>Disclosure examples</h1>
    <Disclosure title="First workspace" open>
      <p>Escape closes only this panel and returns focus to its summary.</p>
      <a href="#first">First workspace details</a>
      <label>Workspace name <input name="workspace" /></label>
    </Disclosure>
    <Disclosure title="Second workspace" open>
      <a href="#second">Second workspace details</a>
    </Disclosure>
    <section id="first" aria-label="First workspace">
      First workspace information
    </section>
    <section id="second" aria-label="Second workspace">
      Second workspace information
    </section>
  </main>
</template>
