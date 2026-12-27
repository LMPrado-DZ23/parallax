export function sessionError(code, message) { return Object.assign(new Error(message), {code}); }

export function validSessionId(value) {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function readModelOptions(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64) throw sessionError('acp_protocol_error', 'ACP configOptions is invalid or exceeds its limit');
  const ids = new Set();
  const models = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.id !== 'string' || !item.id.trim()
        || item.id.length > 128 || ids.has(item.id)) throw sessionError('acp_protocol_error', 'ACP config option identifier is invalid or duplicated');
    ids.add(item.id);
    if (item.category !== 'model' && item.id !== 'model') continue;
    if (item.type !== 'select' || typeof item.currentValue !== 'string' || !Array.isArray(item.options) || item.options.length > 256) {
      throw sessionError('acp_protocol_error', 'ACP model config option is invalid');
    }
    const grouped = item.options.some(option => option && typeof option === 'object' && Array.isArray(option.options));
    if (grouped && item.options.some(option => !option || typeof option !== 'object' || !Array.isArray(option.options)
        || typeof option.group !== 'string' || typeof option.name !== 'string')) {
      throw sessionError('acp_protocol_error', 'ACP model option groups are invalid or mixed with flat values');
    }
    const flatOptions = grouped ? item.options.flatMap(group => group.options) : item.options;
    if (flatOptions.length > 256) throw sessionError('acp_protocol_error', 'ACP model option value limit exceeded');
    const values = new Set();
    const options = flatOptions.map(option => {
      if (!option || typeof option !== 'object' || Array.isArray(option) || typeof option.value !== 'string'
          || !option.value.trim() || option.value.length > 256 || typeof option.name !== 'string' || option.name.length > 256
          || values.has(option.value)) throw sessionError('acp_protocol_error', 'ACP model config option value is invalid or duplicated');
      values.add(option.value);
      return {value: option.value, name: option.name,
        ...(typeof option.description === 'string' ? {description: option.description.slice(0, 1024)} : {})};
    });
    if (!values.has(item.currentValue)) throw sessionError('acp_protocol_error', 'ACP current model is not advertised');
    models.push({configId: item.id, currentValue: item.currentValue, options});
  }
  return models;
}
