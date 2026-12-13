<script lang="ts" setup>
import { LApp, LLink } from '@lotusia/ui'
import MainLayout from '@/components/layouts/Main.vue'
/** Modules */
import { openWorkspace } from './open-workspace'
/** Firefox keeps the popup only: the constant compiles the affordance out of its build */
const showOpenWorkspace = import.meta.env.BROWSER !== 'firefox'
/** Height of the popup window, in pixels */
const windowHeight = shallowRef('')
/** Width of the popup window, in pixels */
const windowWidth = shallowRef('')
/**
 * Vue lifecycle hooks
 */
onMounted(() => {
  browser.extension.getViews().map(view => {
    // @wxt-dev/browser types getViews() as a narrow Window without the DOM
    // members this sizing logic reads, so view the window through its DOM shape
    const domView = view as unknown as {
      navigator: { userAgent: string }
      innerHeight?: number
      innerWidth?: number
    }
    const isMobile = domView.navigator.userAgent.match('Mobile')
    if (isMobile) {
      windowHeight.value = `${domView.innerHeight!}px`
      windowWidth.value = `${domView.innerWidth!}px`
    } else {
      windowHeight.value = '600px'
      windowWidth.value = '380px'
    }
  })
})
/**
 * Functions
 */
/** A failed open must not surface as an unhandled rejection in the popup */
function openWorkspaceFromPopup(): void {
  openWorkspace().catch(e =>
    console.error('failed to open the workspace panel', e),
  )
}
</script>

<template>
  <LApp class="popup-container w-full h-full">
    <MainLayout />
    <LLink
      v-if="showOpenWorkspace"
      class="open-workspace"
      href="#workspace"
      @click.prevent="openWorkspaceFromPopup"
    >
      Open workspace
    </LLink>
  </LApp>
</template>

<style lang="css">
.popup-container {
  min-width: v-bind(windowWidth);
  max-width: v-bind(windowWidth);
  min-height: v-bind(windowHeight);
  max-height: v-bind(windowHeight);
  overflow: hidden;
}

.open-workspace {
  position: fixed;
  right: 0.75rem;
  bottom: 5.5rem;
  z-index: 10;
}
</style>
