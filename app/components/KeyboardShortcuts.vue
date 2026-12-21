<script setup lang="ts">
  import {
    PhKeyboard,
    PhMagnifyingGlass,
    PhMoonStars,
    PhPlayPause,
    PhSidebar,
    PhSlidersHorizontal,
    PhTarget,
    PhX,
  } from "@phosphor-icons/vue";
  import { views } from "../lib/views";

  const actions = [
    ["/", "Search satellites", PhMagnifyingGlass],
    ["Space", "Play or pause", PhPlayPause],
    ["T", "Tonight’s sky", PhMoonStars],
    ["F", "Finder", PhTarget, "Location required"],
    ["L", "Layers & settings", PhSlidersHorizontal],
    ["B", "Toggle sidebar", PhSidebar, "Desktop only"],
    ["Esc", "Close panel or cancel", PhX],
  ] as const;
</script>

<template>
  <section
    class="shortcuts"
    aria-labelledby="shortcuts-title"
  >
    <h3 id="shortcuts-title">
      <PhKeyboard
        :size="19"
        aria-hidden="true"
      />
      Keyboard shortcuts
    </h3>

    <dl
      class="view-keys"
      aria-label="Switch views"
    >
      <div
        v-for="([label], index) in views"
        :key="label"
      >
        <dt>{{ label }}</dt>
        <dd>
          <kbd>{{ index + 1 }}</kbd>
        </dd>
      </div>
    </dl>

    <dl class="action-keys">
      <div
        v-for="[key, label, icon, hint] in actions"
        :key="key"
      >
        <dt>
          <component
            :is="icon"
            :size="17"
            aria-hidden="true"
          />
          {{ label }}
          <small v-if="hint">· {{ hint }}</small>
        </dt>

        <dd>
          <kbd>{{ key }}</kbd>
        </dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 12px;
  }

  h3 svg {
    color: var(--accent);
  }

  dl {
    padding: 0;
    gap: 0;
  }

  dt {
    color: var(--fg);
  }

  kbd {
    display: inline-grid;
    place-items: center;
    margin: 0;
    min-width: 27px;
    min-height: 24px;
    padding-inline: 7px;
    color: var(--accent);
    background: #102c3c;
    border-color: #79f6d947;
    border-bottom-width: 2px;
    font-family: inherit;
    font-weight: 600;
  }

  .view-keys {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    align-items: stretch;
    background: #04111f;
    border: 1px solid var(--edge);
    border-radius: 12px;
    padding: 11px 4px 9px;
    margin-bottom: 6px;
  }

  .view-keys div {
    display: flex;
    flex-direction: column-reverse;
    align-items: center;
    gap: 6px;
    font-size: 12px;
  }

  .action-keys {
    grid-template-columns: minmax(0, 1fr);
  }

  .action-keys div,
  .action-keys dt {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .action-keys div {
    justify-content: space-between;
    min-height: 39px;
    padding: 6px 3px;
    border-bottom: 1px solid var(--edge);
    font-size: 13px;
  }

  .action-keys svg {
    color: var(--muted);
  }
</style>
