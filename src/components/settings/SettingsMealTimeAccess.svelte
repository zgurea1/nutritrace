<script>
  import { onMount } from 'svelte';
  import { _ } from 'svelte-i18n';
  import { mealTimeLibraryAccess, saveMealTimeLibraryAccess } from '../../lib/api.js';
  let state = null, selected = [], busy = false, error = '', saved = false;
  async function load() {
    try { state = await mealTimeLibraryAccess(); selected = state.allowed || []; }
    catch { state = null; }
  }
  onMount(load);
  async function save() {
    busy = true; error = ''; saved = false;
    try {
      const result = await saveMealTimeLibraryAccess(selected, state.revision);
      state = { ...state, ...result }; selected = result.allowed; saved = true;
    } catch (e) { error = e.message; await load(); }
    finally { busy = false; }
  }
</script>
{#if state?.owner}
<section class="card" style="padding:20px;margin-top:16px">
  <h3>{$_('mealtime.access_title')}</h3>
  <p class="text-3">{$_('mealtime.access_help')}</p>
  {#if !state.ready}
    <p role="status">{$_('mealtime.not_installed')}</p>
  {:else}
    {#each state.users as user (user.id)}
      <label style="display:flex;gap:12px;align-items:center;padding:10px 0">
        <input type="checkbox" value={user.id} bind:group={selected} disabled={busy} />
        <span>{user.full_name || user.username} <small class="text-3">{user.full_name ? user.username : ''}</small></span>
      </label>
    {/each}
    <button class="btn btn-primary" disabled={busy} on:click={save}>{$_('mealtime.save_access')}</button>
    {#if saved}<p role="status">{$_('mealtime.access_saved')}</p>{/if}
  {/if}
  {#if error}<p role="alert" style="color:var(--danger)">{error}</p>{/if}
</section>
{/if}
