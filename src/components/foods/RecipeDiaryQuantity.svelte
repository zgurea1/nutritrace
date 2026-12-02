<script>
  import { _ } from 'svelte-i18n';
  import { decimalInput } from '../../lib/decimal-input.js';

  export let food;
  export let measurement;
  export let amountInput = null;

  function selectMode(mode) {
    if (measurement.mode === mode) return;
    measurement = {
      ...measurement,
      mode,
      amount: mode === 'serving' ? '1' : food.unit === 'g' ? String(food.portion) : '',
    };
  }
</script>

<div class="recipe-quantity">
  <div class="recipe-units">
    <button type="button" class="btn" class:btn-primary={measurement.mode === 'g'}
      aria-pressed={measurement.mode === 'g'} on:click={() => selectMode('g')}>
      {$_('mealtime.diary_grams')}
    </button>
    <button type="button" class="btn" class:btn-primary={measurement.mode === 'serving'}
      aria-pressed={measurement.mode === 'serving'} on:click={() => selectMode('serving')}>
      {$_('mealtime.serving_unit')}
    </button>
  </div>
  {#if measurement.mode === 'g' && food.unit !== 'g'}
    <label>
      <span class="form-label">{$_('mealtime.diary_weighed_serving')}</span>
      <input class="input" type="text" inputmode="decimal" use:decimalInput bind:value={measurement.servingWeight} />
    </label>
  {/if}
  <label>
    <span class="form-label">{measurement.mode === 'g' ? $_('mealtime.diary_eaten_grams') : $_('foods_deep.num_servings')}</span>
    <input class="input" type="text" inputmode="decimal" use:decimalInput
      bind:value={measurement.amount} bind:this={amountInput} data-field="portion" />
  </label>
</div>

<style>
  .recipe-quantity { display: grid; gap: 10px; }
  .recipe-units { display: flex; gap: 8px; }
  .recipe-units button { flex: 1; }
  label { display: grid; gap: 5px; }
  input { width: 100%; }
</style>
