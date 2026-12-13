<script>
  import { _ } from 'svelte-i18n';
  import { createEventDispatcher } from 'svelte';
  import { unitGroupsWithCustoms } from '../../lib/units.js';
  import { customUnits } from '../../stores/settings.js';
  import { translateUiText } from '../../lib/ui-text.js';

  // Store abbreviations, translate presentation only. A native select opens
  // the device's option picker instead of a text keyboard inside diary sheets.
  export let value = '';
  export let placeholder = '';
  export let disabled = false;

  const dispatch = createEventDispatcher();
  $: groups = unitGroupsWithCustoms($customUnits);
  $: knownValue = groups.some(group => group.units.some(unit => unit.abbr === value));
</script>

<div class="unit-picker">
  <select
    class="input unit-input"
    bind:value
    {disabled}
    aria-label={placeholder || translateUiText('unit', $_)}
    on:change={() => dispatch('change', value)}
  >
    <option value="" disabled>{placeholder || translateUiText('unit', $_)}</option>
    {#if value && !knownValue}
      <!-- Preserve existing/imported units without accepting arbitrary typing. -->
      <option value={value}>{value}</option>
    {/if}
    {#each groups as group}
      <optgroup label={translateUiText(group.label, $_)}>
        {#each group.units as unit}
          <option value={unit.abbr}>
            {group.label === 'Custom' ? unit.full : translateUiText(unit.full, $_)} ({unit.abbr})
          </option>
        {/each}
      </optgroup>
    {/each}
  </select>
  <span class="caret material-symbols-rounded" aria-hidden="true">expand_more</span>
</div>

<style>
  .unit-picker { position: relative; }
  .unit-input {
    padding-right: 28px;
    box-sizing: border-box;
    width: 100%;
    appearance: none;
    cursor: pointer;
  }
  .caret {
    position: absolute;
    top: 50%;
    right: 6px;
    transform: translateY(-50%);
    color: var(--text-3);
    font-size: 18px;
    pointer-events: none;
  }
</style>
