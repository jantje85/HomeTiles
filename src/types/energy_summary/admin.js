  // Energy summary tile (types/energy_summary): today's energy and costs from
  // one Home Assistant entity, its tap opening an Energy source per day.
  const ENERGY_SUMMARY_DEFAULT_COST_SOURCE = 'grid_total_cost';

  function loadEnergySummaryFields(tab, data) {
    const entityEl = document.getElementById(tab + '_energy_summary_entity');
    if (entityEl) entityEl.value = data?.sensor_entity || data?.energy_summary_entity || '';
    const costEl = document.getElementById(tab + '_energy_summary_cost_source');
    if (costEl) costEl.value = data?.energy_summary_cost_source || data?.flow_entities || ENERGY_SUMMARY_DEFAULT_COST_SOURCE;
    const cardEl = document.getElementById(tab + '_energy_summary_show_card');
    if (cardEl) {
      cardEl.checked = data && Object.prototype.hasOwnProperty.call(data, 'energy_summary_show_card')
        ? data.energy_summary_show_card !== false && data.energy_summary_show_card !== '0'
        : Number(data?.sensor_display_mode) !== 1;
    }
  }

  function saveEnergySummaryFields(tab, formData) {
    const entity = document.getElementById(tab + '_energy_summary_entity')?.value || '';
    formData.append('energy_summary_entity', entity);
    formData.append('sensor_entity', entity);
    formData.append('energy_summary_cost_source',
      document.getElementById(tab + '_energy_summary_cost_source')?.value || ENERGY_SUMMARY_DEFAULT_COST_SOURCE);
    formData.append('energy_summary_show_card',
      document.getElementById(tab + '_energy_summary_show_card')?.checked === false ? '0' : '1');
  }

  function resetEnergySummaryFields(tab) {
    const entityEl = document.getElementById(tab + '_energy_summary_entity');
    if (entityEl) entityEl.value = '';
    const costEl = document.getElementById(tab + '_energy_summary_cost_source');
    if (costEl) costEl.value = ENERGY_SUMMARY_DEFAULT_COST_SOURCE;
    const cardEl = document.getElementById(tab + '_energy_summary_show_card');
    if (cardEl) cardEl.checked = true;
  }
