<script lang="ts" setup>
import { LApp } from '@lotusia/ui'
import PanelShell from '@/components/layouts/Panel.vue'
</script>

<template>
  <LApp class="panel-container w-full">
    <PanelShell />
  </LApp>
</template>

<style lang="css">
.panel-container {
  width: 100%;
  min-height: 100dvh;
}
</style>
