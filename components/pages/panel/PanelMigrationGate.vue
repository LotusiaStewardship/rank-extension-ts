<script setup lang="ts">
/**
 * The side panel's migration gate notice (DEV-764): the same pending
 * condition and message stand wherever a panel surface blocks while a
 * v1 migration marker is absent.
 */
import { LInlineNotice } from '@lotusia/ui'
import { PANEL_MIGRATION_GATE_COPY } from './panel-migration-gate'
</script>
<!--
  Vue template
-->
<template>
  <div data-testid="panel-migration-gate">
    <LInlineNotice
      tone="info"
      :label="PANEL_MIGRATION_GATE_COPY.label"
      :eyebrow="PANEL_MIGRATION_GATE_COPY.eyebrow"
      :claim="PANEL_MIGRATION_GATE_COPY.claim"
    />
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
