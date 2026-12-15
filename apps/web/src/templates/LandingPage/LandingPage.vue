<script setup lang="ts">
import Button from '@/components/Button/Button.vue';
import Card from '@/components/Card/Card.vue';
import Accordion from '@/components/Accordion/Accordion.vue';
import Table from '@/components/Table/Table.vue';
import List from '@/components/List/List.vue';
import type { LandingPageModel } from './LandingPage.types';
import styles from './LandingPage.module.css';

defineProps<{ page: LandingPageModel }>();
</script>

<template>
  <div :class="styles.root">
    <header :class="styles.header">
      <a href="#main">Skip to content</a>
      <nav aria-label="Page">
        <a href="#workspaces">Workspaces</a><a href="#resources">Resources</a>
      </nav>
    </header>
    <main id="main" :class="styles.main">
      <h1>{{ page.title }}</h1>
      <p>{{ page.introduction }}</p>
      <Card
        :title="page.card.title"
        :description="page.card.description"
        href="#resources"
        link-label="Browse resources"
      />
      <section id="workspaces" aria-labelledby="workspaces-title">
        <h2 id="workspaces-title">Workspaces</h2>
        <Table
          caption="Community workspaces"
          :columns="page.columns"
          :rows="page.rows"
        />
      </section>
      <section id="resources" aria-labelledby="resources-title">
        <h2 id="resources-title">Resources</h2>
        <List :items="page.resources" />
      </section>
      <section aria-labelledby="questions-title">
        <h2 id="questions-title">Common questions</h2>
        <Accordion :title="page.question.title"
          ><p>{{ page.question.answer }}</p></Accordion
        >
      </section>
      <form :class="styles.form">
        <label
          ><input type="checkbox" name="updates" checked /> Include community
          updates</label
        >
        <Button type="reset">Reset selection</Button>
      </form>
    </main>
    <footer :class="styles.footer">
      <p>Sample content for composing page layouts.</p>
    </footer>
  </div>
</template>
